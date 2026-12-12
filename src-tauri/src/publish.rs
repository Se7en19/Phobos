use crate::providers::{git, git_bytes};
use std::{collections::BTreeSet, ffi::OsStr, os::unix::ffi::OsStrExt, path::Path, sync::Mutex};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

static PUBLISHING: Mutex<()> = Mutex::new(());

#[derive(Debug, PartialEq, Eq)]
struct Publish {
    root: String,
    branch: String,
    head: Option<String>,
    target: Option<PushTarget>,
    status: Vec<u8>,
}

#[derive(Debug, PartialEq, Eq)]
struct PushTarget {
    remote: String,
    url: String,
    destination: String,
}

impl PushTarget {
    fn read(root: &str, branch: &str) -> Result<Self, String> {
        let name = branch.trim_start_matches("refs/heads/");
        let config = |key: &str| {
            line(root, &["config", "--get", key])
                .ok()
                .filter(|value| !value.is_empty())
        };
        let upstream = config(&format!("branch.{name}.remote")).filter(|remote| remote != ".");
        let remotes = git(root, &["remote"])?;
        let remote = config(&format!("branch.{name}.pushRemote"))
            .or_else(|| config("remote.pushDefault"))
            .or_else(|| upstream.clone())
            .or_else(|| {
                remotes
                    .lines()
                    .find(|remote| *remote == "origin")
                    .map(str::to_owned)
            })
            .or_else(|| {
                let mut names = remotes.lines();
                let first = names.next()?;
                names.next().is_none().then(|| first.to_owned())
            })
            .ok_or("Configure a push remote for this branch before publishing.")?;
        if !remotes.lines().any(|name| name == remote) {
            return Err("The configured push remote does not exist.".into());
        }
        let url = line(
            root,
            &["remote", "get-url", "--push", "--all", "--", &remote],
        )?;
        if url.is_empty() || url.contains('\n') {
            return Err("Publishing requires a single push URL for the remote.".into());
        }
        let destination = upstream
            .filter(|upstream| upstream == &remote)
            .and_then(|_| config(&format!("branch.{name}.merge")))
            .unwrap_or_else(|| branch.to_owned());
        if !destination.starts_with("refs/heads/") {
            return Err("The push destination must be a branch.".into());
        }
        git(root, &["check-ref-format", &destination])?;
        Ok(Self {
            remote,
            url,
            destination,
        })
    }

    fn label(&self) -> String {
        format!(
            "{}/{}",
            self.remote,
            self.destination.trim_start_matches("refs/heads/")
        )
    }
}

impl Publish {
    fn read(path: &str, push: bool) -> Result<Self, String> {
        let root = line(path, &["rev-parse", "--show-toplevel"])?;
        let branch = line(&root, &["symbolic-ref", "-q", "HEAD"])
            .ok()
            .filter(|branch| branch.starts_with("refs/heads/"))
            .ok_or("Switch to a local branch before committing or pushing.")?;
        let head = line(&root, &["rev-parse", "--verify", "HEAD"]).ok();
        let target = if push {
            Some(PushTarget::read(&root, &branch)?)
        } else {
            None
        };
        for marker in [
            "MERGE_HEAD",
            "CHERRY_PICK_HEAD",
            "REVERT_HEAD",
            "rebase-apply",
            "rebase-merge",
            "sequencer",
        ] {
            let location = line(
                &root,
                &["rev-parse", "--path-format=absolute", "--git-path", marker],
            )?;
            if Path::new(&location).exists() {
                return Err(
                    "Finish the Git operation already in progress before publishing.".into(),
                );
            }
        }
        if !git(&root, &["ls-files", "--unmerged"])?.is_empty() {
            return Err("Resolve Git conflicts before publishing.".into());
        }
        let status = git_bytes(
            &root,
            [
                "status",
                "--porcelain=v1",
                "-z",
                "--no-renames",
                "--untracked-files=all",
                "--ignore-submodules=dirty",
            ],
        )?;
        if !push && status.is_empty() {
            return Err("There are no changes to commit.".into());
        }
        if head.is_none() && status.is_empty() {
            return Err("There are no files to commit or commits to push.".into());
        }
        Ok(Self {
            root,
            branch,
            head,
            target,
            status,
        })
    }

    fn entries(&self) -> impl Iterator<Item = &[u8]> {
        self.status
            .split(|byte| *byte == 0)
            .filter(|entry| entry.len() > 3)
    }

    fn has_staged(&self) -> bool {
        self.entries().any(|entry| !matches!(entry[0], b' ' | b'?'))
    }

    fn files(&self) -> impl Iterator<Item = &[u8]> {
        let staged = self.has_staged();
        self.entries()
            .filter(move |entry| !staged || !matches!(entry[0], b' ' | b'?'))
            .map(|entry| &entry[3..])
    }

    fn preview(&self, message: Option<&str>, lang: &str) -> String {
        let [repo, branch, destination, local, staged, changed, publish, commit, label, more, push] = match lang {
            "es-MX" | "es-ES" => ["Repositorio", "Rama", "Destino", "Solo local", "Archivos preparados", "Archivos modificados", "Crear el commit y subir la rama.", "Crear un commit local sin subirlo.", "Mensaje del commit", "más", "Subir el commit actual y los pendientes de esta rama."],
            "zh-CN" => ["仓库", "分支", "目标", "仅本地", "已暂存文件", "已更改文件", "提交并推送分支。", "仅在本地提交，不推送。", "提交信息", "个未显示", "推送当前提交及此分支上尚未推送的提交。"],
            "hi-IN" => ["रिपॉज़िटरी", "ब्रांच", "गंतव्य", "सिर्फ़ स्थानीय", "स्टेज की गई फ़ाइलें", "बदली गई फ़ाइलें", "कमिट बनाकर ब्रांच पुश करें।", "बिना पुश किए स्थानीय कमिट बनाएँ।", "कमिट संदेश", "और", "इस ब्रांच के मौजूदा और बाकी अप्रकाशित कमिट पुश करें।"],
            "ar" => ["المستودع", "الفرع", "الوجهة", "محلي فقط", "الملفات المجهزة", "الملفات المعدلة", "إنشاء التزام ورفع الفرع.", "إنشاء التزام محلي دون رفعه.", "رسالة الالتزام", "أخرى", "رفع الالتزام الحالي وكل الالتزامات التي لم تُرفع من هذا الفرع."],
            _ => ["Repository", "Branch", "Destination", "Local only", "Staged files", "Changed files", "Commit and push this branch.", "Commit locally without pushing.", "Commit message", "more", "Push the current commit and any unpublished commits on this branch."],
        };
        let files = self.files().collect::<Vec<_>>();
        let changes = if let Some(message) = message.filter(|_| !files.is_empty()) {
            let scope = if self.has_staged() { staged } else { changed };
            let mut shown = files.iter().take(20)
                .map(|file| String::from_utf8_lossy(file).escape_debug().to_string())
                .collect::<Vec<_>>().join("\n");
            if files.len() > 20 {
                shown.push_str(&format!("\n… {} {more}", files.len() - 20));
            }
            let action = if self.target.is_some() { publish } else { commit };
            format!("{action}\n{scope}: {}\n\n{label}: {message}\n\n{shown}", files.len())
        } else { push.to_owned() };
        format!(
            "{repo}: {}\n{branch}: {}\n{destination}: {}\n\n{changes}",
            self.root,
            self.branch.trim_start_matches("refs/heads/"),
            self.target.as_ref().map(PushTarget::label).unwrap_or_else(|| local.into())
        )
    }

    fn execute(&self, message: Option<&str>) -> Result<String, String> {
        if &Self::read(&self.root, self.target.is_some())? != self {
            return Err("The branch, remote, or changed files differ from the preview. Review the changes again.".into());
        }
        let mut committed = false;
        let commit = if let Some(message) = message.filter(|_| !self.status.is_empty()) {
            let files: BTreeSet<_> = self.files().collect();
            if !self.has_staged() {
                let args = ["--literal-pathspecs", "add", "-A", "--"]
                    .map(OsStr::new)
                    .into_iter()
                    .chain(files.iter().map(|file| OsStr::from_bytes(file)));
                git_bytes(&self.root, args).map_err(|err| format!("Staging failed: {err}"))?;
            }
            if line(&self.root, &["symbolic-ref", "-q", "HEAD"]).as_deref()
                != Ok(self.branch.as_str())
                || line(&self.root, &["rev-parse", "--verify", "HEAD"]).ok() != self.head
            {
                return Err("The branch changed during staging. Review the staged changes before publishing.".into());
            }
            let staged = git_bytes(
                &self.root,
                ["diff", "--cached", "--no-renames", "--name-only", "-z"],
            )?;
            if paths(&staged) != files {
                return Err(
                    "The staged files changed after the preview. Review them before publishing."
                        .into(),
                );
            }
            git(&self.root, &["commit", "-m", message])
                .map_err(|err| format!("Commit failed: {err}"))?;
            committed = true;
            let commit = line(&self.root, &["rev-parse", "--verify", &self.branch])?;
            let parents = line(&self.root, &["rev-list", "--parents", "-n", "1", &commit])?;
            let committed_files = git_bytes(
                &self.root,
                [
                    "diff-tree",
                    "--root",
                    "--no-renames",
                    "--name-only",
                    "--no-commit-id",
                    "-r",
                    "-z",
                    &commit,
                ],
            )?;
            if !parents.split_whitespace().skip(1).eq(self.head.as_deref())
                || paths(&committed_files) != files
            {
                return Err(format!("Local commit `{commit}` was saved. The commit differs from the preview. Review it before pushing."));
            }
            commit
        } else {
            self.head.clone().ok_or("There is no commit to push.")?
        };
        let summary = if committed {
            format!("Created commit `{commit}`.")
        } else {
            format!("Local commit `{commit}` is ready.")
        };
        let Some(push) = &self.target else {
            return Ok(summary);
        };
        let target = push.label();
        let remote_url = line(
            &self.root,
            &["remote", "get-url", "--push", "--all", "--", &push.remote],
        );
        if !matches!(remote_url, Ok(url) if url == push.url) {
            return Err(format!(
                "{summary} The push URL changed. Review the changes again."
            ));
        }
        let refspec = format!("{commit}:{}", push.destination);
        git(&self.root, &["push", "--no-mirror", "--no-follow-tags", "--recurse-submodules=no", "--", &push.remote, &refspec])
            .map_err(|err| format!("{summary} Push to {target} failed: {}\n\nUse `/push` to retry without creating another commit.", err.replace(&push.url, &push.remote)))?;
        Ok(format!("{summary} Pushed to `{target}`."))
    }
}

fn line(path: &str, args: &[&str]) -> Result<String, String> {
    git(path, args).map(|value| value.trim_end_matches('\n').to_owned())
}

fn paths(output: &[u8]) -> BTreeSet<&[u8]> {
    output
        .split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .collect()
}

#[tauri::command]
pub async fn git_commit_push(
    app: AppHandle,
    path: String,
    message: Option<String>,
    push: bool,
    language: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _publishing = PUBLISHING
            .try_lock()
            .map_err(|_| "A Git publish is already running.")?;
        drop(crate::editor::project_root(&path)?);
        let message = message.as_deref().map(str::trim);
        if message.is_some_and(|message| {
            message.is_empty()
                || message.chars().count() > 200
                || message.chars().any(char::is_control)
        }) {
            return Err("Use a commit message of 1 to 200 characters on one line.".into());
        }
        if !push && message.is_none() {
            return Err("A local commit requires a message.".into());
        }
        let publish = Publish::read(&path, push)?;
        if message.is_none() && publish.head.is_none() {
            return Err("Create a commit before pushing.".into());
        }
        let [publish_title, commit_title, publish_btn, commit_btn, cancel] = match language.as_str() {
            "es-MX" | "es-ES" => ["Publicar cambios en Git", "Crear commit local", "Publicar", "Crear commit", "Cancelar"],
            "zh-CN" => ["发布 Git 更改", "创建本地提交", "发布", "提交", "取消"],
            "hi-IN" => ["Git बदलाव प्रकाशित करें", "स्थानीय कमिट बनाएँ", "प्रकाशित करें", "कमिट करें", "रद्द करें"],
            "ar" => ["نشر تغييرات Git", "إنشاء التزام محلي", "نشر", "إنشاء التزام", "إلغاء"],
            _ => ["Publish Git changes", "Create local commit", "Publish", "Commit", "Cancel"],
        };
        let approved = app
            .dialog()
            .message(publish.preview(message, &language))
            .title(if push { publish_title } else { commit_title })
            .buttons(MessageDialogButtons::OkCancelCustom(
                if push { publish_btn } else { commit_btn }.into(),
                cancel.into(),
            ))
            .blocking_show();
        if approved {
            publish.execute(message)
        } else {
            Ok("Git operation canceled.".into())
        }
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt};

    #[test]
    fn publishes_only_approved_files_and_retries_a_rejected_push() {
        let folder = std::env::temp_dir().join(format!("phobos-publish-{}", std::process::id()));
        let repo = folder.join("work");
        let remote = folder.join("remote.git");
        fs::create_dir_all(&repo).unwrap();
        fs::create_dir_all(&remote).unwrap();
        let local = repo.to_str().unwrap();
        let destination = remote.to_str().unwrap();
        let ahead = || crate::providers::read_branch(local).unwrap().ahead;
        git(local, &["init", "-q", "--initial-branch=work"]).unwrap();
        git(destination, &["init", "-q", "--bare"]).unwrap();
        git(local, &["config", "user.name", "Phobos Test"]).unwrap();
        git(local, &["config", "user.email", "phobos@example.invalid"]).unwrap();
        git(local, &["config", "commit.gpgsign", "false"]).unwrap();
        fs::write(repo.join("first file"), "local").unwrap();
        let local_only = Publish::read(local, false).unwrap();
        assert!(local_only
            .preview(Some("Local commit"),"en-US")
            .contains("without pushing"));
        let saved = local_only.execute(Some("Local commit")).unwrap();
        assert!(saved.contains(&line(local, &["rev-parse", "HEAD"]).unwrap()));
        assert!(Publish::read(local, false)
            .unwrap_err()
            .contains("no changes"));
        assert_eq!(ahead(), None);
        git(local, &["remote", "add", "origin", destination]).unwrap();
        git(local, &["config", "branch.work.remote", "origin"]).unwrap();
        git(local, &["config", "branch.work.merge", "refs/heads/review"]).unwrap();
        fs::write(repo.join("first file"), "first").unwrap();
        let plan = Publish::read(local, true).unwrap();
        assert!(plan.preview(Some("Initial commit"),"en-US").contains("first file"));
        let late = repo.join("added after review");
        fs::write(&late, "do not publish automatically").unwrap();
        assert!(plan
            .execute(Some("Initial commit"))
            .unwrap_err()
            .contains("differ from the preview"));
        assert!(git(local, &["diff", "--cached", "--name-only"])
            .unwrap()
            .is_empty());
        fs::remove_file(late).unwrap();
        plan.execute(Some("Initial commit")).unwrap();
        assert_eq!(
            line(local, &["rev-parse", "HEAD"]).unwrap(),
            line(destination, &["rev-parse", "refs/heads/review"]).unwrap()
        );

        assert_eq!(ahead(), Some(0));
        fs::write(repo.join("first file"), "local change").unwrap();
        Publish::read(local, false)
            .unwrap()
            .execute(Some("Local only"))
            .unwrap();
        assert_ne!(
            line(local, &["rev-parse", "HEAD"]).unwrap(),
            line(destination, &["rev-parse", "refs/heads/review"]).unwrap()
        );

        assert_eq!(ahead(), Some(1));
        fs::write(repo.join("first file"), "second").unwrap();
        git(local, &["add", "first file"]).unwrap();
        fs::write(repo.join("unrelated"), "keep outside the commit").unwrap();
        let reject = remote.join("hooks/pre-receive");
        fs::write(&reject, "#!/bin/sh\nexit 1\n").unwrap();
        fs::set_permissions(&reject, fs::Permissions::from_mode(0o700)).unwrap();
        let plan = Publish::read(local, true).unwrap();
        assert!(!plan.preview(Some("Second commit"),"en-US").contains("unrelated"));
        let error = plan.execute(Some("Second commit")).unwrap_err();
        assert!(
            error.contains("Created commit") && error.contains("/push"),
            "{error}"
        );
        let commit = line(local, &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(
            line(local, &["ls-tree", "-r", "--name-only", "HEAD"]).unwrap(),
            "first file"
        );

        assert_eq!(ahead(), Some(2));
        fs::remove_file(reject).unwrap();
        Publish::read(local, true).unwrap().execute(None).unwrap();
        assert_eq!(ahead(), Some(0));
        assert_eq!(
            line(destination, &["rev-parse", "refs/heads/review"]).unwrap(),
            commit
        );
        assert_eq!(
            line(local, &["status", "--porcelain"]).unwrap(),
            "?? unrelated"
        );
        fs::remove_dir_all(folder).unwrap();
    }
}
