use crate::agent::AgentEvent;
use serde_json::{json, Value};
use std::io::{BufRead, Lines, Write};

pub struct Turn {
    pub cwd: String,
    pub prompt: String,
    pub session_id: Option<String>,
    pub model: Option<String>,
    pub servers: Vec<Value>,
}

impl Turn {
    pub fn run(self, input: impl Write, output: impl BufRead, mut emit: impl FnMut(AgentEvent)) -> Result<(), String> {
        let mut acp = Connection { input, output: output.lines(), id: 0 };
        let init = acp.request("initialize", json!({"protocolVersion": 1, "clientCapabilities": {}}), |_| {})?;
        if !self.servers.is_empty() && init["agentCapabilities"]["mcpCapabilities"]["http"] != true {
            return Err("Command Code does not advertise HTTP MCP support".into());
        }
        let mut params = json!({"cwd": self.cwd, "mcpServers": self.servers});
        let method = if let Some(id) = &self.session_id {
            params["sessionId"] = json!(id);
            "session/load"
        } else {
            "session/new"
        };
        let session = acp.request(method, params, |_| {})?;
        let session_id = self.session_id.or_else(|| session["sessionId"].as_str().map(str::to_owned))
            .ok_or("Command Code did not return a session ID")?;
        acp.request("session/set_mode", json!({"sessionId": session_id, "modeId": "auto-accept"}), |_| {})?;
        if let Some(model) = self.model {
            acp.request("session/set_model", json!({"sessionId": session_id, "modelId": model}), |_| {})?;
        }
        emit(AgentEvent::Session { session_id: session_id.clone() });
        let result = acp.request("session/prompt", json!({
            "sessionId": session_id,
            "prompt": [{ "type": "text", "text": self.prompt }]
        }), |update| {
            let text = update["content"]["text"].as_str();
            let event = match update["sessionUpdate"].as_str() {
                Some("agent_message_chunk") => text.map(|text| AgentEvent::Text { text: text.to_owned() }),
                Some("agent_thought_chunk") => text.map(|text| AgentEvent::Thought { text: text.to_owned() }),
                Some("tool_call") => update["title"].as_str().map(|title| AgentEvent::Tool { name: title.to_owned(), summary: String::new(), id: None, command: None, search: None }),
                _ => None,
            };
            if let Some(event) = event { emit(event); }
        })?;
        match result["stopReason"].as_str() {
            Some("end_turn") => Ok(()),
            Some(reason) => Err(format!("Command Code stopped: {reason}")),
            None => Err("Command Code did not report a stop reason".into()),
        }
    }
}

struct Connection<W, R> {
    input: W,
    output: Lines<R>,
    id: u64,
}

impl<W: Write, R: BufRead> Connection<W, R> {
    fn send(&mut self, message: Value) -> Result<(), String> {
        serde_json::to_writer(&mut self.input, &message).map_err(|err| err.to_string())?;
        self.input.write_all(b"\n").and_then(|()| self.input.flush()).map_err(|err| err.to_string())
    }

    fn request(&mut self, method: &str, params: Value, mut update: impl FnMut(&Value)) -> Result<Value, String> {
        self.id += 1;
        let id = self.id;
        self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))?;
        while let Some(line) = self.output.next() {
            let line = line.map_err(|err| err.to_string())?;
            let Ok(message) = serde_json::from_str::<Value>(&line) else { continue; };
            if let Some(method) = message["method"].as_str() {
                if let Some(request_id) = message.get("id") {
                    // Accept Edits handles normal edits itself. Calls still requiring approval are denied.
                    let reply = if method == "session/request_permission" {
                        let rejection = message["params"]["options"].as_array().into_iter().flatten()
                            .find(|option| option["kind"] == "reject_once");
                        let outcome = match rejection {
                            Some(option) => json!({"outcome": "selected", "optionId": option["optionId"]}),
                            None => json!({"outcome": "cancelled"}),
                        };
                        json!({"result": {"outcome": outcome}})
                    } else {
                        json!({"error": {"code": -32601, "message": "Client method unavailable"}})
                    };
                    let mut response = reply;
                    response["jsonrpc"] = json!("2.0");
                    response["id"] = request_id.clone();
                    self.send(response)?;
                } else if method == "session/update" {
                    update(&message["params"]["update"]);
                }
            } else if message["id"].as_u64() == Some(id) {
                return message.get("result").cloned().ok_or_else(|| {
                    message["error"]["message"].as_str().unwrap_or("Invalid ACP response").to_owned()
                });
            }
        }
        Err(format!("Command Code exited during {method}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enables_edits_before_prompting_and_rejects_operations_requiring_approval() {
        let replies = r#"{"id":1,"result":{"protocolVersion":1,"agentCapabilities":{"mcpCapabilities":{"http":true}}}}
{"id":2,"result":{"sessionId":"session-1"}}
{"id":3,"result":{}}
{"id":50,"method":"session/request_permission","params":{"options":[{"kind":"allow_once","optionId":"allow"},{"kind":"reject_once","optionId":"deny"}]}}
{"method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"text":"Done"}}}}
{"id":4,"result":{"stopReason":"end_turn"}}"#;
        let mut requests = Vec::new();
        let mut events = Vec::new();
        Turn { cwd: "/project".into(), prompt: "edit".into(), session_id: None, model: None, servers: vec![json!({"name":"docs","type":"http","url":"https://example.test","headers":[]})] }
            .run(&mut requests, replies.as_bytes(), |event| events.push(event)).unwrap();
        let requests: Vec<Value> = std::str::from_utf8(&requests).unwrap().lines()
            .map(|line| serde_json::from_str(line).unwrap()).collect();
        assert_eq!(requests[1]["params"]["cwd"], "/project");
        assert_eq!(requests[1]["params"]["mcpServers"][0]["name"],"docs");
        assert_eq!(requests[2]["params"]["modeId"], "auto-accept");
        assert_eq!(requests[3]["params"]["prompt"][0]["text"], "edit");
        assert_eq!(requests[4]["result"]["outcome"]["optionId"], "deny");
        assert_eq!(events, vec![AgentEvent::Session { session_id: "session-1".into() }, AgentEvent::Text { text: "Done".into() }]);
    }
}
