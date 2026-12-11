use std::io::ErrorKind;
use std::os::unix::{ffi::OsStrExt, fs::DirBuilderExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

struct TempIndex(PathBuf);

impl Drop for TempIndex {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn git(bin: &Path, project: &str) -> Command {
    let mut cmd = Command::new(bin);
    for (key, _) in std::env::vars_os() {
        if key.as_bytes().starts_with(b"GIT_") {
            cmd.env_remove(key);
        }
    }
    cmd.current_dir(project)
        .env("LC_ALL", "C")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "")
        .stdin(Stdio::null())
        .args([
            "--no-replace-objects",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.splitIndex=false",
            "-c",
            "gc.auto=0",
            "-c",
            "maintenance.auto=false",
            "-c",
            "submodule.recurse=false",
            "-c",
            "commit.gpgSign=false",
        ]);
    cmd
}

fn output(cmd: &mut Command) -> Result<Output, String> {
    cmd.output().map_err(|e| format!("Could not run Git: {e}"))
}

fn checked(out: Output) -> Result<Vec<u8>, String> {
    if out.status.success() {
        Ok(out.stdout)
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr);
        Err(stderr
            .lines()
            .next()
            .unwrap_or("Git exited unexpectedly")
            .into())
    }
}

pub fn save(project: &str, turn_id: &str) -> Result<Option<String>, String> {
    if turn_id.is_empty()
        || turn_id.len() > 64
        || !turn_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("Invalid turn ID".into());
    }
    let bin = crate::providers::find_in_path("git").ok_or("Git is not installed")?;
    let repo = output(git(&bin, project).args(["rev-parse", "--is-inside-work-tree"]))?;
    if String::from_utf8_lossy(&repo.stderr).contains("not a git repository") {
        return Ok(None);
    }
    if checked(repo)? != b"true\n" {
        return Ok(None);
    }
    let head = output(git(&bin, project).args(["rev-parse", "--verify", "--quiet", "HEAD"]))?;
    if head.status.code() == Some(1) {
        return Ok(None);
    }
    let head = checked(head)?;
    let mut source = checked(output(git(&bin, project).args([
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "index",
    ]))?)?;
    if source.pop() != Some(b'\n') {
        return Err("Git did not return an index path".into());
    }
    let source = Path::new(std::ffi::OsStr::from_bytes(&source));

    // stash create refreshes its index, so put that refresh on a private copy.
    let temp = std::env::temp_dir().join(format!("phobos-checkpoint-{turn_id}"));
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(&temp)
        .map_err(|e| e.to_string())?;
    let temp = TempIndex(temp);
    let index = temp.0.join("index");
    match std::fs::symlink_metadata(source) {
        Ok(meta) if meta.is_file() => {
            std::fs::copy(source, &index).map_err(|e| e.to_string())?;
        }
        Ok(_) => return Err("Git index is not a regular file".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }

    let mut stash = git(&bin, project);
    stash.env("GIT_INDEX_FILE", index);
    let filters = output(git(&bin, project).args([
        "config",
        "--null",
        "--name-only",
        "--get-regexp",
        r"^filter\..*\.(clean|process|required)$",
    ]))?;
    if filters.status.code() != Some(1) {
        // A repo's clean filters can execute programs during Git's worktree scan.
        for key in checked(filters)?
            .split(|b| *b == 0)
            .filter(|s| !s.is_empty())
        {
            let key = std::str::from_utf8(key).map_err(|_| "Invalid Git filter name")?;
            if key.contains('=') {
                return Err("Invalid Git filter name".into());
            }
            let value = if key.ends_with(".required") {
                "false"
            } else {
                ""
            };
            stash.args(["-c", &format!("{key}={value}")]);
        }
    }
    // shortcut: tracked files only, stage new files before a handoff to include them.
    let snapshot = checked(output(stash.args([
        "stash",
        "create",
        "Phobos provider switch",
    ]))?)?;
    let oid = std::str::from_utf8(if snapshot.is_empty() {
        &head
    } else {
        &snapshot
    })
    .map_err(|_| "Git did not return a checkpoint ID")?
    .trim();
    if !matches!(oid.len(), 40 | 64) || !oid.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Git did not return a checkpoint ID".into());
    }
    let reference = format!("refs/phobos/checkpoints/{turn_id}");
    checked(output(git(&bin, project).args([
        "update-ref",
        "--no-deref",
        &reference,
        oid,
        "",
    ]))?)?;
    Ok(Some(reference))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checkpoint_preserves_staged_and_unstaged_changes_without_touching_index() {
        let root =
            std::env::temp_dir().join(format!("phobos-test-checkpoint-{}", std::process::id()));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&root)
            .unwrap();
        let root = TempIndex(root);
        let dir = &root.0;
        let project = dir.to_str().unwrap();
        let bin = crate::providers::find_in_path("git").unwrap();
        let run = |args: &[&str]| checked(output(git(&bin, project).args(args)).unwrap()).unwrap();

        assert!(save(project, "no-repo").unwrap().is_none());
        run(&["init", "--quiet", "--template="]);
        assert!(save(project, "no-head").unwrap().is_none());
        run(&["config", "user.name", "Phobos test"]);
        run(&["config", "user.email", "phobos@example.invalid"]);
        let tracked = dir.join("tracked.txt");
        std::fs::write(&tracked, b"base\n").unwrap();
        run(&["add", "tracked.txt"]);
        run(&["commit", "--quiet", "-m", "Initial commit"]);
        let head = run(&["rev-parse", "HEAD"]);
        let clean = save(project, "clean").unwrap().unwrap();
        assert_eq!(run(&["rev-parse", &clean]), head);

        std::fs::write(&tracked, b"staged\n").unwrap();
        run(&["add", "tracked.txt"]);
        std::fs::write(&tracked, b"worktree\n").unwrap();
        std::fs::write(dir.join("untracked.txt"), b"untracked\n").unwrap();
        std::fs::write(dir.join(".gitattributes"), b"tracked.txt filter=phobos\n").unwrap();
        run(&["config", "filter.phobos.clean", "false"]);
        run(&["config", "filter.phobos.required", "true"]);
        let index = std::fs::read(dir.join(".git/index")).unwrap();
        let reference = save(project, "modified").unwrap().unwrap();

        assert_eq!(run(&["rev-parse", "HEAD"]), head);
        assert_eq!(
            run(&["show", &format!("{reference}^2:tracked.txt")]),
            b"staged\n"
        );
        assert_eq!(
            run(&["show", &format!("{reference}:tracked.txt")]),
            b"worktree\n"
        );
        assert_eq!(
            run(&["ls-tree", "--name-only", &reference]),
            b"tracked.txt\n"
        );
        assert_eq!(std::fs::read(&tracked).unwrap(), b"worktree\n");
        assert_eq!(std::fs::read(dir.join(".git/index")).unwrap(), index);
        assert!(!dir.join(".git/refs/stash").exists());
        assert!(save(project, "modified").is_err());
        assert_eq!(
            run(&["show", &format!("{reference}:tracked.txt")]),
            b"worktree\n"
        );
    }
}
