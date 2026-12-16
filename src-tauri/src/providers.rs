//! Detección de los CLIs de agentes instalados en la máquina.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{mpsc, OnceLock};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProviderId {
    Codex,
    Claude,
    Opencode,
    Command,
}

#[derive(Serialize, Clone)]
pub struct ProviderStatus {
    pub id: ProviderId,
    pub name: &'static str,
    pub binary: Option<String>,
    pub version: Option<String>,
    /// None = no se puede saber (el CLI no deja un archivo de sesión conocido).
    pub signed_in: Option<bool>,
    pub chat_supported: bool,
    pub board_supported: bool,
    pub check_ms: u64,
}

struct Provider {
    id: ProviderId,
    name: &'static str,
    bins: &'static [&'static str],
    /// Archivo cuya existencia indica sesión iniciada, relativo a la carpeta de datos de Phobos. Nunca se lee.
    auth_file: Option<&'static str>,
    /// Variable que apunta el CLI a su carpeta propia dentro de la de Phobos, y esa carpeta.
    own_home: Option<(&'static str, &'static str)>,
    login: &'static [&'static str],
}

const PROVIDERS: &[Provider] = &[
    Provider { id: ProviderId::Codex, name: "Codex", bins: &["codex"], auth_file: Some("codex/auth.json"),
        own_home: Some(("CODEX_HOME", "codex")), login: &["login"] },
    Provider { id: ProviderId::Claude, name: "Claude Code", bins: &["claude"], auth_file: Some("claude/.credentials.json"),
        own_home: Some(("CLAUDE_CONFIG_DIR", "claude")), login: &["auth", "login"] },
    // ponytail: OpenCode y Command Code guardan la sesión en su carpeta de siempre; moverla exigiría cambiar
    // XDG_DATA_HOME, que arrastra todo lo demás del CLI.
    Provider { id: ProviderId::Opencode, name: "OpenCode", bins: &["opencode2", "opencode"], auth_file: None, own_home: None, login: &["auth", "login"] },
    Provider { id: ProviderId::Command, name: "Command Code", bins: &["command-code", "commandcode", "cmd"], auth_file: None, own_home: None, login: &["login"] },
];

impl ProviderId {
    fn info(self) -> &'static Provider {
        PROVIDERS.iter().find(|p| p.id == self).unwrap()
    }

    pub fn name(self) -> &'static str {
        self.info().name
    }

    pub fn binary(self) -> Option<PathBuf> {
        self.info().bins.iter().find_map(|bin| find_in_path(bin))
    }

    pub fn chat_supported(self, version: Option<&str>) -> bool {
        if self != Self::Opencode { return true; }
        // Older V2 builds did not exclude every project config source with the disable flag.
        let mut parts = version.unwrap_or_default().split('.').map(str::parse::<u32>);
        matches!((parts.next(), parts.next(), parts.next()),
            (Some(Ok(2)), Some(Ok(minor)), Some(Ok(patch))) if (minor, patch) >= (5, 1))
    }
}

pub type LoginCommand = (PathBuf, &'static [&'static str], Option<(&'static str, PathBuf)>);

/// What the sign-in terminal runs: the CLI, its login arguments and, for a provider with its own
/// folder in Phobos, the variable that points the session there (the folder is created).
pub fn login_command(id: ProviderId) -> Result<LoginCommand, String> {
    let p = id.info();
    let bin = id.binary().ok_or_else(|| format!("{} is not installed", p.name))?;
    let home = match p.own_home {
        Some((var, dir)) => {
            let dir = DATA_DIR.get().ok_or("Phobos data folder unavailable")?.join(dir);
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            Some((var, dir))
        }
        None => None,
    };
    Ok((bin, p.login, home))
}

static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Phobos's app data folder, set once at startup; the CLIs' own config folders live in it.
pub fn set_data_dir(dir: PathBuf) {
    let _ = DATA_DIR.set(dir);
}

/// Phobos's Codex folder, used once you log in to it (`CODEX_HOME=<data>/codex codex login`):
/// ~/.codex's AGENTS.md, skills, hooks and plugins stay out.
pub fn isolated_codex_home() -> Option<PathBuf> {
    Some(DATA_DIR.get()?.join("codex")).filter(|dir| dir.join("auth.json").is_file())
}

/// Phobos is OpenCode's only configuration: its own config folder, no CLAUDE.md and no skills from
/// ~/.agents or ~/.claude. Credentials live in OpenCode's data folder, so your login still works.
pub fn isolate_opencode(cmd: &mut Command) {
    cmd.env("OPENCODE_DISABLE_PROJECT_CONFIG", "1").env("OPENCODE_DISABLE_CLAUDE_CODE", "1");
    if let Some(dir) = DATA_DIR.get().map(|dir| dir.join("opencode")) {
        if prepare_opencode_dir(&dir).is_ok() { cmd.env("OPENCODE_CONFIG_DIR", dir); }
    }
}

/// OpenCode has no switch for ~/.agents/skills, so deny the skill action. Other keys you add stay.
fn prepare_opencode_dir(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join("opencode.json");
    let mut settings = std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .filter(serde_json::Value::is_object).unwrap_or_else(|| serde_json::json!({}));
    settings["permissions"] = serde_json::json!([{ "action": "skill", "resource": "*", "effect": "deny" }]);
    std::fs::write(path, settings.to_string())
}

const VERSION_TIMEOUT: Duration = Duration::from_secs(20);

/// Última versión semver (a.b.c) que aparece en la salida; los wrappers imprimen ruido antes.
pub fn parse_version(out: &str) -> Option<String> {
    out.split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .map(|t| t.trim_matches('.'))
        .filter(|t| {
            let parts: Vec<&str> = t.split('.').collect();
            parts.len() >= 3 && parts.iter().all(|p| !p.is_empty())
        })
        .last()
        .map(str::to_string)
}

pub fn find_in_path(bin: &str) -> Option<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter_map(|dir| std::path::absolute(dir.join(bin)).ok())
        .find(|p| p.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0))
}

// ponytail: sin crate de timeout; el hilo queda colgado si el CLI nunca termina (se limpia al cerrar la app)
pub fn run_version(bin: &Path, cwd: Option<&Path>) -> Option<String> {
    let mut cmd = Command::new(bin);
    if let Some(cwd) = cwd { cmd.current_dir(cwd); }
    command_version(cmd)
}

pub fn command_version(mut cmd: Command) -> Option<String> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let out = cmd.arg("--version").stdin(Stdio::null()).output();
        let _ = tx.send(out);
    });
    let out = rx.recv_timeout(VERSION_TIMEOUT).ok()?.ok()?;
    out.status.success().then(|| {
        parse_version(&format!("{}\n{}", String::from_utf8_lossy(&out.stderr), String::from_utf8_lossy(&out.stdout)))
    }).flatten()
}

fn check(p: &Provider) -> ProviderStatus {
    let t0 = Instant::now();
    let binary = p.id.binary();
    let version = binary.as_deref().and_then(|bin| run_version(bin, None));
    let chat_supported = p.id.chat_supported(version.as_deref());
    // The session Phobos itself uses, not the CLI's usual one.
    let signed_in = binary.as_ref().and(p.auth_file).zip(DATA_DIR.get()).map(|(f, d)| d.join(f).exists());
    ProviderStatus {
        id: p.id,
        name: p.name,
        binary: binary.map(|b| b.display().to_string()),
        version,
        signed_in,
        chat_supported,
        board_supported: chat_supported && (p.id == ProviderId::Codex || find_in_path("bwrap").is_some()),
        check_ms: t0.elapsed().as_millis() as u64,
    }
}

#[tauri::command]
pub async fn detect_providers() -> Vec<ProviderStatus> {
    tauri::async_runtime::spawn_blocking(|| {
        let handles: Vec<_> = PROVIDERS.iter().map(|p| std::thread::spawn(move || check(p))).collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ModelOption {
    pub provider: ProviderId,
    /// Quien fabrica el modelo (anthropic, openai, google…): agrupa la lista.
    pub vendor: String,
    pub id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub efforts: Option<Vec<String>>,
}

fn option(provider: ProviderId, vendor: &str, id: &str, label: &str) -> ModelOption {
    ModelOption { provider, vendor: vendor.into(), id: id.into(), label: label.into(), efforts: None }
}

/// `opencode models` imprime `proveedor/modelo` por línea.
pub fn parse_opencode_models(out: &str) -> Vec<ModelOption> {
    out.lines().filter_map(|l| {
        let l = l.trim();
        let (vendor, name) = l.split_once('/')?;
        let ok = |s: &str| !s.is_empty() && s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.:".contains(c));
        (ok(vendor) && ok(name)).then(|| option(ProviderId::Opencode, vendor, l, name))
    }).collect()
}

/// `~/.codex/models_cache.json` lo escribe Codex: solo los modelos que él mismo lista.
pub fn parse_codex_models(json: &str) -> Vec<ModelOption> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json) else { return vec![] };
    v["models"].as_array().into_iter().flatten().filter(|m| m["visibility"] == "list").filter_map(|m| {
        let slug = m["slug"].as_str()?;
        let label = m["display_name"].as_str().unwrap_or(slug);
        let mut model = option(ProviderId::Codex, "openai", slug, label);
        model.efforts = m["supported_reasoning_levels"].as_array().map(|levels| {
            ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"].into_iter()
                .filter(|level| levels.iter().any(|v| v["effort"].as_str() == Some(*level)))
                .map(str::to_owned).collect()
        });
        Some(model)
    }).collect()
}

fn codex_models() -> Vec<ModelOption> {
    let global = std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".codex"));
    // A freshly logged in isolated folder has no cache until its first turn.
    [isolated_codex_home(), global].into_iter().flatten()
        .find_map(|dir| std::fs::read_to_string(dir.join("models_cache.json")).ok())
        .map(|json| parse_codex_models(&json)).unwrap_or_default()
}

pub fn codex_effort<'a>(model: Option<&str>, level: Option<&'a str>) -> Option<&'a str> {
    let level = level?;
    if let Some(id) = model {
        if let Some(levels) = codex_models().into_iter().find(|m| m.id == id).and_then(|m| m.efforts) {
            return levels.iter().any(|s| s == level).then_some(level);
        }
    }
    matches!(level, "low" | "medium" | "high" | "xhigh").then_some(level)
}

#[tauri::command]
pub async fn list_models() -> Vec<ModelOption> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut all = vec![
            option(ProviderId::Claude, "anthropic", "claude-fable-5-2", "Fable 5.2"),
            option(ProviderId::Claude, "anthropic", "claude-opus-5-5", "Opus 5.5"),
            option(ProviderId::Claude, "anthropic", "claude-sonnet-5-5", "Sonnet 5.5"),
            option(ProviderId::Claude, "anthropic", "claude-haiku-5-5", "Haiku 5.5"),
        ];
        all.extend(codex_models());
        if let Some(bin) = ProviderId::Opencode.binary() {
            let (tx, rx) = mpsc::channel();
            let mut models = Command::new(bin);
            isolate_opencode(&mut models);
            std::thread::spawn(move || { let _ = tx.send(models.arg("models").stdin(Stdio::null()).output()); });
            if let Some(out) = rx.recv_timeout(Duration::from_secs(5)).ok().and_then(|r| r.ok()).filter(|o| o.status.success()) {
                all.extend(parse_opencode_models(&String::from_utf8_lossy(&out.stdout)));
            }
        }
        all
    })
    .await
    .unwrap_or_default()
}

pub(crate) fn git(path: &str, args: &[&str]) -> Result<String, String> {
    git_bytes(path, args).map(|output| String::from_utf8_lossy(&output).into_owned())
}

pub(crate) fn git_bytes(path: &str, args: impl IntoIterator<Item = impl AsRef<std::ffi::OsStr>>) -> Result<Vec<u8>, String> {
    let out = Command::new("git").arg("-C").arg(path).args(args).env("GIT_TERMINAL_PROMPT", "0").stdin(Stdio::null()).output().map_err(|e| format!("Could not run git: {e}"))?;
    if out.status.success() { return Ok(out.stdout); }
    Err(String::from_utf8_lossy(&out.stderr).trim().chars().take(300).collect())
}

fn refs(path: &str, prefix: &str) -> Result<Vec<String>, String> {
    Ok(git(path, &["for-each-ref", "--format=%(refname)", "--sort=-committerdate", prefix])?
        .lines().filter(|l| !l.ends_with("/HEAD")).filter_map(|l| l.strip_prefix(prefix)?.strip_prefix('/')).map(str::to_string).collect())
}

#[derive(Serialize, Default)]
pub struct Branches {
    local: Vec<String>,
    /// Como `origin/feature`; reflejan el último `git fetch`, aquí no se toca la red.
    remote: Vec<String>,
}

#[tauri::command]
pub async fn git_branches(path: String) -> Branches {
    tauri::async_runtime::spawn_blocking(move || Branches {
        local: refs(&path, "refs/heads").unwrap_or_default(),
        remote: refs(&path, "refs/remotes").unwrap_or_default(),
    })
    .await
    .unwrap_or_default()
}

/// Cambia a una rama que ya existe; una remota crea su rama local de seguimiento. Git se niega si hay cambios que se pisarían.
#[tauri::command]
pub async fn git_checkout(path: String, branch: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let missing = || "That branch does not exist".to_string();
        if branch.starts_with('-') { return Err(missing()); }
        if refs(&path, "refs/heads")?.contains(&branch) { return git(&path, &["switch", &branch]).map(|_| ()); }
        if !refs(&path, "refs/remotes")?.contains(&branch) { return Err(missing()); }
        match branch.split_once('/') {
            Some((_, name)) if refs(&path, "refs/heads")?.iter().any(|b| b == name) => git(&path, &["switch", name]).map(|_| ()),
            _ => git(&path, &["switch", "--track", &branch]).map(|_| ()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, PartialEq, Serialize)]
pub struct GitBranch {
    name: String,
    pub(crate) ahead: Option<u64>,
}

#[tauri::command]
pub async fn git_branch(path: String) -> Result<Option<GitBranch>, String> {
    tauri::async_runtime::spawn_blocking(move || read_branch(&path)).await.map_err(|e| e.to_string())
}

pub(crate) fn read_branch(path: &str) -> Option<GitBranch> {
    let dot = Path::new(path).join(".git");
    let git_dir = match std::fs::read_to_string(&dot) {
        Ok(f) => dot.parent()?.join(f.trim().strip_prefix("gitdir:")?.trim()),
        Err(_) => dot,
    };
    let head = std::fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let head = head.trim();
    let Some(name) = head.strip_prefix("ref: refs/heads/") else {
        return Some(GitBranch { name: head.chars().take(7).collect(), ahead: None });
    };
    // Sin rama de seguimiento, la distancia es desconocida, no cero.
    let ahead = git(path, &["rev-list", "--count", "@{upstream}..HEAD", "--"])
        .ok().and_then(|value| value.trim().parse().ok());
    Some(GitBranch { name: name.to_owned(), ahead })
}

#[tauri::command]
pub fn local_user() -> String {
    // Una app lanzada desde el menú puede no heredar $USER: el nombre de la carpeta personal es el respaldo.
    std::env::var("USER").or_else(|_| std::env::var("LOGNAME")).ok().filter(|u| !u.is_empty())
        .or_else(|| std::env::var_os("HOME").and_then(|h| Path::new(&h).file_name().map(|n| n.to_string_lossy().into_owned())))
        .unwrap_or_else(|| "you".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_lists_parse_and_reject_junk() {
        let o = parse_opencode_models("opencode/big-pickle\nanthropic/claude-haiku-5-5\n\nnot a model\nbad/we ird\n");
        assert_eq!(o.len(), 2);
        assert_eq!((o[1].vendor.as_str(), o[1].id.as_str(), o[1].label.as_str()), ("anthropic", "anthropic/claude-haiku-5-5", "claude-haiku-5-5"));
        let c = parse_codex_models(r#"{"models":[{"slug":"gpt-6-sol","display_name":"GPT-6 Sol","visibility":"list"},{"slug":"x","visibility":"hide"}]}"#);
        assert_eq!(c, vec![option(ProviderId::Codex, "openai", "gpt-6-sol", "GPT-6 Sol")]);
        let models = parse_codex_models(r#"{"models":[
            {"slug":"a","visibility":"list","supported_reasoning_levels":[{"effort":"ultra"},{"effort":"low"},{"effort":"--flag"},{"effort":"low"}]},
            {"slug":"b","visibility":"list","supported_reasoning_levels":[]}
        ]}"#);
        assert_eq!(models[0].efforts.as_ref().unwrap(), &["low", "ultra"]);
        assert_eq!(models[1].efforts, Some(vec![]));
        assert_eq!(codex_effort(None, Some("ultra")), None);
        assert_eq!(codex_effort(None, Some("high")), Some("high"));
        assert!(parse_codex_models("nope").is_empty());
    }

    #[test]
    fn parse_version_takes_last_semver() {
        assert_eq!(parse_version("codex-cli 0.177.0").as_deref(), Some("0.177.0"));
        assert_eq!(parse_version("Done in 22ms using pnpm v12.21.0\n1.19.6").as_deref(), Some("1.19.6"));
        assert_eq!(parse_version("2.1.345 (Claude Code)").as_deref(), Some("2.1.345"));
        assert_eq!(parse_version("error"), None);
        assert_eq!(parse_version("version 1.2"), None);
    }

    #[test]
    fn git_branch_reads_head() {
        let dir = std::env::temp_dir().join(format!("phobos-git-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        std::fs::write(dir.join(".git/HEAD"), "ref: refs/heads/feat/jwt-auth\n").unwrap();
        assert_eq!(read_branch(dir.to_str().unwrap()), Some(GitBranch { name: "feat/jwt-auth".into(), ahead: None }));
        std::fs::write(dir.join(".git/HEAD"), "0123456789abcdef\n").unwrap();
        assert_eq!(read_branch(dir.to_str().unwrap()), Some(GitBranch { name: "0123456".into(), ahead: None }));
        assert_eq!(read_branch("/nonexistent-phobos"), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn checkout_only_switches_to_existing_local_branches() {
        let dir = std::env::temp_dir().join(format!("phobos-switch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.display().to_string();
        for args in [&["init", "-q", "-b", "main"][..], &["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"], &["branch", "feat/a"]] { git(&p, args).unwrap(); }
        assert_eq!(refs(&p, "refs/heads").unwrap().len(), 2);
        let run = |b: &str| tauri::async_runtime::block_on(git_checkout(p.clone(), b.into()));
        assert!(run("feat/a").is_ok());
        assert_eq!(git(&p, &["branch", "--show-current"]).unwrap().trim(), "feat/a");
        assert!(run("nope").is_err());
        assert!(run("--detach").is_err());
        // Una remota nueva crea su rama local de seguimiento.
        git(&p, &["remote", "add", "origin", "/nonexistent-remote"]).unwrap();
        git(&p, &["update-ref", "refs/remotes/origin/feat/b", "HEAD"]).unwrap();
        git(&p, &["update-ref", "refs/remotes/origin/HEAD", "HEAD"]).unwrap();
        assert_eq!(refs(&p, "refs/remotes").unwrap(), vec!["origin/feat/b".to_string()]);
        assert!(run("origin/feat/b").is_ok());
        assert_eq!(git(&p, &["branch", "--show-current"]).unwrap().trim(), "feat/b");
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[derive(serde::Serialize)]
pub struct AppInfo {
    version: String,
    arch: &'static str,
    data_dir: String,
    cache_dir: String,
}

#[tauri::command]
pub fn app_info(app: tauri::AppHandle) -> Result<AppInfo, String> {
    use tauri::Manager;
    let path = app.path();
    let show = |dir: Result<std::path::PathBuf, tauri::Error>| dir.map(|p| p.display().to_string()).map_err(|e| e.to_string());
    Ok(AppInfo {
        version: app.package_info().version.to_string(),
        arch: std::env::consts::ARCH,
        data_dir: show(path.app_data_dir())?,
        cache_dir: show(path.app_cache_dir())?,
    })
}

/// Abre en el gestor de archivos solo las carpetas propias de Phobos.
#[tauri::command]
pub fn open_app_folder(app: tauri::AppHandle, kind: String) -> Result<(), String> {
    use tauri::Manager;
    let path = app.path();
    let dir = match kind.as_str() {
        "data" => path.app_data_dir(),
        "cache" => path.app_cache_dir(),
        _ => return Err("Unknown folder".into()),
    }.map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::process::Command::new("xdg-open").arg(&dir).spawn().map(|_| ()).map_err(|e| format!("Could not open the folder: {e}"))
}
