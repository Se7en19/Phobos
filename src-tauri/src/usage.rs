use crate::providers::ProviderId;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

#[tauri::command]
pub async fn provider_usage(provider: ProviderId) -> Result<Value, String> {
    if provider != ProviderId::Codex {
        return Err(format!("{} does not provide quota information through this integration.", provider.name()));
    }
    tauri::async_runtime::spawn_blocking(codex_usage).await.map_err(|e| e.to_string())?
}

fn codex_usage() -> Result<Value, String> {
    let bin = ProviderId::Codex.binary().ok_or("Codex is not installed")?;
    let mut child = Command::new(bin).args(["app-server", "--listen", "stdio://"])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let result = (|| {
        let mut input = child.stdin.take().ok_or("Could not open Codex input")?;
        let output = child.stdout.take().ok_or("Could not open Codex output")?;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Ok(value) = serde_json::from_str::<Value>(&line) {
                    if tx.send(value).is_err() { break; }
                }
            }
        });
        let deadline = Instant::now() + Duration::from_secs(20);
        for (id, request) in [
            (1, json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"phobos","version":"0.1.0"}}})),
            (2, json!({"id":2,"method":"account/rateLimits/read","params":{}})),
        ] {
            writeln!(input, "{request}").map_err(|e| e.to_string())?;
            loop {
                let value: Value = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())).map_err(|_| "Codex quota request timed out or closed".to_string())?;
                if value["id"] != id { continue; }
                if let Some(error) = value.get("error") { return Err(error["message"].as_str().unwrap_or("Codex quota request failed").to_string()); }
                if id == 2 { return value.get("result").cloned().ok_or("Codex returned no quota information".into()); }
                break;
            }
            writeln!(input, "{}", json!({"method":"initialized"})).map_err(|e| e.to_string())?;
        }
        Err("Codex returned no quota information".into())
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}
