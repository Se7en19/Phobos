//! Detección de los CLIs de agentes instalados en la máquina.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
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
    /// Archivo cuya existencia indica sesión iniciada, relativo a $HOME. Nunca se lee.
    auth_file: Option<&'static str>,
}

const PROVIDERS: &[Provider] = &[
    Provider { id: ProviderId::Codex, name: "Codex", bins: &["codex"], auth_file: Some(".codex/auth.json") },
    Provider { id: ProviderId::Claude, name: "Claude Code", bins: &["claude"], auth_file: Some(".claude/.credentials.json") },
    Provider { id: ProviderId::Opencode, name: "OpenCode", bins: &["opencode"], auth_file: None },
    Provider { id: ProviderId::Command, name: "Command Code", bins: &["command-code", "commandcode", "cmd"], auth_file: None },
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
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let signed_in = binary.as_ref().and(p.auth_file).zip(home).map(|(f, h)| h.join(f).exists());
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

#[tauri::command]
pub fn git_branch(path: String) -> Option<String> {
    let head = std::fs::read_to_string(Path::new(&path).join(".git/HEAD")).ok()?;
    let head = head.trim();
    Some(head.strip_prefix("ref: refs/heads/").map_or_else(|| head.chars().take(7).collect(), str::to_string))
}

#[tauri::command]
pub fn local_user() -> String {
    std::env::var("USER").unwrap_or_else(|_| "you".into())
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert_eq!(git_branch(dir.display().to_string()).as_deref(), Some("feat/jwt-auth"));
        std::fs::write(dir.join(".git/HEAD"), "0123456789abcdef\n").unwrap();
        assert_eq!(git_branch(dir.display().to_string()).as_deref(), Some("0123456"));
        assert_eq!(git_branch("/nonexistent-phobos".into()), None);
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
