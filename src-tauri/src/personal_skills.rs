use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager};

const MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 4096;
const INSTRUCTIONS: usize = 64 * 1024;
static NEXT: AtomicU64 = AtomicU64::new(0);

fn directory(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("skills"))
}

fn copy_tree(
    source: &Path,
    target: &Path,
    bytes: &mut u64,
    count: &mut usize,
) -> Result<(), String> {
    for entry in std::fs::read_dir(source).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        *count += 1;
        if *count > MAX_FILES {
            return Err("Skill has too many files".into());
        }
        let ty = entry.file_type().map_err(|e| e.to_string())?;
        let destination = target.join(entry.file_name());
        if ty.is_dir() {
            std::fs::create_dir(&destination).map_err(|e| e.to_string())?;
            copy_tree(&entry.path(), &destination, bytes, count)?;
        } else if ty.is_file() {
            let size = entry.metadata().map_err(|e| e.to_string())?.len();
            *bytes = bytes.checked_add(size).ok_or("Skill is too large")?;
            if *bytes > MAX_BYTES {
                return Err("Skill exceeds 64 MiB".into());
            }
            std::fs::copy(entry.path(), destination).map_err(|e| e.to_string())?;
        } else {
            return Err(
                "Skill contains a link or unsupported file; remove it before importing".into(),
            );
        }
    }
    Ok(())
}

fn import_into(root: &Path, selected: &Path) -> Result<(), String> {
    if selected.file_name().and_then(|s| s.to_str()) != Some("SKILL.md") {
        return Err("Choose a SKILL.md file".into());
    }
    let source = selected.parent().ok_or("Choose a skill folder")?;
    let name = source
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Invalid skill name")?;
    crate::editor::skill_path(name)?;
    let source = source.canonicalize().map_err(|e| e.to_string())?;
    instructions(&source, Path::new("SKILL.md"))?;
    if root.starts_with(&source) {
        return Err("Choose a folder outside the catalog".into());
    }
    std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let destination = root.join(name);
    if destination.exists() {
        return Err("A personal skill with that name already exists".into());
    }
    let staging = root.join(format!(
        ".import-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir(&staging).map_err(|e| e.to_string())?;
    let result = copy_tree(&source, &staging, &mut 0, &mut 0).and_then(|()| {
        if destination.exists() {
            return Err("A personal skill with that name already exists".into());
        }
        std::fs::rename(&staging, &destination).map_err(|e| e.to_string())
    });
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_supporting_files_and_rejects_collisions_and_links() {
        let base =
            std::env::temp_dir().join(format!("phobos-personal-skill-{}", std::process::id()));
        let source = base.join("source/review");
        let dest = base.join("catalog");
        std::fs::create_dir_all(source.join("references")).unwrap();
        std::fs::write(source.join("SKILL.md"), "Read references/check.md").unwrap();
        std::fs::write(source.join("references/check.md"), "Check it").unwrap();
        import_into(&dest, &source.join("SKILL.md")).unwrap();
        assert_eq!(
            std::fs::read_to_string(dest.join("review/references/check.md")).unwrap(),
            "Check it"
        );
        assert!(import_into(&dest, &source.join("SKILL.md")).is_err());
        std::fs::create_dir(dest.join(".disabled")).unwrap();
        std::fs::write(dest.join(".disabled/review"), "").unwrap();
        assert!(!enabled(&dest, "review").unwrap());
        std::fs::write(dest.join("review/SKILL.md"), "x".repeat(62000)).unwrap();
        assert_eq!(
            instructions(&dest, Path::new("review/SKILL.md"))
                .unwrap()
                .len(),
            62000
        );
        std::fs::remove_dir_all(dest.join("review")).unwrap();
        std::os::unix::fs::symlink("/etc/passwd", source.join("link")).unwrap();
        assert!(import_into(&dest, &source.join("SKILL.md")).is_err());
        assert!(!dest.join("review").exists());
        std::fs::remove_dir_all(base).unwrap();
    }
}

#[tauri::command]
pub async fn import_personal_skill(app: AppHandle, file: String) -> Result<(), String> {
    let root = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || import_into(&root, Path::new(&file)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_personal_skills(app: AppHandle) -> Result<Vec<(String, bool)>, String> {
    let root = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let entries = match std::fs::read_dir(&root) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(e.to_string()),
        };
        let mut names = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if crate::editor::skill_path(&name).is_ok()
                && entry.file_type().map_err(|e| e.to_string())?.is_dir()
                && entry.path().join("SKILL.md").is_file()
            {
                let enabled = enabled(&root, &name)?;
                names.push((name, enabled));
            }
        }
        names.sort();
        Ok(names)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn apply(app: &AppHandle, prompt: String, name: &str, query: &str) -> Result<String, String> {
    crate::editor::skill_path(name)?;
    let root = directory(app)?;
    if !enabled(&root, name)? {
        return Err("Personal skill is disabled".into());
    }
    let relative = Path::new(name).join("SKILL.md");
    let text = instructions(&root, &relative)?;
    let text = crate::context::select(&text, query);
    let path = root.join(name);
    Ok(format!("Use the selected personal skill {name} from {}. Resolve its supporting files relative to this path:\n{text}\n\nUser request:\n{prompt}", path.display()))
}

fn instructions(root: &Path, path: &Path) -> Result<String, String> {
    let parent = crate::editor::project_root(root.to_str().ok_or("Invalid skill directory")?)?;
    let (doc, _) = crate::editor::read(&parent, path, INSTRUCTIONS).map_err(|e| e.to_string())?;
    if doc.text.trim().is_empty() {
        return Err("Empty skill".into());
    }
    Ok(doc.text)
}

fn enabled(root: &Path, name: &str) -> Result<bool, String> {
    root.join(".disabled")
        .join(name)
        .try_exists()
        .map(|off| !off)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_personal_skill(app: AppHandle, name: String, active: bool) -> Result<(), String> {
    crate::editor::skill_path(&name)?;
    let root = directory(&app)?;
    let dir = root.join(".disabled");
    if enabled(&root, &name)? == active {
        return Ok(());
    }
    if active {
        instructions(&root, &Path::new(&name).join("SKILL.md"))?;
        std::fs::remove_file(dir.join(name)).map_err(|e| e.to_string())
    } else {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::fs::File::create_new(dir.join(name))
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}
