//! Ejecuta Claude Code sin interfaz y normaliza su stream-json a eventos de Phobos.
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentEvent {
    Session { session_id: String },
    Text { text: String },
    Tool { name: String, summary: String },
    Done { ok: bool, error: Option<String>, cost_usd: Option<f64>, duration_ms: Option<u64> },
}

#[derive(Serialize, Clone)]
struct Envelope<'a> {
    turn_id: &'a str,
    #[serde(flatten)]
    event: &'a AgentEvent,
}

/// Primer campo de texto útil del input de una herramienta, para mostrarlo en una línea.
fn tool_summary(input: &Value) -> String {
    for k in ["command", "file_path", "path", "pattern", "url", "query", "description"] {
        if let Some(s) = input.get(k).and_then(Value::as_str) {
            return s.lines().next().unwrap_or("").chars().take(160).collect();
        }
    }
    String::new()
}

/// Una línea del stream de `claude -p --output-format stream-json` → 0..n eventos.
pub fn normalize(line: &str) -> Vec<AgentEvent> {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return vec![] };
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => v["session_id"]
            .as_str()
            .map(|s| vec![AgentEvent::Session { session_id: s.into() }])
            .unwrap_or_default(),
        Some("stream_event") => {
            let d = &v["event"]["delta"];
            match (v["event"]["type"].as_str(), d["type"].as_str(), d["text"].as_str()) {
                (Some("content_block_delta"), Some("text_delta"), Some(t)) if !t.is_empty() => {
                    vec![AgentEvent::Text { text: t.into() }]
                }
                _ => vec![],
            }
        }
        // El texto ya llegó en deltas; del mensaje completo solo se toman las herramientas.
        Some("assistant") => v["message"]["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|b| b["type"] == "tool_use")
            .map(|b| AgentEvent::Tool {
                name: b["name"].as_str().unwrap_or("tool").into(),
                summary: tool_summary(&b["input"]),
            })
            .collect(),
        Some("result") => {
            let ok = v["is_error"] != true && v["subtype"] == "success";
            vec![AgentEvent::Done {
                ok,
                error: (!ok).then(|| v["result"].as_str().unwrap_or("The agent stopped with an error").into()),
                cost_usd: v["total_cost_usd"].as_f64(),
                duration_ms: v["duration_ms"].as_u64(),
            }]
        }
        _ => vec![],
    }
}

#[derive(Default)]
pub struct Turns(Mutex<HashMap<String, Arc<Mutex<Child>>>>);

fn emit(app: &AppHandle, turn_id: &str, event: &AgentEvent) {
    let _ = app.emit("agent-event", Envelope { turn_id, event });
}

/// Modos de permiso que Phobos ofrece; cualquier otro valor cae al seguro.
fn permission_mode(auto_edit: bool) -> &'static str {
    if auto_edit { "acceptEdits" } else { "default" }
}

fn build_command(bin: std::path::PathBuf, project_path: &str, prompt: &str, session_id: Option<&str>, auto_edit: bool, trusted: bool) -> Command {
    let mut cmd = Command::new(bin);
    cmd.args(["-p", prompt, "--output-format", "stream-json", "--include-partial-messages", "--verbose"])
        .args(["--permission-mode", permission_mode(auto_edit && trusted)])
        .current_dir(project_path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Proyecto sin confiar: se ignoran sus settings.json (hooks, permisos y MCP los puede traer un repo ajeno).
    // Proyecto sin confiar: se ignoran sus settings.json y su .mcp.json (hooks, permisos y servidores
    // que puede traer un repo ajeno), y no se deja que el agente los plante para cuando se confíe.
    // ponytail: --strict-mcp-config también apaga tus MCP de usuario aquí; pasar --mcp-config con ellos si se extrañan
    if !trusted {
        cmd.args(["--setting-sources", "user", "--strict-mcp-config"]);
        cmd.args(["--disallowedTools", "Edit(.claude/**)", "Write(.claude/**)", "Edit(.mcp.json)", "Write(.mcp.json)"]);
    }
    if let Some(s) = session_id.filter(|s| !s.is_empty()) {
        cmd.args(["--resume", s]);
    }
    cmd
}

#[tauri::command]
pub async fn start_turn(
    app: AppHandle,
    turns: State<'_, Turns>,
    turn_id: String,
    project_path: String,
    prompt: String,
    session_id: Option<String>,
    auto_edit: bool,
    trusted_fingerprint: Option<String>,
) -> Result<(), String> {
    let current = {
        let p = project_path.clone();
        tauri::async_runtime::spawn_blocking(move || read_config(&p).fingerprint).await.unwrap_or_default()
    };
    let trusted = !current.is_empty() && trusted_fingerprint.is_some_and(|f| f == current);
    let bin = crate::providers::find_in_path("claude").ok_or("Claude Code is not installed")?;
    let mut cmd = build_command(bin, &project_path, &prompt, session_id.as_deref(), auto_edit, trusted);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start Claude Code: {e}"))?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let mut stderr = child.stderr.take().ok_or("no stderr")?;
    let child = Arc::new(Mutex::new(child));
    turns.0.lock().unwrap().insert(turn_id.clone(), child.clone());

    std::thread::spawn(move || {
        let err_buf = std::thread::spawn(move || {
            let mut s = String::new();
            let _ = stderr.read_to_string(&mut s);
            s
        });
        let mut finished = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            for ev in normalize(&line) {
                finished |= matches!(ev, AgentEvent::Done { .. });
                emit(&app, &turn_id, &ev);
            }
        }
        let status = child.lock().unwrap().wait();
        if !finished {
            // Murió sin resultado (proceso matado, fallo al arrancar, sesión inexistente...).
            let stderr = err_buf.join().unwrap_or_default();
            let msg = stderr.trim().lines().last().map(str::to_string)
                .unwrap_or_else(|| format!("The agent exited unexpectedly ({})", status.map(|s| s.to_string()).unwrap_or_default()));
            emit(&app, &turn_id, &AgentEvent::Done { ok: false, error: Some(msg), cost_usd: None, duration_ms: None });
        }
        app.state::<Turns>().0.lock().unwrap().remove(&turn_id);
    });
    Ok(())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ConfigFile {
    file: String,
    content: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ProjectConfig {
    files: Vec<ConfigFile>,
    /// SHA-256 de lo que "Trust project" activa; si cambia, la confianza ya no vale.
    /// Vacía cuando algún archivo no se puede revisar entero: no se puede confiar.
    fingerprint: String,
    problem: Option<String>,
}

const CONFIG_FILES: &[&str] = &[".claude/settings.json", ".claude/settings.local.json", ".mcp.json"];
const CONFIG_MAX: u64 = 256 * 1024;

fn read_config(path: &str) -> ProjectConfig {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    let mut files = vec![];
    for f in CONFIG_FILES {
        let full = std::path::Path::new(path).join(f);
        let meta = match std::fs::symlink_metadata(&full) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return blocked(files, format!("{f} cannot be read: {e}")),
        };
        if !meta.file_type().is_file() {
            return blocked(files, format!("{f} is a symlink or not a regular file"));
        }
        let mut bytes = vec![];
        let read = std::fs::File::open(&full).and_then(|fh| fh.take(CONFIG_MAX + 1).read_to_end(&mut bytes));
        if let Err(e) = read {
            return blocked(files, format!("{f} cannot be read: {e}"));
        }
        if bytes.len() as u64 > CONFIG_MAX {
            return blocked(files, format!("{f} is larger than {} KB and cannot be reviewed", CONFIG_MAX / 1024));
        }
        h.update(f.as_bytes());
        h.update((bytes.len() as u64).to_le_bytes());
        h.update(&bytes);
        files.push(ConfigFile { file: f.to_string(), content: String::from_utf8_lossy(&bytes).into_owned() });
    }
    ProjectConfig { files, fingerprint: format!("{:x}", h.finalize()), problem: None }
}

fn blocked(files: Vec<ConfigFile>, problem: String) -> ProjectConfig {
    ProjectConfig { files, fingerprint: String::new(), problem: Some(problem) }
}

/// Los archivos que "Trust project" activará, completos, para revisarlos antes de confiar.
#[tauri::command]
pub async fn project_config(path: String) -> ProjectConfig {
    tauri::async_runtime::spawn_blocking(move || read_config(&path))
        .await
        .unwrap_or_else(|_| blocked(vec![], "Could not read the project configuration".into()))
}

#[tauri::command]
pub fn stop_turn(turns: State<'_, Turns>, turn_id: String) {
    if let Some(c) = turns.0.lock().unwrap().get(&turn_id) {
        let _ = c.lock().unwrap().kill();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Contra Claude Code real (gasta unos centavos): `cargo test -- --ignored real_claude`.
    #[test]
    #[ignore]
    fn real_claude_turn_streams_text_and_finishes() {
        let bin = crate::providers::find_in_path("claude").expect("claude");
        let mut cmd = build_command(bin, ".", "Responde solo con la palabra: hola", None, false, false);
        let out = cmd.args(["--model", "haiku"]).output().expect("spawn");
        let events: Vec<_> = String::from_utf8_lossy(&out.stdout).lines().flat_map(normalize).collect();
        assert!(events.iter().any(|e| matches!(e, AgentEvent::Session { .. })), "{events:?}");
        assert!(events.iter().any(|e| matches!(e, AgentEvent::Text { .. })), "{events:?}");
        assert!(matches!(events.last(), Some(AgentEvent::Done { ok: true, .. })), "{events:?}");
        // reanudar con la sesión devuelta
        let sid = events.iter().find_map(|e| if let AgentEvent::Session { session_id } = e { Some(session_id.clone()) } else { None }).unwrap();
        let bin = crate::providers::find_in_path("claude").unwrap();
        let out2 = build_command(bin, ".", "¿Qué palabra dijiste? Una sola palabra", Some(&sid), false, false).args(["--model", "haiku"]).output().unwrap();
        let ev2: Vec<_> = String::from_utf8_lossy(&out2.stdout).lines().flat_map(normalize).collect();
        assert!(matches!(ev2.last(), Some(AgentEvent::Done { ok: true, .. })), "{ev2:?}");
    }

    #[test]
    fn project_config_lists_existing_files_only() {
        let dir = std::env::temp_dir().join(format!("phobos-cfg-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".claude")).unwrap();
        std::fs::write(dir.join(".mcp.json"), "{\"mcpServers\":{}}").unwrap();
        let path: String = dir.to_string_lossy().into();
        let got = read_config(&path);
        assert_eq!(got.files, vec![ConfigFile { file: ".mcp.json".into(), content: "{\"mcpServers\":{}}".into() }]);
        // cualquier cambio (incluido un archivo nuevo) cambia la huella
        std::fs::write(dir.join(".claude/settings.json"), "{}").unwrap();
        assert_ne!(read_config(&path).fingerprint, got.fingerprint);
        std::fs::write(dir.join(".mcp.json"), " {\"mcpServers\":{}}").unwrap();
        let again = read_config(&path).fingerprint;
        assert_eq!(again, read_config(&path).fingerprint);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn symlinks_and_oversized_files_block_trust() {
        let dir = std::env::temp_dir().join(format!("phobos-blk-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path: String = dir.to_string_lossy().into();
        std::os::unix::fs::symlink("/etc/hostname", dir.join(".mcp.json")).unwrap();
        let c = read_config(&path);
        assert!(c.fingerprint.is_empty() && c.problem.is_some());
        std::fs::remove_file(dir.join(".mcp.json")).unwrap();
        std::fs::write(dir.join(".mcp.json"), vec![b' '; CONFIG_MAX as usize + 1]).unwrap();
        let c = read_config(&path);
        assert!(c.fingerprint.is_empty() && c.problem.is_some() && c.files.is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn untrusted_project_loads_only_user_settings() {
        let args = |t| build_command("claude".into(), ".", "x", None, false, t).get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        let untrusted = args(false);
        assert!(untrusted.windows(2).any(|w| w == ["--setting-sources", "user"]));
        assert!(untrusted.contains(&"--strict-mcp-config".to_string()));
        assert!(untrusted.contains(&"Write(.mcp.json)".to_string()));
        assert!(!args(true).iter().any(|a| a == "--setting-sources" || a == "--strict-mcp-config" || a == "--disallowedTools"));
    }

    #[test]
    fn text_delta_becomes_text() {
        let l = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hola"}}}"#;
        assert_eq!(normalize(l), vec![AgentEvent::Text { text: "Hola".into() }]);
    }

    #[test]
    fn thinking_delta_and_garbage_are_ignored() {
        let l = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"x"}}}"#;
        assert!(normalize(l).is_empty());
        assert!(normalize("not json").is_empty());
    }

    #[test]
    fn init_gives_session_and_tool_use_gives_tool() {
        let i = r#"{"type":"system","subtype":"init","session_id":"abc"}"#;
        assert_eq!(normalize(i), vec![AgentEvent::Session { session_id: "abc".into() }]);
        let t = r#"{"type":"assistant","message":{"content":[{"type":"text","text":"x"},{"type":"tool_use","name":"Bash","input":{"command":"ls -la\nmore"}}]}}"#;
        assert_eq!(normalize(t), vec![AgentEvent::Tool { name: "Bash".into(), summary: "ls -la".into() }]);
    }

    #[test]
    fn result_maps_success_and_error() {
        let ok = r#"{"type":"result","subtype":"success","is_error":false,"result":"hi","total_cost_usd":0.01,"duration_ms":900}"#;
        assert_eq!(normalize(ok), vec![AgentEvent::Done { ok: true, error: None, cost_usd: Some(0.01), duration_ms: Some(900) }]);
        let bad = r#"{"type":"result","subtype":"error_during_execution","is_error":true,"result":"boom"}"#;
        assert_eq!(normalize(bad), vec![AgentEvent::Done { ok: false, error: Some("boom".into()), cost_usd: None, duration_ms: None }]);
    }
}
