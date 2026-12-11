use serde_json::{json, Value};

pub const PATH: &str = ".phobos/hooks.json";
pub const LIMIT: usize = 32 * 1024;

pub fn parse(text: &str) -> Result<Value, String> {
    let settings: Value = serde_json::from_str(text).map_err(|e| {
        format!(
            "Invalid hooks JSON (line {}, column {})",
            e.line(),
            e.column()
        )
    })?;
    let hooks = settings
        .as_object()
        .filter(|object| object.len() == 1)
        .and_then(|object| object.get("hooks"))
        .and_then(Value::as_object)
        .ok_or("Use a settings object with only a hooks key")?;
    for (event, groups) in hooks {
        if !matches!(
            event.as_str(),
            "SessionStart"
                | "SessionEnd"
                | "UserPromptSubmit"
                | "PreToolUse"
                | "PostToolUse"
                | "PostToolUseFailure"
                | "PermissionRequest"
                | "Notification"
                | "Stop"
                | "SubagentStart"
                | "SubagentStop"
                | "PreCompact"
                | "PostCompact"
        ) {
            return Err("The file contains an unsupported hook event".into());
        }
        for group in groups
            .as_array()
            .ok_or("Each event needs an array of hook groups")?
        {
            let group = group
                .as_object()
                .ok_or("Each hook group must be an object")?;
            if group
                .iter()
                .any(|(key, value)| key != "hooks" && (key != "matcher" || !value.is_string()))
            {
                return Err("Hook groups accept only a matcher and hooks".into());
            }
            let handlers = group
                .get("hooks")
                .and_then(Value::as_array)
                .ok_or("Each hook group needs a hooks array")?;
            for handler in handlers {
                let handler = handler
                    .as_object()
                    .ok_or("Each hook handler must be an object")?;
                if handler.get("type").and_then(Value::as_str) != Some("command") {
                    return Err("Shared hooks support Claude Code command handlers".into());
                }
                for (key, value) in handler {
                    let valid = match key.as_str() {
                        "type" => true,
                        "command" | "if" | "statusMessage" => {
                            value.as_str().is_some_and(valid_text)
                        }
                        "args" => value.as_array().is_some_and(|args| {
                            args.iter()
                                .all(|arg| arg.as_str().is_some_and(|arg| !arg.contains('\0')))
                        }),
                        "timeout" => value.as_u64().is_some_and(|seconds| seconds > 0),
                        "onFailure" => matches!(value.as_str(), Some("continue" | "block")),
                        "shell" => matches!(value.as_str(), Some("bash" | "powershell")),
                        "async" | "asyncRewake" => value.is_boolean(),
                        _ => false,
                    };
                    if !valid {
                        return Err(
                            "The file contains an unsupported or invalid command hook field".into(),
                        );
                    }
                }
                if !handler.contains_key("command") {
                    return Err("A command hook needs a command".into());
                }
            }
        }
    }
    Ok(settings)
}

fn valid_text(text: &str) -> bool {
    !text.trim().is_empty() && !text.contains('\0')
}

pub fn from_claude(text: &str) -> Result<String, String> {
    let settings: Value =
        serde_json::from_str(text).map_err(|_| "Personal Claude settings are not valid JSON")?;
    let hooks = settings["hooks"]
        .as_object()
        .filter(|hooks| !hooks.is_empty())
        .ok_or("No command hooks found in personal Claude settings")?;
    let draft =
        serde_json::to_string_pretty(&json!({ "hooks": hooks })).map_err(|e| e.to_string())? + "\n";
    if draft.len() > LIMIT {
        return Err("The imported hooks exceed 32 KiB".into());
    }
    parse(&draft)?;
    Ok(draft)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_only_hooks_and_rejects_unsupported_settings() {
        let hooks = json!({"SessionStart": [{"hooks": [{"type": "command", "command": "/usr/bin/true", "args": [], "timeout": 5}]}]});
        let settings = json!({"env": {"KEY": "fixture-secret"}, "hooks": hooks});
        let draft = from_claude(&settings.to_string()).unwrap();
        assert_eq!(parse(&draft).unwrap(), json!({"hooks": hooks}));
        assert!(!draft.contains("fixture-secret"));
        assert!(parse(&settings.to_string()).is_err());
        assert!(parse(r#"{"hooks":{"SessionStart":[{"hooks":[{"type":"http","url":"https://example.test"}]}]}}"#).is_err());
        assert!(parse(
            r#"{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"\u0000"}]}]}}"#
        )
        .is_err());
        assert!(parse(r#"{"hooks":{"SessionStrat":[]}}"#).is_err());
    }
}
