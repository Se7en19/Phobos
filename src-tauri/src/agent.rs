//! Ejecuta los CLIs sin interfaz y normaliza su salida a eventos de Phobos.
use crate::{claude_input, command_acp, hooks, mcp, plugins, providers::ProviderId};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentEvent {
    Session { session_id: String },
    Text { text: String },
    Thought { text: String },
    Tool {
        name: String,
        summary: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        command: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        search: Option<crate::search::Search>,
    },
    ToolResult { id: String, output: String, failed: bool },
    /// Claude Code picked up a message that was sent while the turn ran.
    Steered { id: String },
    Done { ok: bool, error: Option<String>, cost_usd: Option<f64>, duration_ms: Option<u64> },
}

#[derive(Serialize, Clone)]
struct Envelope<'a> {
    turn_id: &'a str,
    #[serde(flatten)]
    event: &'a AgentEvent,
    #[serde(skip_serializing_if = "Option::is_none")]
    tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    context: Option<ContextUsage>,
}

#[derive(Clone, Serialize, Default)]
struct ContextUsage {
    /// El modelo que respondió de verdad, tal como lo informa el CLI.
    model: String,
    input: u64,
    cache: u64,
    output: u64,
    limit: Option<u64>,
}

impl ContextUsage {
    // El resultado agrega varias llamadas. Solo el último mensaje refleja la ventana actual.
    fn observe(&mut self, v: &Value) {
        if !v["parent_tool_use_id"].is_null() { return; }
        match v["type"].as_str() {
            Some("assistant") => {
                let message = &v["message"];
                let usage = &message["usage"];
                let Some(input) = usage["input_tokens"].as_u64() else { return };
                self.model = message["model"].as_str().unwrap_or_default().into();
                self.input = input;
                self.cache = usage["cache_read_input_tokens"].as_u64().unwrap_or(0)
                    .saturating_add(usage["cache_creation_input_tokens"].as_u64().unwrap_or(0));
                self.output = usage["output_tokens"].as_u64().unwrap_or(0);
                self.limit = None;
            }
            Some("result") => {
                self.limit = v["modelUsage"][&self.model]["contextWindow"].as_u64().filter(|n| *n > 0);
            }
            _ => {}
        }
    }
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

/// Commands and their output are shown in the chat; anything longer is cut there.
const TOOL_TEXT_LIMIT: usize = 2000;

fn clip(text: &str) -> String {
    match text.char_indices().nth(TOOL_TEXT_LIMIT) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_owned(),
    }
}

fn tool_event(id: &Value, name: &str, input: &Value) -> AgentEvent {
    let command = input["command"].as_str().map(clip);
    // A command shows in its own box, so its row carries the description instead.
    let label = input["description"].as_str().filter(|_| command.is_some()).or(input["skill"].as_str());
    AgentEvent::Tool {
        name: name.into(),
        summary: label.map_or_else(|| tool_summary(input), |text| tool_summary(&serde_json::json!({ "description": text }))),
        id: id.as_str().map(Into::into),
        command,
        search: crate::search::classify(name, input),
    }
}

fn tool_result(id: &Value, output: &str, failed: bool) -> Option<AgentEvent> {
    Some(AgentEvent::ToolResult { id: id.as_str()?.into(), output: clip(output.trim_end()), failed })
}

/// Una línea del stream de `claude -p --output-format stream-json` → 0..n eventos.
#[cfg(test)]
fn normalize(line: &str) -> Vec<AgentEvent> {
    normalize_provider(ProviderId::Claude, line)
}

fn normalize_claude(v: &Value) -> Vec<AgentEvent> {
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
            .map(|b| tool_event(&b["id"], b["name"].as_str().unwrap_or("tool"), &b["input"]))
            .collect(),
        // Our own messages come back when Claude reads them; the rest of `user` is tool output.
        Some("user") if v["isReplay"] == true => v["uuid"].as_str().map(|id| vec![AgentEvent::Steered { id: id.into() }]).unwrap_or_default(),
        Some("user") => v["message"]["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|b| b["type"] == "tool_result")
            .filter_map(|b| {
                let text = b["content"].as_str().map(str::to_owned).unwrap_or_else(|| {
                    b["content"].as_array().into_iter().flatten().filter_map(|part| part["text"].as_str()).collect::<Vec<_>>().join("\n")
                });
                let text = if text == "(Bash completed with no output)" { "" } else { &text };
                tool_result(&b["tool_use_id"], text, b["is_error"] == true)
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

fn session(id: &Value) -> Vec<AgentEvent> {
    id.as_str().map(|s| AgentEvent::Session { session_id: s.into() }).into_iter().collect()
}

fn response(value: &Value) -> Vec<AgentEvent> {
    value.as_str().filter(|s| !s.is_empty()).map(|s| AgentEvent::Text { text: s.into() }).into_iter().collect()
}

#[cfg(test)]
fn normalize_provider(provider: ProviderId, line: &str) -> Vec<AgentEvent> {
    stream_events(provider, line, &mut None, &mut ContextUsage::default())
}

fn reported_tokens(provider: ProviderId, v: &Value) -> Option<u64> {
    let usage = &v["usage"];
    match (provider, v["type"].as_str()?) {
        (ProviderId::Claude, "result") => {
            let total = usage["input_tokens"].as_u64()?.checked_add(usage["output_tokens"].as_u64()?)?;
            total.checked_add(usage["cache_creation_input_tokens"].as_u64().unwrap_or(0))?
                .checked_add(usage["cache_read_input_tokens"].as_u64().unwrap_or(0))
        }
        // Codex includes cached tokens in input_tokens.
        (ProviderId::Codex, "turn.completed") => usage["input_tokens"].as_u64()?.checked_add(usage["output_tokens"].as_u64()?),
        (ProviderId::Opencode, "step_finish") => v["part"]["tokens"]["total"].as_u64(),
        (ProviderId::Command, "result") => usage["totalTokens"].as_u64(),
        _ => None,
    }
}

fn stream_events(provider: ProviderId, line: &str, tokens: &mut Option<u64>, context: &mut ContextUsage) -> Vec<AgentEvent> {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return vec![] };
    if provider == ProviderId::Claude { context.observe(&v); }
    if let Some(count) = reported_tokens(provider, &v) {
        // Claude reports one result per turn it ran, and a late message gets a turn of its own.
        *tokens = if matches!(provider, ProviderId::Opencode | ProviderId::Claude) { tokens.unwrap_or(0).checked_add(count) } else { Some(count) };
    }
    match provider {
        ProviderId::Claude => normalize_claude(&v),
        ProviderId::Codex => match v["type"].as_str() {
            Some("thread.started") => session(&v["thread_id"]),
            Some("item.completed") if v["item"]["type"] == "reasoning" => v["item"]["text"].as_str().filter(|s| !s.is_empty()).map(|s| vec![AgentEvent::Thought { text: s.into() }]).unwrap_or_default(),
            Some("item.completed") if v["item"]["type"] == "agent_message" => v["item"]["text"].as_str().filter(|s| !s.is_empty()).map(|s| vec![AgentEvent::Text { text: format!("{s}\n\n") }]).unwrap_or_default(),
            Some("item.started") if v["item"]["type"] == "command_execution" => vec![tool_event(&v["item"]["id"], "Shell", &v["item"])],
            Some("item.completed") if v["item"]["type"] == "command_execution" => tool_result(
                &v["item"]["id"], v["item"]["aggregated_output"].as_str().unwrap_or_default(), v["item"]["exit_code"].as_i64().is_some_and(|code| code != 0),
            ).into_iter().collect(),
            // Only whether it failed: the chat shows command output, not MCP results.
            Some("item.completed") if v["item"]["type"] == "mcp_tool_call" =>
                tool_result(&v["item"]["id"], "", v["item"]["status"] == "failed").into_iter().collect(),
            Some("item.started") if v["item"]["type"] == "mcp_tool_call" =>
                vec![tool_event(&v["item"]["id"], v["item"]["tool"].as_str().unwrap_or("MCP"), &v["item"]["arguments"])],
            Some("turn.completed") => vec![AgentEvent::Done { ok: true, error: None, cost_usd: None, duration_ms: None }],
            Some("turn.failed") => vec![AgentEvent::Done {
                ok: false, error: Some(v["error"]["message"].as_str().unwrap_or("Codex turn failed").into()),
                cost_usd: None, duration_ms: None,
            }],
            _ => vec![],
        },
        ProviderId::Command => match v["type"].as_str() {
            Some("event") if v["event"]["type"] == "tool_running" =>
                vec![tool_event(&Value::Null, v["event"]["toolName"].as_str().unwrap_or("tool"), &v["event"])],
            Some("result") => {
                let ok = v["subtype"] == "success";
                let mut events = session(&v["sessionId"]);
                events.extend(response(&v["finalText"]));
                events.push(AgentEvent::Done {
                    ok,
                    error: (!ok).then(|| v["error"].as_str().unwrap_or("Command Code turn failed").into()),
                    cost_usd: None,
                    duration_ms: v["durationMs"].as_u64(),
                });
                events
            }
            _ => vec![],
        },
        ProviderId::Opencode => match v["type"].as_str() {
            Some("step_start") => session(&v["sessionID"]),
            Some("text") => response(&v["part"]["text"]),
            // OpenCode reports a tool once it has finished, output included.
            Some("tool_use") => {
                let (id, state) = (&v["part"]["callID"], &v["part"]["state"]);
                let mut events = vec![tool_event(id, v["part"]["tool"].as_str().unwrap_or("tool"), &state["input"])];
                events.extend(state["output"].as_str().and_then(|output| tool_result(id, output, state["status"] == "error")));
                events
            }
            Some("error") => vec![AgentEvent::Done {
                ok: false, error: Some(v["error"]["message"].as_str().unwrap_or("OpenCode turn failed").into()),
                cost_usd: None, duration_ms: None,
            }],
            _ => vec![],
        },
    }
}

#[derive(Default)]
pub struct Turns {
    active: Mutex<HashMap<String, ActiveTurn>>,
    /// Running Claude turns that accept more messages.
    inputs: Mutex<HashMap<String, SharedInput>>,
    providers: Mutex<HashMap<String, ProviderId>>,
}

impl Turns {
    pub fn shutdown(&self) {
        for turn in self.active.lock().unwrap().values_mut() {
            match turn {
                slot @ ActiveTurn::Starting => *slot = ActiveTurn::Stopped,
                ActiveTurn::Running(child) => {
                    let _ = child.lock().unwrap().kill();
                }
                ActiveTurn::Stopped => {}
            }
        }
    }
}

type SharedInput = Arc<Mutex<claude_input::Input<ChildStdin>>>;

enum ActiveTurn {
    Starting,
    Stopped,
    Running(Arc<Mutex<Child>>),
}

struct StartingTurn<'a> {
    turns: &'a Turns,
    id: &'a str,
}

impl Drop for StartingTurn<'_> {
    fn drop(&mut self) {
        let mut active = self.turns.active.lock().unwrap();
        if matches!(active.get(self.id), Some(ActiveTurn::Starting | ActiveTurn::Stopped)) {
            active.remove(self.id);
        }
    }
}

fn emit(app: &AppHandle, turn_id: &str, event: &AgentEvent) {
    let _ = app.emit("agent-event", Envelope { turn_id, event, tokens: None, context: None });
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentAccess { Standard, Edit, Plan, Auto }

/// The prompt goes in through stdin (see `claude_input`).
fn build_command(bin: std::path::PathBuf, project_path: &str, session_id: Option<&str>, mode: &str, trusted: bool) -> Command {
    let mut cmd = Command::new(bin);
    cmd.args(["-p", "--input-format", "stream-json", "--replay-user-messages", "--output-format", "stream-json", "--include-partial-messages", "--verbose"])
        .args(["--permission-mode", mode])
        .current_dir(project_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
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

// Pruning per provider. A new provider gets the same audit: list the tools its CLI loads by default, measure
// each with `scripts/bench-tokens.py run --candidate`, and drop only those that cut tokens without lowering Pass@1.
// OpenCode already denies skills and the browser in providers::prepare_opencode_dir; Command Code's -p mode
// withholds its interactive tools by itself.
const UNUSED_CODEX_FEATURES: &[&str] = &["apps", "image_generation", "sleep_tool", "goals"];
const UNUSED_CLAUDE_TOOLS: &str = "CronCreate,CronDelete,CronList,DesignSync,EnterWorktree,ExitWorktree,ListAgents,McpTaskCheck,Monitor,PushNotification,RemoteTrigger,ReportFindings,ScheduleWakeup,SendMessage,TaskStop";

/// Esfuerzo de razonamiento: solo valores conocidos del CLI; cualquier otro se ignora.
fn effort_level<'a>(effort: Option<&'a str>, allowed: &[&str]) -> Option<&'a str> {
    effort.filter(|level| allowed.contains(level))
}

/// `images`: archivos ya validados de la carpeta de adjuntos. Codex y OpenCode los reciben como adjuntos;
/// Claude Code, por ruta en el prompt y con esa carpeta como directorio permitido.
fn build_provider_command_with_mcp(
    provider: ProviderId, bin: std::path::PathBuf, project_path: &str, prompt: &str,
    session_id: Option<&str>, model: Option<&str>, effort: Option<&str>, access: AgentAccess, approved: Option<&ProjectConfig>,
    images: &[std::path::PathBuf], personal_mcp: Vec<mcp::Server>, query: &str,
) -> Result<(Command, Vec<Value>), String> {
    if access == AgentAccess::Auto && (approved.is_none() || !matches!(provider, ProviderId::Claude | ProviderId::Codex)) {
        return Err("Auto mode requires a trusted project and a supported provider".into());
    }
    if session_id.is_some_and(|s| {
        !s.starts_with(|c: char| c.is_ascii_alphanumeric())
            || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    }) {
        return Err("Invalid agent session ID".into());
    }
    let mut cmd = Command::new(&bin);
    let servers = if provider == ProviderId::Command && access != AgentAccess::Edit {
        vec![]
    } else {
        mcp::merge(personal_mcp, approved.map_or_else(|| Ok(vec![]), ProjectConfig::mcp_servers)?, query)
    };
    let mut acp_servers = vec![];
    match provider {
        ProviderId::Claude => {
            let mode = match access {
                AgentAccess::Auto => "auto",
                AgentAccess::Plan => "plan",
                AgentAccess::Edit if approved.is_some() => "acceptEdits",
                _ => "manual",
            };
            cmd = build_command(bin, project_path, session_id, mode, approved.is_some());
            mcp::configure(&mut cmd, provider, project_path, &servers);
            let mut plugins = false;
            if let Some(config) = approved {
                let settings = config.claude_settings(query)?;
                plugins = settings.get("enabledPlugins").is_some();
                if settings != serde_json::json!({}) {
                    cmd.arg(format!("--settings={settings}"));
                }
            }
            // Every loaded tool's definition is resent on every request. These only serve a long-lived
            // interactive session (cron, worktrees, notifications, agent messaging), and Skill carries the
            // built-in skill catalog, which Phobos skills don't use. Measured with scripts/bench-tokens.py:
            // about 10k fewer input tokens a request. MCP tools stay: pruning them cost more, not less.
            let mut unused = UNUSED_CLAUDE_TOOLS.to_owned();
            if !plugins { unused.push_str(",Skill"); }
            cmd.args(["--disallowedTools", &unused]);
            if let Some(model) = model { cmd.arg(format!("--model={model}")); }
            if let Some(level) = effort_level(effort, &["low", "medium", "high", "xhigh", "max"]) { cmd.arg(format!("--effort={level}")); }
            if let Some(dir) = images.first().and_then(|p| p.parent()) { cmd.arg(format!("--add-dir={}", dir.display())); }
        }
        ProviderId::Codex => {
            // Phobos is the only configuration: skip ~/.codex/config.toml and execpolicy rules (login still works).
            cmd.args(["exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules"]);
            // ~/.agents/skills follows $HOME, not CODEX_HOME, so turn the skill list off.
            cmd.args(["--config", "skills.include_instructions=false"]);
            // Tools a Phobos turn never uses (connector apps, image generation, sleep, goals): about 1.2k fewer
            // input tokens a request, measured with scripts/bench-tokens.py --provider codex.
            for feature in UNUSED_CODEX_FEATURES { cmd.args(["--disable", feature]); }
            if access == AgentAccess::Auto {
                // Codex mantiene workspace-write y revisa las solicitudes de acceso a .git y a la red.
                cmd.arg("--approve-for-me");
            } else {
                let sandbox = if access == AgentAccess::Edit { "workspace-write" } else { "read-only" };
                cmd.args(["--config", "approval_policy=\"never\"", "--sandbox", sandbox]);
            }
            mcp::configure(&mut cmd, provider, project_path, &servers);
            if let Some(model) = model { cmd.arg(format!("--model={model}")); }
            if let Some(level) = crate::providers::codex_effort(model, effort) { cmd.args(["--config", &format!("model_reasoning_effort=\"{level}\"")]); }
            if let Some(id) = session_id { cmd.args(["resume", id]); }
            for image in images { cmd.arg("--image").arg(image); }
            cmd.args(["--", prompt]);
        }
        ProviderId::Command => {
            // --safe-mode only drops mods and plugins; --no-skills keeps the user's skills out too.
            cmd.args(["--safe-mode", "--no-skills", "--skip-onboarding", "--no-auto-update"]);
            if access == AgentAccess::Edit {
                acp_servers = mcp::acp(project_path, &servers)?;
                cmd.arg("acp");
            } else {
                cmd.args(["--output-format", "json", "--permission-mode", "plan"]);
                if let Some(model) = model { cmd.arg(format!("--model={model}")); }
                if let Some(id) = session_id { cmd.args(["--resume", id]); }
                cmd.arg(format!("--print={prompt}"));
            }
        }
        ProviderId::Opencode => {
            mcp::configure(&mut cmd, provider, project_path, &servers);
            let agent = if access == AgentAccess::Edit { "build" } else { "plan" };
            crate::providers::isolate_opencode(&mut cmd);
            cmd.args(["run", "--standalone", "--format", "json", "--agent", agent]);
            if let Some(model) = model { cmd.arg(format!("--model={model}")); }
            if let Some(id) = session_id { cmd.args(["--session", id]); }
            for image in images { cmd.arg("--file").arg(image); }
            cmd.args(["--", prompt]);
        }
    }
    let stdin = if provider == ProviderId::Claude { Stdio::piped() } else { Stdio::null() };
    cmd.current_dir(project_path).stdin(stdin).stdout(Stdio::piped()).stderr(Stdio::piped());
    Ok((cmd, acp_servers))
}

#[cfg(test)]
fn build_provider_command(provider: ProviderId, bin: std::path::PathBuf, project_path: &str, prompt: &str, session_id: Option<&str>, model: Option<&str>, effort: Option<&str>, access: AgentAccess, approved: Option<&ProjectConfig>, images: &[std::path::PathBuf]) -> Result<Command, String> {
    build_provider_command_with_mcp(provider, bin, project_path, prompt, session_id, model, effort, access, approved, images, vec![], &format!("{provider:?}\n{access:?}\n{prompt}").to_lowercase()).map(|(cmd, _)| cmd)
}

fn read_only_workspace_command(cmd: Command, sandbox: &std::path::Path, project: &std::path::Path) -> Command {
    let mut protected = Command::new(sandbox);
    protected.args(["--new-session", "--die-with-parent", "--unshare-pid", "--bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--ro-bind"])
        .arg(project).arg(project)
        .arg("--chdir").arg(project)
        .arg("--").arg(cmd.get_program()).args(cmd.get_args())
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    for (key, value) in cmd.get_envs() {
        if let Some(value) = value { protected.env(key, value); }
        else { protected.env_remove(key); }
    }
    protected
}

/// Phobos is Claude Code's only configuration once you log in to its own config folder
/// (`CLAUDE_CONFIG_DIR=<data>/claude claude`, then /login): ~/.claude's CLAUDE.md, hooks,
/// skills and plugins stay out (measured: ~23k input tokens a turn instead of 39k+). Chats
/// started before keep resuming from ~/.claude.
fn isolated_claude_home(dir: &std::path::Path, session_id: Option<&str>) -> bool {
    dir.join(".credentials.json").is_file() && session_id.is_none_or(|id| {
        id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') && std::fs::read_dir(dir.join("projects")).into_iter().flatten().flatten()
            .any(|project| project.path().join(format!("{id}.jsonl")).is_file())
    })
}

/// Whether the isolated Codex folder holds the session being resumed, stored as
/// sessions/<year>/<month>/<day>/rollout-<date>-<id>.jsonl. Older chats stay in ~/.codex.
fn codex_owns_session(dir: &std::path::Path, id: &str) -> bool {
    let suffix = format!("-{id}.jsonl");
    let mut folders = vec![dir.join("sessions")];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) { folders.push(entry.path()); }
            else if entry.file_name().to_string_lossy().ends_with(&suffix) { return true; }
        }
    }
    false
}

/// The isolated folder's user settings. Claude still finds ~/.claude/CLAUDE.md by walking up
/// from the project, so exclude it, and let it read the skill catalog outside the project.
fn prepare_claude_home(dir: &std::path::Path, home: &std::path::Path) -> std::io::Result<()> {
    let path = dir.join("settings.json");
    let mut settings = std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .filter(Value::is_object).unwrap_or_else(|| serde_json::json!({}));
    settings["claudeMdExcludes"] = serde_json::json!([format!("{}/.claude/**", home.display())]);
    let skills = dir.with_file_name("skills");
    settings["permissions"] = serde_json::json!({ "allow": [format!("Read(/{}/**)", skills.display())] });
    std::fs::write(path, settings.to_string())
}

/// Adds a message to a running Claude turn.
#[tauri::command]
pub async fn steer_turn(
    app: AppHandle,
    turns: State<'_, Turns>,
    turn_id: String,
    message_id: String,
    prompt: String,
    images: Option<Vec<String>>,
) -> Result<(), String> {
    let images = images.unwrap_or_default();
    if images.len() > 6 { return Err("Attach at most 6 images per message".into()); }
    let images = if images.is_empty() { vec![] } else { crate::attachments::checked(&crate::attachments::dir(&app)?, &images)? };
    let input = turns.inputs.lock().unwrap().get(&turn_id).cloned().ok_or("This turn does not accept more messages")?;
    let text = claude_input::with_images(&prompt, &images);
    tauri::async_runtime::spawn_blocking(move || input.lock().unwrap().send(&message_id, &text))
        .await.map_err(|e| format!("Could not send the message: {e}"))?
}

#[tauri::command]
pub async fn start_turn(
    app: AppHandle,
    turns: State<'_, Turns>,
    turn_id: String,
    project_path: String,
    provider: ProviderId,
    prompt: String,
    history: Option<String>,
    session_id: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    access: AgentAccess,
    trusted_fingerprint: Option<String>,
    skill: Option<String>,
    personal_rules: Option<String>,
    personal_mcp: Option<String>,
    graph_after_turn: bool,
    images: Option<Vec<String>>,
) -> Result<(), String> {
    if personal_rules.as_ref().is_some_and(|rules| rules.len() > crate::editor::RULES_LIMIT || rules.contains('\0')) {
        return Err("Personal rules must be valid text up to 32 KiB".into());
    }
    let personal_mcp = match personal_mcp.filter(|text| !text.trim().is_empty()) {
        Some(text) if text.len() <= mcp::LIMIT => mcp::parse_personal(&text)?,
        Some(_) => return Err("MCP configuration exceeds 16 KiB".into()),
        None => vec![],
    };
    let images = images.unwrap_or_default();
    if images.len() > 6 { return Err("Attach at most 6 images per message".into()); }
    if !images.is_empty() && provider == ProviderId::Command {
        return Err(format!("{} cannot read pasted images", provider.name()));
    }
    let images = if images.is_empty() { vec![] } else { crate::attachments::checked(&crate::attachments::dir(&app)?, &images)? };
    {
        use std::collections::hash_map::Entry;
        let mut active = turns.active.lock().unwrap();
        let Entry::Vacant(entry) = active.entry(turn_id.clone()) else { return Err("Turn already started".into()); };
        entry.insert(ActiveTurn::Starting);
    }
    let starting = StartingTurn { turns: &turns, id: &turn_id };
    let name = provider.name();
    let bin = provider.binary().ok_or_else(|| format!("{name} is not installed"))?;
    let workspace = if access == AgentAccess::Plan && provider != ProviderId::Codex {
        let sandbox = crate::providers::find_in_path("bwrap").ok_or("Planning with this provider requires Bubblewrap to protect the project")?;
        let path = project_path.clone();
        let project = tauri::async_runtime::spawn_blocking(move || std::fs::canonicalize(path))
            .await.map_err(|e| format!("Could not resolve the project: {e}"))?
            .map_err(|e| format!("Could not resolve the project: {e}"))?;
        Some((sandbox, project))
    } else {
        None
    };
    if provider == ProviderId::Opencode {
        if let Some(reason) = opencode_project_code(std::path::Path::new(&project_path)) { return Err(reason); }
        let binary = bin.clone();
        let path = std::path::PathBuf::from(&project_path);
        let workspace = workspace.clone();
        // Shims such as mise can select another CLI version in the project directory.
        let version = tauri::async_runtime::spawn_blocking(move || {
            if let Some((sandbox, project)) = workspace {
                let mut probe = Command::new(binary);
                crate::providers::isolate_opencode(&mut probe);
                crate::providers::command_version(read_only_workspace_command(probe, &sandbox, &project))
            } else {
                crate::providers::run_version(&binary, Some(&path))
            }
        })
            .await.unwrap_or_default();
        if !provider.chat_supported(version.as_deref()) {
            return Err("OpenCode requires a supported V2 release (2.5.1 or newer)".into());
        }
    }
    let switching = turns.providers.lock().unwrap().get(&project_path).is_some_and(|last| *last != provider);
    if switching {
        let path = project_path.clone();
        let id = turn_id.clone();
        let checkpoint = tauri::async_runtime::spawn_blocking(move || crate::checkpoint::save(&path, &id))
            .await.map_err(|e| format!("Could not save the Git checkpoint: {e}"))?
            .map_err(|e| format!("Could not save the Git checkpoint: {e}"))?;
        if let Some(reference) = checkpoint {
            emit(&app, &turn_id, &AgentEvent::Tool { name: "Git checkpoint".into(), summary: reference, id: None, command: None, search: None });
        }
    }
    let path = match &workspace {
        Some((_, project)) => project.to_str().ok_or("Choose a project with a UTF-8 path")?.to_owned(),
        None => project_path.clone(),
    };
    let claude_home = (provider == ProviderId::Claude).then(|| app.path().app_data_dir().ok()).flatten()
        .map(|dir| dir.join("claude"))
        .filter(|dir| isolated_claude_home(dir, session_id.as_deref())
            && app.path().home_dir().is_ok_and(|home| prepare_claude_home(dir, &home).is_ok()));
    let codex_home = (provider == ProviderId::Codex).then(crate::providers::isolated_codex_home).flatten()
        .filter(|dir| session_id.as_deref().is_none_or(|id| codex_owns_session(dir, id)));
    // A message sent mid-turn may bring images even if the first one had none.
    let attachments = (provider == ProviderId::Claude && images.is_empty())
        .then(|| crate::attachments::dir(&app).ok()).flatten()
        .filter(|dir| std::fs::create_dir_all(dir).is_ok());
    let skill_app = app.clone();
    let (mut cmd, acp_turn, first_message, learns) = tauri::async_runtime::spawn_blocking(move || {
        let config = read_config(&path);
        let trusted = config.is_trusted(trusted_fingerprint.as_deref());
        let query = format!("{provider:?}\n{access:?}\n{}\n{prompt}", skill.as_deref().unwrap_or_default()).to_lowercase();
        // Historical mentions must not activate optional tools or rules.
        let prompt = match history.filter(|h| !h.is_empty()) {
            Some(history) => format!("{history}\n\nCurrent request:\n{prompt}"),
            None => prompt,
        };
        let prompt = if access == AgentAccess::Plan {
            format!("Analyze the request and propose a plan without modifying files. End by offering a goldfish review of the plan (the goldfish skill) before anything is built.\n\n{prompt}")
        } else { prompt };
        let prompt = match skill.as_deref().and_then(|name| name.strip_prefix("personal:")) {
            Some(name) => crate::personal_skills::apply(&skill_app, prompt, name, &query)?,
            None => apply_skill(prompt, &config, trusted, skill.as_deref(), &query)?,
        };
        // A resumed session already carries the rules in its first message; resending them
        // on every turn piles another copy into the history.
        let prompt = if session_id.is_some() { prompt } else {
            let prompt = apply_rules(prompt, &config, trusted, personal_rules.as_deref(), &query);
            // The model picks a skill from a short index instead of the CLI's full catalog. Only providers that
            // can read the catalog folder; a skill chosen with /name already came in above.
            let index = (skill.is_none() && matches!(provider, ProviderId::Claude | ProviderId::Codex))
                .then(|| crate::personal_skills::index(&skill_app)).flatten();
            let prompt = match index { Some(index) => format!("{index}\n\n{prompt}"), None => prompt };
            // Facts come from what agents ran here, so only a project you trust gets them.
            match crate::facts::block(&skill_app, &path).filter(|_| trusted) { Some(facts) => format!("{facts}\n\n{prompt}"), None => prompt }
        };
        let (mut cmd, acp_servers) = build_provider_command_with_mcp(provider, bin, &path, &prompt, session_id.as_deref(), model.as_deref(), effort.as_deref(), access, trusted.then_some(&config), &images, personal_mcp, &query)?;
        // A Phobos started from inside Claude Code would otherwise inherit its plugin folders.
        if let Some(dir) = claude_home { cmd.env("CLAUDE_CONFIG_DIR", dir).env_remove("CLAUDE_CODE_PLUGIN_DIRS"); }
        if let Some(dir) = codex_home { cmd.env("CODEX_HOME", dir); }
        if let Some(dir) = attachments { cmd.arg(format!("--add-dir={}", dir.display())); }
        // Reading a skill picked from the index must not stop on a permission prompt, also outside Phobos' own config folder.
        if let Some(dir) = crate::personal_skills::catalog(&skill_app).filter(|_| provider == ProviderId::Claude) {
            cmd.arg(format!("--allowedTools=Read(/{}/**)", dir.display()));
        }
        let first_message = (provider == ProviderId::Claude).then(|| claude_input::with_images(&prompt, &images));
        if let Some((sandbox, project)) = workspace {
            let mut cmd = read_only_workspace_command(cmd, &sandbox, &project);
            if first_message.is_some() { cmd.stdin(Stdio::piped()); }
            return Ok((cmd, None, first_message, trusted));
        }
        let acp_turn = if provider == ProviderId::Command && access == AgentAccess::Edit {
            drop(crate::editor::project_root(&path)?);
            cmd.stdin(Stdio::piped());
            Some(command_acp::Turn { cwd: path, prompt, session_id, model, servers: acp_servers })
        } else { None };
        Ok::<_, String>((cmd, acp_turn, first_message, trusted))
    }).await.map_err(|e| format!("Could not prepare the agent turn: {e}"))??;
    let (child, stdin, stdout, mut stderr) = {
        let mut active = turns.active.lock().unwrap();
        let Some(slot @ ActiveTurn::Starting) = active.get_mut(&turn_id) else { return Err("Turn stopped".into()); };
        let mut child = cmd.spawn().map_err(|e| format!("Could not start {name}: {e}"))?;
        let stdin = child.stdin.take();
        let stdout = child.stdout.take().ok_or("no stdout")?;
        let stderr = child.stderr.take().ok_or("no stderr")?;
        let child = Arc::new(Mutex::new(child));
        *slot = ActiveTurn::Running(child.clone());
        (child, stdin, stdout, stderr)
    };
    drop(starting);
    turns.providers.lock().unwrap().insert(project_path.clone(), provider);

    std::thread::spawn(move || {
        let err_buf = std::thread::spawn(move || {
            let mut s = String::new();
            let _ = stderr.read_to_string(&mut s);
            s
        });
        let started = std::time::Instant::now();
        let mut result = None;
        let mut has_session = false;
        let mut tokens = None;
        let mut context = ContextUsage::default();
        let mut guard = crate::loop_guard::LoopGuard::default();
        let mut learner = crate::facts::Learner::default();
        let mut batched = false;
        let mut stdin = stdin;
        let input = first_message.and_then(|text| {
            let mut input = claude_input::Input::new(stdin.take()?);
            // A CLI that already quit leaves its reason on stderr, reported below.
            let _ = input.send(&turn_id, &text);
            let input = Arc::new(Mutex::new(input));
            app.state::<Turns>().inputs.lock().unwrap().insert(turn_id.clone(), input.clone());
            Some(input)
        });
        if let Some(turn) = acp_turn {
            let completion = turn.run(stdin.expect("ACP uses piped stdin"), BufReader::new(stdout), |event| emit(&app, &turn_id, &event));
            result = Some(AgentEvent::Done { ok: completion.is_ok(), error: completion.err(), cost_usd: None, duration_ms: None });
        } else {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                for ev in stream_events(provider, &line, &mut tokens, &mut context) {
                    if let Some(notice) = guard.observe(&ev) { emit(&app, &turn_id, &notice); }
                    learner.observe(&ev);
                    match ev {
                        AgentEvent::Done { ok, .. } => {
                            // A message still waiting gets its own turn, so this is not the end yet.
                            if input.as_ref().is_some_and(|input| !input.lock().unwrap().finish(!ok)) { batched = true; }
                            else { result = Some(ev); }
                        }
                        AgentEvent::Steered { ref id } => {
                            if let Some(input) = &input { input.lock().unwrap().picked_up(id); }
                            emit(&app, &turn_id, &ev);
                        }
                        AgentEvent::Session { .. } if has_session => {},
                        _ => {
                            has_session |= matches!(ev, AgentEvent::Session { .. });
                            emit(&app, &turn_id, &ev);
                        }
                    }
                }
            }
        }
        if learns { crate::facts::record(&app, &project_path, &learner); }
        // The stop command must still be able to kill a CLI after its stdout closes.
        let status = loop {
            match child.lock().unwrap().try_wait() {
                Ok(Some(status)) => break Ok(status),
                Err(error) => break Err(error),
                Ok(None) => {}
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        };
        let stderr = err_buf.join().unwrap_or_default();
        app.state::<Turns>().active.lock().unwrap().remove(&turn_id);
        app.state::<Turns>().inputs.lock().unwrap().remove(&turn_id);
        let elapsed = Some(started.elapsed().as_millis() as u64);
        let success = status.as_ref().is_ok_and(|s| s.success());
        let result = match result {
            Some(AgentEvent::Done { ok, error, cost_usd, duration_ms }) if !ok || success => {
                // With several turns the CLI only times the last one.
                AgentEvent::Done { ok, error, cost_usd, duration_ms: duration_ms.filter(|_| !batched).or(elapsed) }
            }
            None if provider == ProviderId::Opencode && success && has_session => {
                AgentEvent::Done { ok: true, error: None, cost_usd: None, duration_ms: elapsed }
            }
            _ => {
                let message = stderr.trim().lines().last().map(str::to_string)
                    .unwrap_or_else(|| format!("The agent exited unexpectedly ({})", status.map(|s| s.to_string()).unwrap_or_default()));
                AgentEvent::Done { ok: false, error: Some(message), cost_usd: None, duration_ms: elapsed }
            }
        };
        let context = (context.input > 0 || context.cache > 0 || context.output > 0).then_some(context);
        let _ = app.emit("agent-event", Envelope { turn_id: &turn_id, event: &result, tokens, context });
        if graph_after_turn {
            let _ = crate::graph::schedule(&app, &project_path);
        }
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

impl ProjectConfig {
    fn is_trusted(&self, approved: Option<&str>) -> bool {
        !self.fingerprint.is_empty() && approved == Some(&self.fingerprint)
    }

    fn content(&self, path: &str) -> Option<&str> {
        self.files.iter().find(|file| file.file == path).map(|file| file.content.as_str())
    }

    fn mcp_servers(&self) -> Result<Vec<mcp::Server>, String> {
        self.content(mcp::PATH).map_or_else(|| Ok(vec![]), mcp::parse)
    }

    fn claude_settings(&self, query: &str) -> Result<Value, String> {
        let mut settings = self.content(hooks::PATH).map_or_else(|| Ok(serde_json::json!({})), hooks::parse)?;
        if let Some(text) = self.content(plugins::PATH) {
            let ids = plugins::parse_for(text, Some(query))?;
            if !ids.is_empty() {
                settings["enabledPlugins"] = plugins::enabled_settings(ids, &crate::editor::claude_plugin_ids()?)?;
            }
        }
        Ok(settings)
    }
}

const CONFIG_FILES: &[&str] = &[".claude/settings.json", ".claude/settings.local.json", ".mcp.json", crate::editor::RULES_PATH, mcp::PATH, hooks::PATH, plugins::PATH];
const CONFIG_MAX: usize = 256 * 1024;

fn apply_rules(prompt: String, config: &ProjectConfig, trusted: bool, personal: Option<&str>, query: &str) -> String {
    let personal = crate::context::select(personal.unwrap_or_default(), query);
    let path = crate::editor::RULES_PATH;
    let Some(shared) = config.content(path).filter(|_| trusted) else {
        return apply_personal_rules(prompt, Some(&personal));
    };
    let shared = crate::context::select(shared, query);
    if shared.trim().is_empty() {
        return apply_personal_rules(prompt, Some(&personal));
    }
    // Preserve project attribution when both copies are identical. Only strip a complete
    // personal preamble before a new heading, never individual lines or similar rules.
    let same = shared.trim() == personal.trim();
    let project = shared.strip_prefix(personal.trim_end())
        .filter(|rest| !personal.trim().is_empty() && (rest.starts_with('\n') || rest.starts_with("\r\n")) && rest.trim_start().starts_with("# "))
        .map(str::trim_start).unwrap_or(&shared);
    let prompt = format!("Current shared project rules from {path}:\n{project}\n\nUser request:\n{prompt}");
    apply_personal_rules(prompt, (!same).then_some(&personal))
}

fn apply_personal_rules(prompt: String, rules: Option<&str>) -> String {
    match rules.filter(|rules| !rules.trim().is_empty()) {
        Some(rules) => format!("Personal instructions from Phobos:\n{rules}\n\n{prompt}"),
        None => prompt,
    }
}

fn apply_skill(prompt: String, config: &ProjectConfig, trusted: bool, skill: Option<&str>, query: &str) -> Result<String, String> {
    let Some(name) = skill else { return Ok(prompt); };
    if !trusted {
        return Err("Review and trust the current project configuration before using a skill".into());
    }
    let path = crate::editor::skill_path(name)?;
    let skill = config.files.iter().find(|file| file.file == path && !file.content.trim().is_empty())
        .ok_or("The selected skill is missing or empty")?;
    Ok(format!("Use the selected project skill {name} from {}:\n{}\n\nUser request:\n{prompt}", skill.file, crate::context::select(&skill.content, query)))
}

/// OpenCode carga plugins y servidores MCP del proyecto aunque OPENCODE_DISABLE_PROJECT_CONFIG=1
/// (verificado en 1.19 y 2.3), y los busca también en los directorios padre hasta la raíz del repositorio git.
/// Phobos no puede aislarlos ni revisarlos, así que no ejecuta OpenCode donde existan.
fn opencode_project_code(root: &std::path::Path) -> Option<String> {
    let root = root.canonicalize().ok()?;
    let mut dirs = vec![];
    // Sin repositorio git, OpenCode no sube más allá del propio proyecto.
    let top = root.ancestors().find(|dir| dir.join(".git").exists()).unwrap_or(&root);
    for dir in root.ancestors() {
        dirs.push(dir);
        if dir == top { break; }
    }
    dirs.into_iter().find_map(|dir| {
        [".opencode", "opencode.json", "opencode.jsonc"].into_iter().find(|name| dir.join(name).symlink_metadata().is_ok())
            .map(|name| format!("OpenCode would run code from {} in this project, and Phobos cannot isolate it. Move {name} away or use another provider.", dir.join(name).display()))
    })
}

fn read_config(path: &str) -> ProjectConfig {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    let mut files = vec![];
    let root = match crate::editor::project_root(path) {
        Ok(root) => root,
        Err(e) => return blocked(files, e),
    };
    let skills = match crate::editor::project_skill_paths(&root) {
        Ok(skills) => skills,
        Err(problem) => return blocked(files, problem),
    };
    for f in CONFIG_FILES.iter().copied().chain(skills.iter().map(String::as_str)) {
        let (file, meta) = match crate::editor::open_regular(&root, std::path::Path::new(f)) {
            Ok(pair) => pair,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return blocked(files, format!("{f} cannot be read: {e}")),
        };
        let limit = if f == crate::editor::RULES_PATH { crate::editor::RULES_LIMIT }
            else if f == mcp::PATH { mcp::LIMIT }
            else if f == hooks::PATH { hooks::LIMIT }
            else if f == plugins::PATH { plugins::LIMIT }
            else if f.starts_with(crate::editor::SKILLS_DIR) { crate::editor::SKILL_LIMIT }
            else { CONFIG_MAX };
        let mut bytes = vec![];
        if meta.len() > limit as u64 {
            return blocked(files, format!("{f} is larger than {} KiB and cannot be reviewed", limit / 1024));
        }
        if let Err(e) = file.take(limit as u64 + 1).read_to_end(&mut bytes) {
            return blocked(files, format!("{f} cannot be read: {e}"));
        }
        if bytes.len() > limit {
            return blocked(files, format!("{f} is larger than {} KiB and cannot be reviewed", limit / 1024));
        }
        let content = match String::from_utf8(bytes) {
            Ok(content) if !content.contains('\0') => content,
            _ => return blocked(files, format!("{f} is not valid UTF-8 text")),
        };
        h.update(f.as_bytes());
        h.update((content.len() as u64).to_le_bytes());
        h.update(content.as_bytes());
        let problem = match f {
            mcp::PATH => mcp::parse(&content).err(),
            hooks::PATH => hooks::parse(&content).err(),
            plugins::PATH => plugins::parse(&content).err(),
            _ => None,
        };
        files.push(ConfigFile { file: f.to_string(), content });
        if let Some(problem) = problem {
            return blocked(files, format!("{f} cannot be used: {problem}"));
        }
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
    let child = match turns.active.lock().unwrap().get_mut(&turn_id) {
        Some(slot @ ActiveTurn::Starting) => { *slot = ActiveTurn::Stopped; None }
        Some(ActiveTurn::Running(child)) => Some(child.clone()),
        _ => None,
    };
    if let Some(c) = child {
        let _ = c.lock().unwrap().kill();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn isolated_codex_only_resumes_its_own_sessions() {
        let dir = std::env::temp_dir().join(format!("phobos-codex-home-{}", std::process::id()));
        let day = dir.join("sessions/2026/12/12");
        std::fs::create_dir_all(&day).unwrap();
        std::fs::write(day.join("rollout-2026-12-12T10-00-00-abc-1.jsonl"), "").unwrap();
        assert!(codex_owns_session(&dir, "abc-1"));
        assert!(!codex_owns_session(&dir, "old-session"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn providers_launch_without_user_skills_or_config() {
        let build = |provider| build_provider_command(provider, "cli".into(), "/project", "Review", None, None, None, AgentAccess::Edit, None, &[]).unwrap();
        assert!(build(ProviderId::Codex).get_args().any(|arg| arg == "skills.include_instructions=false"));
        assert!(build(ProviderId::Command).get_args().any(|arg| arg == "--no-skills"));
        assert!(build(ProviderId::Opencode).get_envs().any(|(key, value)| key == "OPENCODE_DISABLE_CLAUDE_CODE" && value.is_some_and(|value| value == "1")));
    }

    #[test]
    fn claude_home_needs_login_and_owns_resumed_sessions() {
        let dir = std::env::temp_dir().join(format!("phobos-claude-home-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("projects/p")).unwrap();
        assert!(!isolated_claude_home(&dir, None));
        std::fs::write(dir.join(".credentials.json"), "{}").unwrap();
        std::fs::write(dir.join("projects/p/abc-1.jsonl"), "").unwrap();
        assert!(isolated_claude_home(&dir, None));
        assert!(isolated_claude_home(&dir, Some("abc-1")));
        assert!(!isolated_claude_home(&dir, Some("old-session")));
        assert!(!isolated_claude_home(&dir, Some("../p/abc-1")));
        std::fs::write(dir.join("settings.json"), r#"{"theme":"auto"}"#).unwrap();
        prepare_claude_home(&dir, std::path::Path::new("/home/u")).unwrap();
        let settings: Value = serde_json::from_slice(&std::fs::read(dir.join("settings.json")).unwrap()).unwrap();
        assert_eq!(settings["theme"], "auto");
        assert_eq!(settings["claudeMdExcludes"][0], "/home/u/.claude/**");
        let read = settings["permissions"]["allow"][0].as_str().unwrap();
        assert!(read.starts_with("Read(//") && read.ends_with("/skills/**)"), "{read}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn provider_streams_map_to_the_same_events() {
        assert_eq!(normalize_provider(ProviderId::Codex, r#"{"type":"item.completed","item":{"type":"reasoning","text":"Inspect the code"}}"#), vec![AgentEvent::Thought { text: "Inspect the code".into() }]);
        let codex = |line| normalize_provider(ProviderId::Codex, line);
        let command = |line| normalize_provider(ProviderId::Command, line);
        let opencode = |line| normalize_provider(ProviderId::Opencode, line);
        assert_eq!(codex(r#"{"type":"thread.started","thread_id":"codex-id"}"#),
            vec![AgentEvent::Session { session_id: "codex-id".into() }]);
        assert_eq!(codex(r#"{"type":"item.completed","item":{"type":"agent_message","text":"hola"}}"#),
            vec![AgentEvent::Text { text: "hola\n\n".into() }]);
        assert!(matches!(codex(r#"{"type":"turn.completed"}"#).as_slice(), [AgentEvent::Done { ok: true, .. }]));
        assert_eq!(command(r#"{"type":"event","event":{"type":"tool_running","toolName":"read_file","description":"Read the plan"}}"#),
            vec![AgentEvent::Tool { name: "read_file".into(), summary: "Read the plan".into(), id: None, command: None, search: None }]);
        assert!(matches!(command(r#"{"type":"result","subtype":"success","sessionId":"command-id","finalText":"hola"}"#).as_slice(),
            [AgentEvent::Session { .. }, AgentEvent::Text { .. }, AgentEvent::Done { ok: true, .. }]));
        assert_eq!(opencode(r#"{"type":"text","sessionID":"ses_x","part":{"text":"hola"}}"#),
            vec![AgentEvent::Text { text: "hola".into() }]);
        assert!(opencode(r#"{"type":"step_finish","part":{"reason":"tool-calls"}}"#).is_empty());
        assert!(matches!(opencode(r#"{"type":"error","error":{"message":"Expired key"}}"#).as_slice(),
            [AgentEvent::Done { ok: false, error: Some(message), .. }] if message == "Expired key"));
    }

    #[test]
    fn provider_commands_resume_with_expected_modes() {
        let build = |provider, access| build_provider_command(provider, "cli".into(), ".", "--help", Some("sess_1"), None, None, access, None, &[]).unwrap();
        let args = |command: &Command| command.get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        let codex = args(&build(ProviderId::Codex, AgentAccess::Edit));
        assert!(codex.windows(2).any(|w| w == ["--sandbox", "workspace-write"]));
        assert!(codex.ends_with(&["resume".into(), "sess_1".into(), "--".into(), "--help".into()]));
        assert!(args(&build(ProviderId::Codex, AgentAccess::Standard)).windows(2).any(|w| w == ["--sandbox", "read-only"]));
        let command = args(&build(ProviderId::Command, AgentAccess::Edit));
        assert_eq!(command.last().unwrap(), "acp");
        assert!(!command.iter().any(|arg| arg == "--trust"));
        assert!(!command.iter().any(|arg| arg == "--yolo"));
        assert_eq!(args(&build(ProviderId::Command, AgentAccess::Standard)).last().unwrap(), "--print=--help");
        let opencode = build(ProviderId::Opencode, AgentAccess::Edit);
        assert!(args(&opencode).contains(&"--standalone".into()));
        assert!(args(&opencode).windows(2).any(|w| w == ["--agent", "build"]));
        assert!(args(&build(ProviderId::Opencode, AgentAccess::Standard)).windows(2).any(|w| w == ["--agent", "plan"]));
        assert_eq!(opencode.get_envs().find(|(key, _)| *key == "OPENCODE_DISABLE_PROJECT_CONFIG").and_then(|(_, value)| value), Some("1".as_ref()));
        assert!(!ProviderId::Opencode.chat_supported(Some("2.0.25")));
        assert!(ProviderId::Opencode.chat_supported(Some("2.5.1")));
    }

    #[test]
    fn auto_mode_requires_current_trust_and_a_supported_provider() {
        let config = ProjectConfig { files: vec![], fingerprint: "current".into(), problem: None };
        let build = |provider, access, fingerprint| build_provider_command(provider, "cli".into(), ".", "Review",
            None, None, None, access, config.is_trusted(fingerprint).then_some(&config), &[]);
        let trusted = Some("current");
        let reviewed = build(ProviderId::Codex, AgentAccess::Auto, trusted).unwrap();
        assert!(reviewed.get_args().any(|arg| arg == "--approve-for-me"));
        assert!(!reviewed.get_args().any(|arg| arg == "--sandbox" || arg == "approval_policy=\"never\""));
        for (access, fingerprint) in [
            (AgentAccess::Edit, None), (AgentAccess::Edit, trusted),
            (AgentAccess::Standard, trusted), (AgentAccess::Plan, trusted),
        ] {
            let restricted = build(ProviderId::Codex, access, fingerprint).unwrap();
            assert!(!restricted.get_args().any(|arg| arg == "--approve-for-me"));
            assert!(restricted.get_args().any(|arg| arg == "approval_policy=\"never\""));
        }
        for provider in [ProviderId::Claude, ProviderId::Codex] {
            assert!(build(provider, AgentAccess::Auto, None).is_err());
            assert!(build(provider, AgentAccess::Auto, Some("old")).is_err());
        }
        for provider in [ProviderId::Opencode, ProviderId::Command] {
            assert!(build(provider, AgentAccess::Auto, trusted).is_err());
        }
        for (provider, access, fingerprint, mode) in [
            (ProviderId::Claude, AgentAccess::Edit, None, "manual"),
            (ProviderId::Claude, AgentAccess::Standard, trusted, "manual"),
            (ProviderId::Claude, AgentAccess::Edit, trusted, "acceptEdits"),
            (ProviderId::Claude, AgentAccess::Auto, trusted, "auto"),
        ] {
            assert!(build(provider, access, fingerprint).unwrap().get_args().any(|arg| arg == mode));
        }
    }

    #[test]
    fn board_providers_plan_with_the_project_mounted_read_only() {
        use std::path::Path;
        let args = |command: &Command| command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect::<Vec<_>>();
        for provider in [ProviderId::Claude, ProviderId::Opencode, ProviderId::Command] {
            let native = build_provider_command(provider, "/fixture/cli".into(), "/project", "Review", None, None, None, AgentAccess::Plan, None, &[]).unwrap();
            let mode = if provider == ProviderId::Opencode { "--agent" } else { "--permission-mode" };
            assert!(args(&native).windows(2).any(|window| window == [mode, "plan"]));
            let wrapped = read_only_workspace_command(native, Path::new("/fixture/bwrap"), Path::new("/project"));
            let wrapped_args = args(&wrapped);
            assert!(wrapped_args.windows(3).any(|window| window == ["--ro-bind", "/project", "/project"]));
            assert!(wrapped_args.windows(2).any(|window| window == ["--dev", "/dev"]));
            assert!(wrapped_args.windows(2).any(|window| window == ["--", "/fixture/cli"]));
            if provider == ProviderId::Opencode {
                assert!(wrapped.get_envs().any(|(key, value)| key == "OPENCODE_DISABLE_PROJECT_CONFIG"
                    && value.is_some_and(|value| value == "1")));
            }
        }
        let codex = build_provider_command(ProviderId::Codex, "/fixture/codex".into(), "/project", "Review", None, None, None, AgentAccess::Plan, None, &[]).unwrap();
        assert!(args(&codex).windows(2).any(|window| window == ["--sandbox", "read-only"]));
    }

    #[test]
    fn shared_mcp_uses_the_reviewed_snapshot_at_launch() {
        let dir = std::env::temp_dir().join(format!("phobos-mcp-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".phobos")).unwrap();
        let project = dir.to_str().unwrap();
        let file = dir.join(mcp::PATH);
        let before = r#"[{"name":"docs","url":"https://docs.example.test/mcp"}]"#;
        std::fs::write(&file, before).unwrap();
        let reviewed = read_config(project);
        assert!(reviewed.problem.is_none());
        assert_eq!(reviewed.files[0].content, before);
        let build = |provider, config: &ProjectConfig, approved: Option<&str>| {
            build_provider_command(provider, "cli".into(), project, "prompt", Some("session"), None, None, AgentAccess::Standard, config.is_trusted(approved).then_some(config), &[]).unwrap()
        };
        let approved = Some(reviewed.fingerprint.as_str());
        let codex = build(ProviderId::Codex, &reviewed, approved);
        let args: Vec<_> = codex.get_args().map(|arg| arg.to_str().unwrap()).collect();
        let injection = args.iter().position(|arg| arg.starts_with("mcp_servers.phobos_docs_")).unwrap();
        assert!(args[injection].ends_with(r#"={url="https://docs.example.test/mcp"}"#));
        assert!(injection < args.iter().position(|arg| *arg == "--").unwrap());
        let claude = build(ProviderId::Claude, &reviewed, approved);
        assert!(claude.get_args().any(|arg| arg.to_string_lossy().starts_with("--mcp-config={\"mcpServers\":{")));
        for provider in [ProviderId::Opencode, ProviderId::Command] {
            let command = build(provider, &reviewed, approved);
            assert!(!command.get_args().any(|arg| arg.to_string_lossy().contains("docs.example.test")));
            let inline = command.get_envs().any(|(k, v)| k == "OPENCODE_CONFIG_CONTENT" && v.is_some_and(|s| s.to_string_lossy().contains("docs.example.test")));
            assert_eq!(inline, provider == ProviderId::Opencode);
        }
        let untrusted = build(ProviderId::Codex, &reviewed, None);
        assert!(!untrusted.get_args().any(|arg| arg.to_string_lossy().contains("docs.example.test")));

        std::fs::write(&file, before.replace("docs.example.test", "other.example.test")).unwrap();
        let changed = read_config(project);
        assert!(!changed.is_trusted(approved));
        let stale_open = build(ProviderId::Opencode, &changed, approved);
        assert!(!stale_open.get_envs().any(|(k,_)| k == "OPENCODE_CONFIG_CONTENT"));
        let stale = build(ProviderId::Codex, &changed, approved);
        assert!(!stale.get_args().any(|arg| arg.to_string_lossy().starts_with("mcp_servers.")));
        std::fs::write(&file, r#"{"command":"echo"}"#).unwrap();
        let blocked = read_config(project);
        assert!(blocked.fingerprint.is_empty());
        assert!(blocked.problem.unwrap().starts_with(mcp::PATH));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn personal_mcp_is_configured_without_project_trust() {
        for provider in [ProviderId::Claude, ProviderId::Codex] {
            let servers = mcp::parse(r#"[{"name":"docs","url":"https://docs.example.test/mcp"}]"#).unwrap();
            let cmd = build_provider_command_with_mcp(provider, "cli".into(), "/project", "prompt", None, None, None, AgentAccess::Standard, None, &[], servers, "prompt").unwrap().0;
            assert!(cmd.get_args().any(|arg| arg.to_string_lossy().contains("https://docs.example.test/mcp")));
        }
    }

    #[test]
    fn optional_tools_match_the_request_before_rules_are_added() {
        let build = |provider, access, request: &str| {
            let servers = mcp::parse(r#"[{"name":"design","url":"https://design.test/mcp","when":["diseño","21st"]}]"#).unwrap();
            let query = format!("{provider:?}\n{access:?}\n{request}").to_lowercase();
            let (cmd, acp) = build_provider_command_with_mcp(provider, "cli".into(), "/project", "Rules mention 21st", None, None, None, access, None, &[], servers, &query).unwrap();
            format!("{cmd:?} {acp:?}").contains("design.test")
        };
        for provider in [ProviderId::Claude, ProviderId::Codex, ProviderId::Opencode, ProviderId::Command] {
            assert!(!build(provider, AgentAccess::Edit, "Fix a Rust test"));
            assert!(build(provider, AgentAccess::Edit, "Diseño móvil"));
            assert_eq!(build(provider, AgentAccess::Plan, "21st"), provider != ProviderId::Command);
        }
    }

    #[test]
    fn shared_hooks_launch_only_for_claude_with_current_approval() {
        let dir = std::env::temp_dir().join(format!("phobos-hooks-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".phobos")).unwrap();
        let project = dir.to_str().unwrap();
        let file = dir.join(hooks::PATH);
        let original = r#"{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"/usr/bin/true"}]}]}}"#;
        std::fs::write(&file, original).unwrap();
        let reviewed = read_config(project);
        let approved = Some(reviewed.fingerprint.as_str());
        assert_eq!(reviewed.content(hooks::PATH), Some(original));
        let settings = |provider, config: &ProjectConfig, approval| {
            let command = build_provider_command(
                provider, "cli".into(), project, "fixture", None, None, None, AgentAccess::Standard,
                config.is_trusted(approval).then_some(config), &[],
            ).unwrap();
            command.get_args().find_map(|arg| {
                arg.to_str()?.strip_prefix("--settings=").map(str::to_owned)
            })
        };
        assert!(settings(ProviderId::Claude, &reviewed, None).is_none());
        assert_eq!(
            hooks::parse(&settings(ProviderId::Claude, &reviewed, approved).unwrap()).unwrap(),
            hooks::parse(original).unwrap()
        );
        for provider in [ProviderId::Codex, ProviderId::Opencode, ProviderId::Command] {
            assert!(settings(provider, &reviewed, approved).is_none());
        }
        std::fs::write(&file, original.replace("/usr/bin/true", "/usr/bin/false")).unwrap();
        assert!(settings(ProviderId::Claude, &read_config(project), approved).is_none());
        std::fs::write(&file, r#"{"env":{"INVALID":"setting"},"hooks":{}}"#).unwrap();
        let blocked = read_config(project);
        assert!(blocked.fingerprint.is_empty());
        assert!(blocked.problem.unwrap().starts_with(hooks::PATH));
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Contra Claude Code real (gasta unos centavos): `cargo test -- --ignored real_claude`.
    #[test]
    #[ignore]
    fn real_claude_turn_streams_text_and_finishes() {
        let bin = crate::providers::find_in_path("claude").expect("claude");
        let cmd = build_command(bin.clone(), ".", None, "default", false);
        // Claude ignora un uuid que la sesión ya tiene: cada mensaje lleva el suyo.
        let ask = |mut cmd: Command, id: &str, prompt: &str| {
            let mut child = cmd.args(["--model", "haiku"]).spawn().expect("spawn");
            let mut input = claude_input::Input::new(child.stdin.take().unwrap());
            input.send(id, prompt).unwrap();
            assert!(input.finish(true));
            let out = child.wait_with_output().unwrap();
            String::from_utf8_lossy(&out.stdout).lines().flat_map(normalize).collect::<Vec<_>>()
        };
        let events = ask(cmd, "00000000-0000-4000-8000-000000000001", "Responde solo con la palabra: hola");
        assert!(events.iter().any(|e| matches!(e, AgentEvent::Session { .. })), "{events:?}");
        assert!(events.iter().any(|e| matches!(e, AgentEvent::Text { .. })), "{events:?}");
        assert!(matches!(events.iter().rfind(|e| matches!(e, AgentEvent::Done { .. })), Some(AgentEvent::Done { ok: true, .. })), "{events:?}");
        // reanudar con la sesión devuelta
        let sid = events.iter().find_map(|e| match e { AgentEvent::Session { session_id } => Some(session_id.clone()), _ => None }).unwrap();
        let ev2 = ask(build_command(bin, ".", Some(&sid), "default", false), "00000000-0000-4000-8000-000000000002", "¿Qué palabra dijiste? Una sola palabra");
        assert!(matches!(ev2.last(), Some(AgentEvent::Done { ok: true, .. })), "{ev2:?}");
    }

    #[test]
    fn opencode_is_refused_where_the_project_ships_its_own_config() {
        let dir = std::env::temp_dir().join(format!("phobos-oc-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(opencode_project_code(&dir).is_none());
        std::fs::create_dir_all(dir.join(".opencode/plugin")).unwrap();
        assert!(opencode_project_code(&dir).unwrap().contains(".opencode"));
        // También en un directorio padre dentro del mismo repositorio git.
        let repo = dir.join("repo");
        std::fs::create_dir_all(repo.join(".git")).unwrap();
        std::fs::create_dir_all(repo.join("app")).unwrap();
        assert!(opencode_project_code(&repo.join("app")).is_none());
        std::fs::write(repo.join("opencode.json"), "{}").unwrap();
        assert!(opencode_project_code(&repo.join("app")).unwrap().contains("opencode.json"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn images_reach_each_provider_in_its_own_way() {
        let img = [std::path::PathBuf::from("/cache/attachments/a.png")];
        let args = |p| build_provider_command(p, "cli".into(), ".", "look", None, None, None, AgentAccess::Standard, None, &img).unwrap()
            .get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        let codex = args(ProviderId::Codex);
        let at = codex.iter().position(|a| a == "--image").unwrap();
        assert_eq!(codex[at + 1], "/cache/attachments/a.png");
        assert!(at < codex.iter().position(|a| a == "--").unwrap());
        let claude = args(ProviderId::Claude);
        assert!(claude.contains(&"--add-dir=/cache/attachments".to_string()));
        let message = claude_input::with_images("look", &img);
        assert!(message.starts_with("look") && message.contains("/cache/attachments/a.png"));
        let opencode = args(ProviderId::Opencode);
        assert_eq!(opencode[opencode.iter().position(|a| a == "--file").unwrap() + 1], "/cache/attachments/a.png");
    }

    #[test]
    fn effort_reaches_claude_and_codex_only_when_known() {
        let args = |p, e| build_provider_command(p, "cli".into(), ".", "hi", None, None, e, AgentAccess::Standard, None, &[]).unwrap()
            .get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        assert!(args(ProviderId::Claude, Some("high")).contains(&"--effort=high".into()));
        assert!(args(ProviderId::Codex, Some("xhigh")).contains(&"model_reasoning_effort=\"xhigh\"".into()));
        assert!(!args(ProviderId::Claude, Some("--dangerously-skip-permissions")).iter().any(|a| a.starts_with("--effort")));
        assert!(!args(ProviderId::Codex, Some("max")).iter().any(|a| a.contains("reasoning")));
    }

    /// Contra los CLIs reales: `PHOBOS_PROVIDER=codex cargo test -- --ignored real_provider` (codex, command u opencode).
    #[test]
    #[ignore]
    fn real_provider_turn_streams_text_and_finishes() {
        let id = std::env::var("PHOBOS_PROVIDER").unwrap_or_else(|_| "codex".into());
        let provider: ProviderId = serde_json::from_value(serde_json::json!(id)).expect("provider id");
        let bin = provider.binary().expect("binary in PATH");
        let run = |session: Option<&str>, prompt: &str| {
            let out = build_provider_command(provider, bin.clone(), ".", prompt, session, None, None, AgentAccess::Standard, None, &[]).unwrap().output().expect("spawn");
            let events: Vec<_> = String::from_utf8_lossy(&out.stdout).lines().flat_map(|l| normalize_provider(provider, l)).collect();
            assert!(events.iter().any(|e| matches!(e, AgentEvent::Text { .. })), "{events:?}\n{}", String::from_utf8_lossy(&out.stderr));
            events
        };
        let events = run(None, "Reply with only the word: hola");
        let sid = events.iter().find_map(|e| if let AgentEvent::Session { session_id } = e { Some(session_id.clone()) } else { None }).expect("session");
        let again = run(Some(&sid), "Which word did you just say? One word only");
        assert!(!again.iter().any(|e| matches!(e, AgentEvent::Done { ok: false, .. })), "{again:?}");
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
    fn selected_skills_require_the_current_reviewed_content() {
        let root = std::env::temp_dir().join(format!("phobos-skills-review-{}", std::process::id()));
        let skill = root.join(crate::editor::skill_path("review-plan").unwrap());
        std::fs::create_dir_all(skill.parent().unwrap()).unwrap();
        std::fs::write(&skill, "Check the acceptance criteria.\n").unwrap();
        let project = root.to_str().unwrap();
        let reviewed = read_config(project);
        assert!(!reviewed.fingerprint.is_empty());
        assert!(apply_skill("Review this".into(), &reviewed, true, Some("review-plan"), "review this")
            .unwrap().contains("Check the acceptance criteria.\n"));
        assert_eq!(apply_skill("Review this".into(), &reviewed, true, None, "review this").unwrap(), "Review this");
        assert!(apply_skill("Review this".into(), &reviewed, true, Some("../review-plan"), "review this").is_err());
        std::fs::write(&skill, "Changed skill\n").unwrap();
        let changed = read_config(project);
        assert_ne!(reviewed.fingerprint, changed.fingerprint);
        assert!(apply_skill("Review this".into(), &changed, false, Some("review-plan"), "review this").is_err());
        std::fs::remove_file(&skill).unwrap();
        std::os::unix::fs::symlink("/dev/null", &skill).unwrap();
        assert!(read_config(project).fingerprint.is_empty());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_provider_usage_counts_and_cache_is_included_once() {
        let mut tokens = None;
        let mut context = ContextUsage::default();
        stream_events(ProviderId::Codex, r#"{"type":"item.completed","usage":{"input_tokens":9,"output_tokens":9}}"#, &mut tokens, &mut context);
        assert_eq!(tokens, None);
        stream_events(ProviderId::Codex, r#"{"type":"turn.completed","usage":{"input_tokens":7,"cached_input_tokens":4,"output_tokens":2}}"#, &mut tokens, &mut context);
        assert_eq!(tokens, Some(9));
        tokens = None;
        stream_events(ProviderId::Claude, r#"{"type":"assistant","message":{"model":"main","usage":{"input_tokens":6,"cache_read_input_tokens":4,"output_tokens":3}}}"#, &mut tokens, &mut context);
        stream_events(ProviderId::Claude, r#"{"type":"assistant","parent_tool_use_id":"tool","message":{"usage":{"input_tokens":99}}}"#, &mut tokens, &mut context);
        stream_events(ProviderId::Claude, r#"{"type":"result","modelUsage":{"main":{"contextWindow":100}}}"#, &mut tokens, &mut context);
        assert_eq!((context.input, context.cache, context.output, context.limit), (6, 4, 3, Some(100)));
        let result = r#"{"type":"result","usage":{"input_tokens":2,"cache_creation_input_tokens":1,"cache_read_input_tokens":4,"output_tokens":3}}"#;
        stream_events(ProviderId::Claude, result, &mut tokens, &mut context);
        assert_eq!(tokens, Some(10));
        stream_events(ProviderId::Claude, result, &mut tokens, &mut context);
        assert_eq!(tokens, Some(20), "a late message adds its own turn");
        tokens = None;
        for _ in 0..2 {
            stream_events(ProviderId::Opencode, r#"{"type":"step_finish","part":{"tokens":{"total":4}}}"#, &mut tokens, &mut context);
        }
        assert_eq!(tokens, Some(8));
    }

    #[test]
    fn shared_rules_apply_only_to_the_reviewed_snapshot() {
        let dir = std::env::temp_dir().join(format!("phobos-rules-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".phobos")).unwrap();
        let file = dir.join(crate::editor::RULES_PATH);
        let path = dir.to_str().unwrap();
        let empty = read_config(path);
        std::fs::write(&file, "Respond in Spanish.\n").unwrap();
        let reviewed = read_config(path);
        assert_ne!(empty.fingerprint, reviewed.fingerprint);
        assert_eq!(apply_rules("Draft a plan".into(), &reviewed, false, None, ""), "Draft a plan");
        assert_eq!(apply_rules("Draft a plan".into(), &reviewed, true, None, ""),
            "Current shared project rules from .phobos/rules.md:\nRespond in Spanish.\n\n\nUser request:\nDraft a plan");
        let conditional = "Always\n<!-- phobos:when provider:codex -->\nOnly Codex\n<!-- /phobos:when -->";
        let filtered = apply_rules("Plan".into(), &reviewed, false, Some(conditional), "claude\nplan\n");
        assert!(filtered.contains("Always") && !filtered.contains("Only Codex"));
        let mut extended = read_config(path);
        extended.files[0].content.push_str("\n# Extra\nKeep me");
        let personal = Some("Respond in Spanish.");
        let approved = apply_rules("Plan".into(), &extended, true, personal, "");
        let different = apply_rules("Plan".into(), &extended, true, Some("Respond in Mexican Spanish."), "");
        assert!(different.contains("Respond in Spanish.") && different.contains("Respond in Mexican Spanish."));
        assert_eq!(approved.matches("Respond in Spanish.").count(), 1);
        assert!(approved.contains("# Extra"));
        let untrusted = apply_rules("Plan".into(), &extended, false, personal, "");
        assert!(untrusted.contains("Respond in Spanish.") && !untrusted.contains("Extra"));
        let same = apply_rules("Plan".into(), &reviewed, true, personal, "");
        assert_eq!(same.matches("Respond in Spanish.").count(), 1);
        std::fs::write(&file, "Respond in French.\n").unwrap();
        assert_ne!(reviewed.fingerprint, read_config(path).fingerprint);
        assert_eq!(reviewed.files[0].content, "Respond in Spanish.\n");

        std::fs::rename(dir.join(".phobos"), dir.join("outside")).unwrap();
        std::os::unix::fs::symlink("outside", dir.join(".phobos")).unwrap();
        assert!(read_config(path).fingerprint.is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn personal_rules_apply_independently_of_project_trust() {
        assert_eq!(apply_personal_rules("request".into(), Some("Use Spanish")), "Personal instructions from Phobos:\nUse Spanish\n\nrequest");
        assert_eq!(apply_personal_rules("request".into(), Some(" \n")), "request");
        assert_eq!(apply_personal_rules("request".into(), None), "request");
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
        let args = |t| build_command("claude".into(), ".", None, "default", t).get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        let untrusted = args(false);
        assert!(untrusted.windows(2).any(|w| w == ["--setting-sources", "user"]));
        assert!(untrusted.contains(&"--strict-mcp-config".to_string()));
        assert!(untrusted.contains(&"Write(.mcp.json)".to_string()));
        assert!(!args(true).iter().any(|a| a == "--setting-sources" || a == "--strict-mcp-config" || a == "--disallowedTools"));
    }

    #[test]
    fn claude_drops_tools_phobos_never_uses() {
        let args = |provider| build_provider_command(provider, "cli".into(), ".", "x", None, None, None, AgentAccess::Standard, None, &[])
            .unwrap().get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        let claude = args(ProviderId::Claude);
        let denied = claude.windows(2).find(|w| w[0] == "--disallowedTools" && w[1].contains("CronCreate")).map(|w| w[1].clone()).unwrap();
        let denied: Vec<_> = denied.split(',').collect();
        assert!(denied.contains(&"Skill") && !denied.contains(&"Task") && !denied.iter().any(|t| t.starts_with("mcp__")));
        let codex = args(ProviderId::Codex);
        assert!(!codex.iter().any(|a| a.contains("CronCreate")));
        assert!(codex.windows(2).any(|w| w == ["--disable", "apps"]) && !codex.iter().any(|a| a == "view_image"));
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
    fn claude_commands_show_their_description_output_and_picked_up_messages() {
        let call = r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"git status","description":"Show status"}}]}}"#;
        assert_eq!(normalize(call), vec![AgentEvent::Tool { name: "Bash".into(), summary: "Show status".into(), id: Some("t1".into()), command: Some("git status".into()), search: None }]);
        let out = r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"(Bash completed with no output)","is_error":false}]}}"#;
        assert_eq!(normalize(out), vec![AgentEvent::ToolResult { id: "t1".into(), output: String::new(), failed: false }]);
        let parts = r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t2","content":[{"type":"text","text":"boom\n"}],"is_error":true}]}}"#;
        assert_eq!(normalize(parts), vec![AgentEvent::ToolResult { id: "t2".into(), output: "boom".into(), failed: true }]);
        let replay = r#"{"type":"user","isReplay":true,"uuid":"m1","message":{"role":"user","content":"and bigger"}}"#;
        assert_eq!(normalize(replay), vec![AgentEvent::Steered { id: "m1".into() }]);
        assert_eq!(clip(&"é".repeat(TOOL_TEXT_LIMIT + 5)).chars().count(), TOOL_TEXT_LIMIT + 1);
    }

    #[test]
    fn init_gives_session_and_tool_use_gives_tool() {
        let i = r#"{"type":"system","subtype":"init","session_id":"abc"}"#;
        assert_eq!(normalize(i), vec![AgentEvent::Session { session_id: "abc".into() }]);
        let t = r#"{"type":"assistant","message":{"content":[{"type":"text","text":"x"},{"type":"tool_use","name":"Bash","input":{"command":"ls -la\nmore"}}]}}"#;
        assert_eq!(normalize(t), vec![AgentEvent::Tool { name: "Bash".into(), summary: "ls -la".into(), id: None, command: Some("ls -la\nmore".into()), search: None }]);
    }

    #[test]
    fn result_maps_success_and_error() {
        let ok = r#"{"type":"result","subtype":"success","is_error":false,"result":"hi","total_cost_usd":0.01,"duration_ms":900}"#;
        assert_eq!(normalize(ok), vec![AgentEvent::Done { ok: true, error: None, cost_usd: Some(0.01), duration_ms: Some(900) }]);
        let bad = r#"{"type":"result","subtype":"error_during_execution","is_error":true,"result":"boom"}"#;
        assert_eq!(normalize(bad), vec![AgentEvent::Done { ok: false, error: Some("boom".into()), cost_usd: None, duration_ms: None }]);
    }
}
