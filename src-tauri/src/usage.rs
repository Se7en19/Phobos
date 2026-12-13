use crate::providers::ProviderId;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

#[tauri::command]
pub async fn provider_usage(provider: ProviderId) -> Result<Value, String> {
    let read = match provider {
        ProviderId::Codex => codex_usage,
        ProviderId::Claude => claude_usage,
        _ => return Err(format!("{} does not provide quota information through this integration.", provider.name())),
    };
    tauri::async_runtime::spawn_blocking(read).await.map_err(|e| e.to_string())?
}

fn codex_usage() -> Result<Value, String> {
    let bin = ProviderId::Codex.binary().ok_or("Codex is not installed")?;
    let mut command = Command::new(bin);
    command.args(["app-server", "--listen", "stdio://"]);
    // Quota of the account that runs the turns.
    if let Some(dir) = crate::providers::isolated_codex_home() { command.env("CODEX_HOME", dir); }
    usage_response(command, |input, output, deadline| {
        for (id, request) in [
            (1, json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"phobos","version":"0.1.0"}}})),
            (2, json!({"id":2,"method":"account/rateLimits/read","params":{}})),
        ] {
            writeln!(input, "{request}").map_err(|e| e.to_string())?;
            let response = response_for(output, deadline, |value| value["id"] == id)?;
            if let Some(error) = response.get("error") {
                return Err(error["message"].as_str().unwrap_or("Codex quota request failed").to_string());
            }
            if id == 2 { return response.get("result").cloned().ok_or("Codex returned no quota information".into()); }
            writeln!(input, "{}", json!({"method":"initialized"})).map_err(|e| e.to_string())?;
        }
        Err("Codex returned no quota information".into())
    })
}

fn claude_usage() -> Result<Value, String> {
    let bin = ProviderId::Claude.binary().ok_or("Claude Code is not installed")?;
    let mut command = Command::new(bin);
    command.current_dir(std::env::temp_dir()).args([
        "--safe-mode", "--strict-mcp-config", "--setting-sources", "", "--tools", "",
        "--no-session-persistence", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "-p",
    ]);
    usage_response(command, |input, output, deadline| {
        // Use the CLI control pipe without sending a model prompt or reading its credentials.
        for subtype in ["initialize", "get_usage"] {
            let request = json!({"type":"control_request","request_id":subtype,"request":{"subtype":subtype}});
            writeln!(input, "{request}").map_err(|e| e.to_string())?;
            let response = response_for(output, deadline, |value| value["response"]["request_id"] == subtype)?;
            let response = &response["response"];
            if response["subtype"] != "success" {
                return Err("This Claude Code session could not provide usage information.".into());
            }
            if subtype == "get_usage" {
                let usage = &response["response"];
                return Ok(json!({
                    "rate_limits": usage["rate_limits"],
                    "behaviors": { "day": usage["behaviors"]["day"], "week": usage["behaviors"]["week"] }
                }));
            }
        }
        Err("Claude Code returned no usage information.".into())
    })
}

fn response_for(output: &mpsc::Receiver<Value>, deadline: Instant, matches: impl Fn(&Value) -> bool) -> Result<Value, String> {
    loop {
        let remaining = deadline.checked_duration_since(Instant::now()).ok_or("The provider usage request timed out.")?;
        let value = output.recv_timeout(remaining)
            .map_err(|_| "The provider usage request timed out or closed.".to_string())?;
        if matches(&value) { return Ok(value); }
    }
}

fn usage_response(
    mut command: Command,
    read: impl FnOnce(&mut std::process::ChildStdin, &mpsc::Receiver<Value>, Instant) -> Result<Value, String>,
) -> Result<Value, String> {
    let mut child = command
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let result = (|| {
        let mut input = child.stdin.take().ok_or("Could not open provider input")?;
        let output = child.stdout.take().ok_or("Could not open provider output")?;
        let (tx, rx) = mpsc::sync_channel(16);
        std::thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Ok(value) = serde_json::from_str::<Value>(&line) {
                    if tx.send(value).is_err() { break; }
                }
            }
        });
        read(&mut input, &rx, Instant::now() + Duration::from_secs(20))
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}
