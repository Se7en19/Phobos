use rustix::fd::{AsRawFd, OwnedFd};
use rustix::fs::{self, Mode, OFlags, ResolveFlags};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{File, Metadata};
use std::io::{self, ErrorKind, Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex,
};

const TEXT_LIMIT: usize = 2 * 1024 * 1024;
pub const RULES_PATH: &str = ".phobos/rules.md";
pub const RULES_LIMIT: usize = 32 * 1024;
pub const SKILL_LIMIT: usize = 16 * 1024;
pub const SKILLS_DIR: &str = ".phobos/skills";
const SKILLS_MAX: usize = 16;
const DIRECTORY_LIMIT: usize = 4096;
static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
static SAVES: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
pub struct Entry {
    name: String,
    directory: bool,
}

#[derive(Serialize)]
pub struct Document {
    pub(crate) text: String,
    revision: String,
}

pub fn project_root(project: &str) -> Result<OwnedFd, String> {
    if !Path::new(project).is_absolute() {
        return Err("Choose an absolute project directory".into());
    }
    fs::open(
        project,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
        Mode::empty(),
    )
    .map_err(|e| e.to_string())
}

fn child(parent: &OwnedFd, path: &Path, flags: OFlags) -> std::io::Result<OwnedFd> {
    if !path
        .components()
        .all(|c| matches!(c, Component::Normal(part) if part != ".git"))
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Choose a path inside the project",
        ));
    }
    let path = if path.as_os_str().is_empty() {
        Path::new(".")
    } else {
        path
    };
    fs::openat2(
        parent,
        path,
        flags | OFlags::CLOEXEC,
        Mode::empty(),
        ResolveFlags::BENEATH | ResolveFlags::NO_SYMLINKS,
    )
    .map_err(Into::into)
}

fn open_dir(parent: &OwnedFd, path: &Path) -> io::Result<OwnedFd> {
    child(parent, path, OFlags::RDONLY | OFlags::DIRECTORY)
}

pub fn skill_path(name: &str) -> Result<String, String> {
    if name.is_empty()
        || name.len() > 64
        || !name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        || name.starts_with('-')
        || name.ends_with('-')
    {
        return Err(
            "Use a skill name with up to 64 lowercase letters, digits and internal hyphens".into(),
        );
    }
    Ok(format!("{SKILLS_DIR}/{name}/SKILL.md"))
}

fn skill_name(path: &Path) -> Option<&str> {
    let raw = path.to_str()?;
    let name = raw
        .strip_prefix(".phobos/skills/")?
        .strip_suffix("/SKILL.md")?;
    (skill_path(name).ok()?.as_str() == raw).then_some(name)
}

pub fn project_skill_paths(root: &OwnedFd) -> Result<Vec<String>, String> {
    let dir = match open_dir(root, Path::new(SKILLS_DIR)) {
        Ok(dir) => dir,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(format!("{SKILLS_DIR} cannot be read: {e}")),
    };
    let mut skills = Vec::new();
    let entries = std::fs::read_dir(format!("/proc/self/fd/{}", dir.as_raw_fd()))
        .map_err(|e| e.to_string())?;
    for (index, entry) in entries.enumerate() {
        if index == 256 {
            return Err(format!("{SKILLS_DIR} has more than 256 entries"));
        }
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        let Some(path) = name.to_str().and_then(|name| skill_path(name).ok()) else {
            continue;
        };
        let file_type = entry.file_type().map_err(|e| e.to_string())?;
        if file_type.is_dir() || file_type.is_symlink() {
            skills.push(path);
        }
    }
    if skills.len() > SKILLS_MAX {
        return Err(format!(
            "{SKILLS_DIR} supports up to {SKILLS_MAX} skill folders"
        ));
    }
    skills.sort_unstable();
    Ok(skills)
}

fn list(project: &str, directory: &str) -> Result<Vec<Entry>, String> {
    let root = project_root(project)?;
    let dir = child(
        &root,
        Path::new(directory),
        OFlags::RDONLY | OFlags::DIRECTORY,
    )
    .map_err(|e| e.to_string())?;
    let mut entries = Vec::new();
    for item in std::fs::read_dir(format!("/proc/self/fd/{}", dir.as_raw_fd()))
        .map_err(|e| e.to_string())?
    {
        let item = item.map_err(|e| e.to_string())?;
        let file_type = item.file_type().map_err(|e| e.to_string())?;
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        if name == ".git"
            || name.starts_with(".phobos-save-")
            || !(file_type.is_file() || file_type.is_dir())
        {
            continue;
        }
        if entries.len() == DIRECTORY_LIMIT {
            return Err("This folder has more than 4096 entries".into());
        }
        entries.push(Entry {
            name,
            directory: file_type.is_dir(),
        });
    }
    entries.sort_unstable_by(|a, b| {
        b.directory
            .cmp(&a.directory)
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(entries)
}

#[derive(Serialize)]
pub struct SearchEntry { path: String, directory: bool }

fn search(project: &str, query: &str) -> Result<Vec<SearchEntry>, String> {
    project_root(project)?;
    let query = query.to_lowercase();
    let mut pending = vec![String::new()];
    let mut matches = Vec::new();
    let mut visited = 0;
    // shortcut: scan at most 20,000 entries and skip generated directories; use an index for larger projects.
    while let Some(dir) = pending.pop() {
        let entries = match list(project, &dir) { Ok(entries) => entries, Err(_) if !dir.is_empty() => continue, Err(e) => return Err(e) };
        for entry in entries {
            visited += 1;
            if visited > 20_000 { break; }
            let path = if dir.is_empty() { entry.name.clone() } else { format!("{dir}/{}", entry.name) };
            if path.to_lowercase().contains(&query) { matches.push(SearchEntry { path: path.clone(), directory: entry.directory }); }
            if entry.directory && !matches!(entry.name.as_str(), "node_modules" | "target" | "dist" | "build" | ".git") { pending.push(path); }
        }
        if visited > 20_000 { break; }
    }
    matches.sort_unstable_by(|a, b| a.path.len().cmp(&b.path.len()).then_with(|| a.path.cmp(&b.path)));
    matches.truncate(50);
    Ok(matches)
}

#[tauri::command]
pub async fn editor_search(project: String, query: String) -> Result<Vec<SearchEntry>, String> {
    if query.len() > 256 { return Err("Search is too long".into()); }
    tauri::async_runtime::spawn_blocking(move || search(&project, &query)).await.map_err(|e| e.to_string())?
}

fn revision(meta: &Metadata, bytes: &[u8]) -> String {
    format!(
        "{}:{}:{}:{}:{:x}",
        meta.dev(),
        meta.ino(),
        meta.mtime(),
        meta.mtime_nsec(),
        Sha256::digest(bytes)
    )
}

pub fn open_regular(parent: &OwnedFd, path: &Path) -> std::io::Result<(File, Metadata)> {
    let handle = File::from(child(parent, path, OFlags::PATH)?);
    let meta = handle.metadata()?;
    if !meta.is_file() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Only regular files can be opened",
        ));
    }
    let file = File::open(format!("/proc/self/fd/{}", handle.as_raw_fd()))?;
    Ok((file, meta))
}

pub(crate) fn read(parent: &OwnedFd, path: &Path, limit: usize) -> io::Result<(Document, Metadata)> {
    let (file, meta) = open_regular(parent, path)?;
    let too_large = || {
        io::Error::new(
            ErrorKind::InvalidData,
            format!("This file is larger than {} KiB", limit / 1024),
        )
    };
    if meta.len() > limit as u64 {
        return Err(too_large());
    }
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(too_large());
    }
    let revision = revision(&meta, &bytes);
    let invalid_text = || io::Error::new(ErrorKind::InvalidData, "This file is not UTF-8 text");
    let text = String::from_utf8(bytes).map_err(|_| invalid_text())?;
    if text.contains('\0') {
        return Err(invalid_text());
    }
    Ok((Document { text, revision }, meta))
}

fn shared_draft(project: &str, path: &Path, limit: usize) -> Result<Document, String> {
    match read(&project_root(project)?, path, limit) {
        Ok((doc, _)) => Ok(doc),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Document {
            text: String::new(),
            revision: String::new(),
        }),
        Err(e) => Err(e.to_string()),
    }
}

fn claude_rules(directory: &OwnedFd, path: &Path) -> Result<String, String> {
    read(directory, path, RULES_LIMIT)
        .map(|(doc, _)| doc.text)
        .map_err(|e| {
            if e.kind() == ErrorKind::NotFound {
                "No personal CLAUDE.md found".into()
            } else {
                format!("Could not read personal CLAUDE.md: {e}")
            }
        })
}

fn personal_claude_path(file: &str) -> Result<(OwnedFd, std::path::PathBuf), String> {
    if let Some(folder) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|p| !p.is_empty()) {
        let folder = folder.to_str().ok_or("Invalid Claude configuration directory")?;
        return Ok((project_root(folder)?, file.into()));
    }
    let home = std::env::var("HOME").map_err(|_| "Home directory is unavailable")?;
    Ok((project_root(&home)?, Path::new(".claude").join(file)))
}

#[tauri::command]
pub async fn editor_claude_rules() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (root, path) = personal_claude_path("CLAUDE.md")?;
        claude_rules(&root, &path)
    })
    .await
    .map_err(|e| e.to_string())?
}

const CONFLICT: &str = "This file changed on disk. Copy your edits before closing and reopening it";

fn create_dir(parent: &OwnedFd, name: &str) -> Result<OwnedFd, String> {
    match fs::mkdirat(parent, name, Mode::RWXU) {
        Ok(()) | Err(rustix::io::Errno::EXIST) => {}
        Err(e) => return Err(e.to_string()),
    }
    open_dir(parent, Path::new(name)).map_err(|e| e.to_string())
}

fn save(project: &str, path: &Path, text: &str, expected: &str) -> Result<String, String> {
    let rules = path == Path::new(RULES_PATH);
    let mcp = path == Path::new(crate::mcp::PATH);
    let hooks = path == Path::new(crate::hooks::PATH);
    let plugins = path == Path::new(crate::plugins::PATH);
    let skill = skill_name(path);
    if rules && text.len() > RULES_LIMIT {
        return Err("Shared rules are limited to 32 KiB".into());
    }
    if skill.is_some() && text.len() > SKILL_LIMIT {
        return Err("Skill instructions are limited to 16 KiB".into());
    }
    if mcp {
        if text.len() > crate::mcp::LIMIT {
            return Err("Shared MCP configuration is limited to 16 KiB".into());
        }
        crate::mcp::parse(text)?;
    }
    if hooks {
        if text.len() > crate::hooks::LIMIT {
            return Err("Shared hooks are limited to 32 KiB".into());
        }
        crate::hooks::parse(text)?;
    }
    if plugins {
        if text.len() > crate::plugins::LIMIT {
            return Err("Shared plugin settings are limited to 8 KiB".into());
        }
        crate::plugins::parse(text)?;
    }
    if text.len() > TEXT_LIMIT || text.contains('\0') {
        return Err("Save requires UTF-8 text up to 2 MiB".into());
    }
    let root = project_root(project)?;
    let _save = SAVES.lock().unwrap();
    let shared_draft = expected.is_empty() && (rules || mcp || hooks || plugins || skill.is_some());
    let parent = if shared_draft {
        let parent = create_dir(&root, ".phobos")?;
        match skill {
            Some(name) => {
                let paths = project_skill_paths(&root)?;
                if paths.len() == SKILLS_MAX && !paths.iter().any(|file| Path::new(file) == path) {
                    return Err(format!(
                        "This project already has {SKILLS_MAX} shared skill folders"
                    ));
                }
                create_dir(&create_dir(&parent, "skills")?, name)?
            }
            None => parent,
        }
    } else {
        open_dir(&root, path.parent().ok_or("Choose a file")?).map_err(|e| e.to_string())?
    };
    let name = path.file_name().ok_or("Choose a file")?;
    let name = Path::new(name);
    let existing = match read(&parent, name, TEXT_LIMIT) {
        Ok((current, meta)) if current.revision == expected => Some(meta),
        Ok(_) => return Err(CONFLICT.into()),
        Err(e) if shared_draft && e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(e.to_string()),
    };
    write_file(
        &parent,
        name,
        text,
        existing.as_ref().map(|meta| (expected, meta)),
        CONFLICT,
    )
}

fn write_file(
    parent: &OwnedFd,
    name: &Path,
    text: &str,
    existing: Option<(&str, &Metadata)>,
    conflict: &str,
) -> Result<String, String> {
    let temp = format!(
        ".phobos-save-{}-{}",
        std::process::id(),
        NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
    );
    let mut file = File::from(
        fs::openat(
            parent,
            temp.as_str(),
            OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::CLOEXEC,
            Mode::RUSR | Mode::WUSR,
        )
        .map_err(|e| e.to_string())?,
    );
    let result = (|| {
        file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        if let Some((_, meta)) = existing {
            fs::fchmod(&file, Mode::from_bits_truncate(meta.mode() & 0o777))
                .map_err(|e| e.to_string())?;
        }
        file.sync_all().map_err(|e| e.to_string())?;
        let saved_revision = revision(
            &file.metadata().map_err(|e| e.to_string())?,
            text.as_bytes(),
        );
        if let Some((expected, _)) = existing {
            if read(parent, name, TEXT_LIMIT)
                .map_err(|e| e.to_string())?
                .0
                .revision
                != expected
            {
                return Err(conflict.into());
            }
            fs::renameat(parent, temp.as_str(), parent, name).map_err(|e| e.to_string())?;
        } else {
            fs::renameat_with(
                parent,
                temp.as_str(),
                parent,
                name,
                fs::RenameFlags::NOREPLACE,
            )
            .map_err(|e| {
                if e == rustix::io::Errno::EXIST {
                    conflict.into()
                } else {
                    e.to_string()
                }
            })?;
        }
        Ok(saved_revision)
    })();
    if result.is_err() {
        let _ = fs::unlinkat(parent, temp.as_str(), fs::AtFlags::empty());
    }
    result
}

#[tauri::command]
pub async fn editor_open_rules(project: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        shared_draft(&project, Path::new(RULES_PATH), RULES_LIMIT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_open_skill(project: String, name: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        shared_draft(&project, Path::new(&skill_path(&name)?), SKILL_LIMIT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_open_mcp(project: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        shared_draft(&project, Path::new(crate::mcp::PATH), crate::mcp::LIMIT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_open_hooks(project: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        shared_draft(&project, Path::new(crate::hooks::PATH), crate::hooks::LIMIT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_claude_hooks() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (root, path) = personal_claude_path("settings.json")?;
        let (doc, _) = read(&root, &path, TEXT_LIMIT)
            .map_err(|e| format!("Could not read personal Claude settings: {e}"))?;
        crate::hooks::from_claude(&doc.text)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn claude_plugin_ids() -> Result<std::collections::BTreeSet<String>, String> {
    let (root, path) = personal_claude_path("plugins/installed_plugins.json")?;
    let registry = match read(&root, &path, TEXT_LIMIT) {
        Ok((doc, _)) => doc.text,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Default::default()),
        Err(error) => return Err(format!("Could not read Claude's plugin registry: {error}")),
    };
    let relative = path.parent().and_then(Path::parent).ok_or("Invalid Claude registry path")?;
    let base = std::fs::read_link(format!("/proc/self/fd/{}", root.as_raw_fd()))
        .map_err(|error| format!("Could not locate Claude's plugin cache: {error}"))?;
    crate::plugins::installed_ids(&registry, &base.join(relative), |manifest| {
        open_regular(&root, &relative.join(manifest)).is_ok()
    })
}

#[tauri::command]
pub async fn editor_open_plugins(project: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        shared_draft(&project, Path::new(crate::plugins::PATH), crate::plugins::LIMIT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_claude_plugins() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let installed = claude_plugin_ids()?;
        let (root, path) = personal_claude_path("settings.json")?;
        let (doc, _) = read(&root, &path, TEXT_LIMIT)
            .map_err(|error| format!("Could not read personal Claude settings: {error}"))?;
        crate::plugins::from_claude(&doc.text, &installed)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_read_claude_mcp(project: String, file: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&file).strip_prefix("/").map_err(|_| "Choose an absolute file path")?;
        if !matches!(path.file_name().and_then(|name| name.to_str()), Some(".claude.json" | ".mcp.json")) {
            return Err("Choose a Claude .claude.json or .mcp.json file".into());
        }
        let (doc, _) = read(&project_root("/")?, path, TEXT_LIMIT).map_err(|e| e.to_string())?;
        crate::mcp::from_claude(&doc.text, &project)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_read_skill(file: String) -> Result<(String, String), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&file)
            .strip_prefix("/")
            .map_err(|_| "Choose an absolute file path")?;
        let name = path
            .parent()
            .and_then(Path::file_name)
            .and_then(|name| name.to_str())
            .ok_or("Choose a skill folder")?;
        skill_path(name)?;
        if path.file_name().and_then(|name| name.to_str()) != Some("SKILL.md") {
            return Err("Choose a SKILL.md file".into());
        }
        let (doc, _) = read(&project_root("/")?, path, SKILL_LIMIT).map_err(|e| e.to_string())?;
        Ok((name.into(), doc.text))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn export_rules(project: &str, filename: &str, expected: &str) -> Result<(), String> {
    if !matches!(filename, "AGENTS.md" | "CLAUDE.md") {
        return Err("Choose AGENTS.md or CLAUDE.md".into());
    }
    let root = project_root(project)?;
    let (doc, _) = read(&root, Path::new(RULES_PATH), RULES_LIMIT).map_err(|e| e.to_string())?;
    if doc.revision != expected {
        return Err("Shared rules changed on disk. Review them again before exporting".into());
    }
    if doc.text.trim().is_empty() {
        return Err("Save some shared rules before exporting".into());
    }
    write_file(
        &root,
        Path::new(filename),
        &doc.text,
        None,
        &format!("{filename} already exists"),
    )
    .map(|_| ())
}

#[tauri::command]
pub async fn editor_export_rules(
    project: String,
    filename: String,
    revision: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || export_rules(&project, &filename, &revision))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_list(project: String, directory: String) -> Result<Vec<Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || list(&project, &directory))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_read(project: String, path: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read(&project_root(&project)?, Path::new(&path), TEXT_LIMIT)
            .map(|(document, _)| document)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_save(
    project: String,
    path: String,
    text: String,
    revision: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || save(&project, Path::new(&path), &text, &revision))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_finds_paths_without_following_symlinks() {
        let root = std::env::temp_dir().join(format!("phobos-search-{}", std::process::id()));
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/Hello world.md"), "hello").unwrap();
        std::os::unix::fs::symlink("docs", root.join("linked")).unwrap();
        let path = root.to_str().unwrap();
        let found = search(path, "HELLO").unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].path, "docs/Hello world.md");
        assert!(search(path, "linked").unwrap().is_empty());
        assert!(search(path, "docs").unwrap().iter().any(|e| e.directory && e.path == "docs"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn project_files_reject_links_and_saves_detect_conflicts() {
        let root = std::env::temp_dir().join(format!("phobos-editor-test-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let path = root.to_str().unwrap();
        let file = root.join("note.txt");
        std::fs::write(&file, "before\n").unwrap();
        std::os::unix::fs::symlink(&file, root.join("link.txt")).unwrap();
        let dir = project_root(path).unwrap();
        assert!(read(&dir, Path::new("link.txt"), TEXT_LIMIT).is_err());
        assert!(read(&dir, Path::new("../note.txt"), TEXT_LIMIT).is_err());
        assert_eq!(
            list(path, "")
                .unwrap()
                .into_iter()
                .map(|e| e.name)
                .collect::<Vec<_>>(),
            ["note.txt"]
        );

        let (snapshot, _) = read(&dir, Path::new("note.txt"), TEXT_LIMIT).unwrap();
        std::fs::write(&file, "outside edit\n").unwrap();
        assert!(save(path, Path::new("note.txt"), "stale\n", &snapshot.revision).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "outside edit\n");
        let (fresh, _) = read(&dir, Path::new("note.txt"), TEXT_LIMIT).unwrap();
        let saved = save(path, Path::new("note.txt"), "saved\n", &fresh.revision).unwrap();
        let (reopened, _) = read(&dir, Path::new("note.txt"), TEXT_LIMIT).unwrap();
        assert_eq!(reopened.text, "saved\n");
        assert_eq!(reopened.revision, saved);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rules_import_and_export_preserve_existing_files() {
        let root = std::env::temp_dir().join(format!("phobos-rules-test-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let project = root.to_str().unwrap();
        let dir = project_root(project).unwrap();
        let source = Path::new(".claude/CLAUDE.md");
        std::fs::create_dir(root.join(".claude")).unwrap();
        std::fs::write(root.join(source), "Personal rules\n").unwrap();
        assert_eq!(claude_rules(&dir, source).unwrap(), "Personal rules\n");
        let draft = shared_draft(project, Path::new(RULES_PATH), RULES_LIMIT).unwrap();
        assert!(!root.join(".phobos").exists());
        let path = Path::new(RULES_PATH);
        let revision = save(project, path, "Shared rules\n", &draft.revision).unwrap();
        assert!(save(project, path, "Lost draft", &draft.revision).is_err());
        assert!(export_rules(project, "../AGENTS.md", &revision).is_err());
        assert!(export_rules(project, "AGENTS.md", "stale").is_err());
        assert!(!root.join("AGENTS.md").exists());
        std::fs::write(root.join("CLAUDE.md"), "Existing native rules").unwrap();
        assert!(export_rules(project, "CLAUDE.md", &revision).is_err());
        assert_eq!(
            std::fs::read_to_string(root.join("CLAUDE.md")).unwrap(),
            "Existing native rules"
        );
        export_rules(project, "AGENTS.md", &revision).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("AGENTS.md")).unwrap(),
            "Shared rules\n"
        );
        std::fs::remove_file(root.join(source)).unwrap();
        std::os::unix::fs::symlink(root.join("CLAUDE.md"), root.join(source)).unwrap();
        assert!(claude_rules(&dir, source).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}
