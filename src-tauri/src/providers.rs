//! Detección de los CLIs de agentes instalados en la máquina.
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone)]
pub struct ProviderStatus {
    pub id: &'static str,
    pub name: &'static str,
    pub binary: Option<String>,
    pub version: Option<String>,
    /// None = no se puede saber (el CLI no deja un archivo de sesión conocido).
    pub signed_in: Option<bool>,
    pub check_ms: u64,
}

struct Provider {
    id: &'static str,
    name: &'static str,
    bins: &'static [&'static str],
    /// Archivo cuya existencia indica sesión iniciada, relativo a $HOME. Nunca se lee.
    auth_file: Option<&'static str>,
}

const PROVIDERS: &[Provider] = &[
    Provider { id: "codex", name: "Codex", bins: &["codex"], auth_file: Some(".codex/auth.json") },
    Provider { id: "claude", name: "Claude Code", bins: &["claude"], auth_file: Some(".claude/.credentials.json") },
    Provider { id: "opencode", name: "OpenCode", bins: &["opencode"], auth_file: Some(".local/share/opencode/auth.json") },
    Provider { id: "command", name: "Command Code", bins: &["command-code", "commandcode"], auth_file: None },
];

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
        .map(|dir| dir.join(bin))
        .find(|p| p.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0))
}

// ponytail: sin crate de timeout; el hilo queda colgado si el CLI nunca termina (se limpia al cerrar la app)
fn run_version(bin: &Path) -> Option<String> {
    let bin = bin.to_path_buf();
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let out = Command::new(bin).arg("--version").stdin(Stdio::null()).output();
        let _ = tx.send(out);
    });
    let out = rx.recv_timeout(VERSION_TIMEOUT).ok()?.ok()?;
    parse_version(&format!("{}\n{}", String::from_utf8_lossy(&out.stderr), String::from_utf8_lossy(&out.stdout)))
}

fn check(p: &Provider) -> ProviderStatus {
    let t0 = Instant::now();
    let binary = p.bins.iter().find_map(|b| find_in_path(b));
    let version = binary.as_deref().and_then(run_version);
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let signed_in = binary.as_ref().and(p.auth_file).zip(home).map(|(f, h)| h.join(f).exists());
    ProviderStatus {
        id: p.id,
        name: p.name,
        binary: binary.map(|b| b.display().to_string()),
        version,
        signed_in,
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
