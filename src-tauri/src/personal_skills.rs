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

/// Las skills que ayudan a gastar menos tokens viajan con la app (resources/skills). Cada una se copia al
/// catálogo una sola vez: `.seeded` recuerda cuáles, así que borrar o apagar una no se deshace al actualizar.
pub fn seed_bundled(app: &AppHandle) -> Result<(), String> {
    let bundle = app.path().resource_dir().map_err(|e| e.to_string())?.join("skills");
    let root = directory(app)?;
    seed_into(&root, &bundle)?;
    keep_core(&root, &bundle)
}

/// Skills Phobos treats as part of the product. Unlike the starter skills they come back if removed or turned
/// off, and a newer bundled copy replaces yours. ponytail: edits to a core skill are overwritten on launch.
const CORE: &[&str] = &["goldfish"];

fn keep_core(root: &Path, bundle: &Path) -> Result<(), String> {
    for name in CORE {
        let source = bundle.join(name).join("SKILL.md");
        let Ok(new) = std::fs::read(&source) else { continue };
        if std::fs::read(root.join(name).join("SKILL.md")).ok().as_deref() != Some(&new) {
            let _ = std::fs::remove_dir_all(root.join(name));
            import_into(root, &source)?;
        }
        let _ = std::fs::remove_file(root.join(".disabled").join(name));
    }
    Ok(())
}

fn seed_into(root: &Path, bundle: &Path) -> Result<(), String> {
    let Ok(entries) = std::fs::read_dir(bundle) else { return Ok(()) };
    let marker = root.join(".seeded");
    let mut seeded: std::collections::BTreeSet<String> = std::fs::read_to_string(&marker)
        .unwrap_or_default().lines().map(str::to_owned).collect();
    let before = seeded.len();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if seeded.contains(&name) { continue; }
        // Una que el usuario ya tenía con ese nombre se respeta; si no se pudo copiar, se reintenta al abrir.
        if root.join(&name).exists() || import_into(root, &entry.path().join("SKILL.md")).is_ok() {
            seeded.insert(name);
        }
    }
    if seeded.len() == before { return Ok(()); }
    std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
    std::fs::write(marker, seeded.into_iter().collect::<Vec<_>>().join("\n")).map_err(|e| e.to_string())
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
    fn seeds_bundled_skills_once_and_respects_what_the_user_removed() {
        let base = std::env::temp_dir().join(format!("phobos-seed-{}", std::process::id()));
        let (bundle, root) = (base.join("bundle"), base.join("catalog"));
        for name in ["ponytail", "caveman"] {
            std::fs::create_dir_all(bundle.join(name)).unwrap();
            std::fs::write(bundle.join(name).join("SKILL.md"), "Be brief").unwrap();
        }
        std::fs::create_dir_all(root.join("caveman")).unwrap();
        std::fs::write(root.join("caveman/SKILL.md"), "Mine").unwrap();
        seed_into(&root, &bundle).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("ponytail/SKILL.md")).unwrap(), "Be brief");
        assert_eq!(std::fs::read_to_string(root.join("caveman/SKILL.md")).unwrap(), "Mine");
        std::fs::remove_dir_all(root.join("ponytail")).unwrap();
        seed_into(&root, &bundle).unwrap();
        assert!(!root.join("ponytail").exists());
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn core_skills_return_when_removed_or_turned_off() {
        let base = std::env::temp_dir().join(format!("phobos-core-{}", std::process::id()));
        let (bundle, root) = (base.join("bundle"), base.join("catalog"));
        std::fs::create_dir_all(bundle.join("goldfish")).unwrap();
        std::fs::write(bundle.join("goldfish/SKILL.md"), "v2").unwrap();
        keep_core(&root, &bundle).unwrap();
        std::fs::create_dir_all(root.join(".disabled")).unwrap();
        std::fs::write(root.join(".disabled/goldfish"), "").unwrap();
        std::fs::write(root.join("goldfish/SKILL.md"), "mine").unwrap();
        keep_core(&root, &bundle).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("goldfish/SKILL.md")).unwrap(), "v2");
        assert!(enabled(&root, "goldfish").unwrap());
        std::fs::remove_dir_all(root.join("goldfish")).unwrap();
        keep_core(&root, &bundle).unwrap();
        assert!(root.join("goldfish/SKILL.md").exists());
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn indexes_enabled_skills_by_their_first_sentence() {
        let root = std::env::temp_dir().join(format!("phobos-index-{}", std::process::id()));
        let skill = |name: &str, text: &str| { std::fs::create_dir_all(root.join(name)).unwrap(); std::fs::write(root.join(name).join("SKILL.md"), text).unwrap(); };
        skill("lazy", "---\nname: lazy\ndescription: >\n  Write less code. Use on any coding task.\n---\nBody");
        skill("manual", "---\nname: manual\ndescription: Hand only.\ndisable-model-invocation: true\n---\n");
        skill("off", "---\ndescription: \"Turned off.\"\n---\n");
        skill("bare", "No frontmatter");
        std::fs::create_dir_all(root.join(".disabled")).unwrap();
        std::fs::write(root.join(".disabled/off"), "").unwrap();
        let index = index_in(&root).unwrap();
        assert!(index.contains("- lazy: Write less code. Use on any coding task. ("), "{index}");
        assert_eq!(summary(&format!("---\ndescription: {}\n---", "word ".repeat(60))).unwrap(), format!("{}…", "word ".repeat(40).trim()));
        assert!(!index.contains("manual") && !index.contains("off") && !index.contains("bare"));
        std::fs::remove_dir_all(&root).unwrap();
        assert!(index_in(&root).is_none());
    }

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

/// The skills dir, for permission rules that let the agent read a skill it picks from the index.
pub fn catalog(app: &AppHandle) -> Option<PathBuf> { directory(app).ok() }

/// A one-line-per-skill index so the model picks a skill itself and reads only that SKILL.md.
/// ponytail: ~50 tokens a skill, sent once per chat; rank by the prompt if catalogs grow past ~40.
pub fn index(app: &AppHandle) -> Option<String> { index_in(&directory(app).ok()?) }

const INDEX_LIMIT: usize = 4 * 1024;

fn index_in(root: &Path) -> Option<String> {
    let mut names: Vec<_> = std::fs::read_dir(root).ok()?.flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| crate::editor::skill_path(n).is_ok() && enabled(root, n).unwrap_or(false))
        .collect();
    names.sort();
    let mut out = String::new();
    for name in names {
        let Ok(text) = std::fs::read_to_string(root.join(&name).join("SKILL.md")) else { continue };
        // Skills the user wants to start by hand (/name) stay out of the index.
        let Some(about) = summary(&text) else { continue };
        let line = format!("- {name}: {about} ({})\n", root.join(&name).join("SKILL.md").display());
        if out.len() + line.len() > INDEX_LIMIT { break; }
        out.push_str(&line);
    }
    (!out.is_empty()).then(|| format!("Skills you may use. When one clearly fits the request, read its SKILL.md first and follow it; otherwise ignore this list. Do not read a skill just to check it.\n{out}"))
}

/// The frontmatter description, cut to 200 chars at a word. None if the skill opts out of model invocation.
fn summary(text: &str) -> Option<String> {
    let front = text.strip_prefix("---")?.split("\n---").next()?;
    if front.lines().any(|l| l.trim() == "disable-model-invocation: true") { return None; }
    let mut lines = front.lines().skip_while(|l| !l.starts_with("description:"));
    let first = lines.next()?.trim_start_matches("description:").trim();
    let mut desc = if matches!(first, ">" | ">-" | "|" | "|-") { String::new() } else { first.trim_matches(['"', '\'']).to_owned() };
    for l in lines.take_while(|l| l.starts_with(' ') || l.starts_with('\t')) { desc.push(' '); desc.push_str(l.trim()); }
    // ponytail: a plain cut keeps the "use when" part most descriptions put early; 200 chars ≈ 45 tokens.
    let desc = desc.trim();
    if desc.chars().count() <= 200 { return (!desc.is_empty()).then(|| desc.to_owned()); }
    let cut: String = desc.chars().take(200).collect();
    Some(format!("{}…", cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head)))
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
