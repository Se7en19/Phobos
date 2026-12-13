use crate::providers::ProviderId;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::process::Command;
use tauri::Url;

pub const PATH: &str = ".phobos/mcp.json";
pub const LIMIT: usize = 16 * 1024;
const MAX_SERVERS: usize = 16;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Server {
    name: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    env_headers: BTreeMap<String, String>,
    url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<Vec<String>>,
}

pub fn merge(personal: Vec<Server>, project: Vec<Server>, query: &str) -> Vec<Server> {
    let mut servers = personal;
    for server in project {
        servers.retain(|existing| existing.name != server.name);
        servers.push(server);
    }
    // A filtered project override must never revive a personal credential.
    servers.retain(|s| {
        s.when
            .as_ref()
            .is_none_or(|tags| crate::context::active(tags, query))
    });
    servers
}

#[tauri::command]
pub fn validate_personal_mcp(text: String) -> Result<(), String> {
    if text.len() > LIMIT {
        return Err("MCP configuration exceeds 16 KiB".into());
    }
    parse_personal(&text).map(|_| ())
}

fn endpoint(url: &str) -> Option<Url> {
    if !url.starts_with("https://")
        || url.len() > 768
        || url
            .bytes()
            .any(|b| !b.is_ascii_graphic() || matches!(b, b'{' | b'}' | b'\\'))
    {
        return None;
    }
    let url = Url::parse(url).ok()?;
    (url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none())
    .then_some(url)
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 24
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !name.starts_with('-')
        && !name.ends_with('-')
}

pub fn parse(text: &str) -> Result<Vec<Server>, String> {
    let servers = parse_personal(text)?;
    if servers.iter().any(|s| !s.env_headers.is_empty()) {
        return Err("Project MCP servers cannot reference environment variables".into());
    }
    Ok(servers)
}

fn valid_header(key: &str, var: &str) -> bool {
    matches!(
        key.to_ascii_lowercase().as_str(),
        "x-api-key" | "authorization" | "api-key"
    ) && (1..=128).contains(&var.len())
        && var.starts_with(|c: char| c.is_ascii_uppercase())
        && var
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_')
}

pub fn parse_personal(text: &str) -> Result<Vec<Server>, String> {
    let servers: Vec<Server> = serde_json::from_str(text).map_err(|e| {
        format!(
            "Use a JSON array of servers with name and url (line {}, column {})",
            e.line(),
            e.column()
        )
    })?;
    if servers.len() > MAX_SERVERS {
        return Err(format!("Add up to {MAX_SERVERS} shared MCP servers"));
    }
    let mut names = HashSet::new();
    for server in &servers {
        if let Some(tags) = &server.when {
            crate::context::validate_when(tags)?;
        }
        if !valid_name(&server.name) || !names.insert(&server.name) {
            return Err(
                "Use unique MCP names of up to 24 lowercase letters, digits and internal hyphens"
                    .into(),
            );
        }
        if server
            .env_headers
            .iter()
            .any(|(key, var)| !valid_header(key, var))
        {
            return Err(
                "Use API key or Authorization headers with environment variable names only".into(),
            );
        }
        if endpoint(&server.url).is_none() {
            return Err(format!(
                "MCP server {} needs an HTTPS endpoint without credentials, query or fragment",
                server.name
            ));
        }
    }
    Ok(servers)
}

pub fn from_claude(text: &str, project: &str) -> Result<String, String> {
    let config: Value =
        serde_json::from_str(text).map_err(|_| "Claude MCP configuration is not valid JSON")?;
    let mut definitions = BTreeMap::new();
    // Local registrations take precedence over global ones for this project.
    for scope in
        std::iter::once(&config).chain((!project.is_empty()).then(|| &config["projects"][project]))
    {
        if let Some(servers) = scope["mcpServers"].as_object() {
            definitions.extend(servers);
        }
    }
    let servers: Vec<Server> = definitions
        .into_iter()
        .filter_map(|(name, entry)| {
            let entry = entry.as_object()?;
            let mut env_headers = BTreeMap::new();
            if project.is_empty() {
                if let Some(headers) = entry.get("headers") {
                    for (key, value) in headers.as_object()? {
                        let var = value.as_str()?.strip_prefix("${")?.strip_suffix('}')?;
                        if !valid_header(key, var) {
                            return None;
                        }
                        env_headers.insert(key.clone(), var.to_owned());
                    }
                }
            }
            if entry.len() != 2 + usize::from(!env_headers.is_empty())
                || !matches!(entry.get("type")?.as_str()?, "http" | "streamable-http")
                || !valid_name(name)
            {
                return None;
            }
            let url = entry.get("url")?.as_str()?;
            endpoint(url)?;
            Some(Server {
                name: name.clone(),
                env_headers,
                url: url.into(),
                when: None,
            })
        })
        .collect();
    if servers.is_empty() {
        return Err("No compatible HTTPS servers were found in the selected Claude file".into());
    }
    let draft = serde_json::to_string_pretty(&servers).map_err(|e| e.to_string())? + "\n";
    if draft.len() > LIMIT {
        return Err("The imported MCP configuration exceeds 16 KiB".into());
    }
    parse_personal(&draft)?;
    Ok(draft)
}

fn server_name(project: &str, server: &Server) -> String {
    let digest = format!(
        "{:x}",
        Sha256::digest(format!("{project}\0{}\0{}", server.name, server.url))
    );
    format!("phobos_{}_{}", server.name, &digest[..16])
}

#[tauri::command]
pub fn personal_defaults(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    if !dir.exists() {
        return Ok(None);
    }
    let root = crate::editor::project_root(dir.to_str().ok_or("Invalid data directory")?)?;
    let doc = match crate::editor::read(
        &root,
        std::path::Path::new("claude-import.json"),
        128 * 1024,
    ) {
        Ok((doc, _)) => doc,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let data: Value = serde_json::from_str(&doc.text).map_err(|_| "Invalid Claude import")?;
    let rules = data["rules"].as_str().ok_or("Missing personal rules")?;
    if rules.len() > crate::editor::RULES_LIMIT || rules.contains('\0') {
        return Err("Invalid personal rules".into());
    }
    let servers = serde_json::to_string_pretty(&data["servers"]).map_err(|e| e.to_string())?;
    validate_personal_mcp(servers.clone())?;
    let previous = data["previousRules"]
        .as_str()
        .filter(|text| !text.is_empty() && text.len() <= crate::editor::RULES_LIMIT);
    let previous_mcp = data["previousServers"]
        .as_array()
        .and_then(|items| serde_json::to_string_pretty(items).ok())
        .filter(|text| !text.is_empty() && text != "[]" && text.len() <= LIMIT);
    Ok(Some(
        json!({"personalRules":rules,"personalMcp":servers,"previousRules":previous,"previousMcp":previous_mcp}),
    ))
}

pub fn acp(project: &str, servers: &[Server]) -> Result<Vec<Value>, String> {
    servers
        .iter()
        .map(|server| {
            let mut headers = vec![];
            for (key, var) in &server.env_headers {
                let value = std::env::var(var)
                    .map_err(|_| format!("Missing MCP environment variable {var}"))?;
                if value.contains(['\r', '\n']) {
                    return Err("Invalid MCP header".into());
                }
                headers.push(json!({"name":key,"value":value}));
            }
            let name = server_name(project, server);
            Ok(json!({"name":name,"type":"http","url":server.url,"headers":headers}))
        })
        .collect()
}

pub fn configure(cmd: &mut Command, provider: ProviderId, project: &str, servers: &[Server]) {
    if servers.is_empty() {
        return;
    }
    let mut definitions = serde_json::Map::new();
    for server in servers {
        // Bind the CLI name to the endpoint and project to avoid reusing native credentials.
        let name = server_name(project, server);
        match provider {
            ProviderId::Codex => {
                // A JSON-quoted, validated ASCII URL is also a TOML basic string.
                let url = json!(server.url);
                let mut config = format!("url={url}");
                if !server.env_headers.is_empty() {
                    let fields = server
                        .env_headers
                        .iter()
                        .map(|(key, var)| format!(r#""{key}"="{var}""#))
                        .collect::<Vec<_>>()
                        .join(",");
                    config.push_str(&format!(",env_http_headers={{{fields}}}"));
                }
                cmd.args(["--config", &format!("mcp_servers.{name}={{{config}}}")]);
            }
            ProviderId::Claude => {
                let headers: BTreeMap<_, _> = server
                    .env_headers
                    .iter()
                    .map(|(k, v)| (k, format!("${{{v}}}")))
                    .collect();
                definitions.insert(
                    name,
                    json!({ "type": "http", "url": server.url, "headers":headers }),
                );
            }
            ProviderId::Opencode => {
                let headers: BTreeMap<_, _> = server
                    .env_headers
                    .iter()
                    .map(|(k, v)| (k, format!("{{env:{v}}}")))
                    .collect();
                definitions.insert(
                    name,
                    json!({"type":"remote","url":server.url,"headers":headers,"enabled":true}),
                );
            }
            ProviderId::Command => return,
        }
    }
    if provider == ProviderId::Opencode {
        cmd.env(
            "OPENCODE_CONFIG_CONTENT",
            json!({"mcp":definitions}).to_string(),
        );
    }
    if provider == ProviderId::Claude {
        cmd.arg(format!(
            "--mcp-config={}",
            json!({ "mcpServers": definitions })
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn personal_header_references_stay_out_of_project_config() {
        let draft = from_claude(r#"{"mcpServers":{"docs":{"type":"http","url":"https://example.test","headers":{"x-api-key":"${EXAMPLE_KEY}"}}}}"#, "").unwrap();
        let servers = parse_personal(&draft).unwrap();
        assert!(parse(&draft).is_err());
        assert!(parse_personal(&draft.replace("EXAMPLE_KEY", "invalid-key")).is_err());
        for provider in [ProviderId::Codex, ProviderId::Claude, ProviderId::Opencode] {
            let mut cmd = Command::new("cli");
            configure(&mut cmd, provider, "/fixture", &servers);
            let rendered = format!("{cmd:?}");
            assert!(rendered.contains("EXAMPLE_KEY") && rendered.contains("example.test"));
        }
        let shared = parse(r#"[{"name":"docs","url":"https://other.test"}]"#).unwrap();
        assert_eq!(
            acp("/fixture", &merge(servers, shared, "")).unwrap()[0]["headers"],
            json!([])
        );
    }

    #[test]
    fn filtered_override_does_not_restore_personal_headers() {
        let personal = parse_personal(r#"[{"name":"docs","url":"https://a.test","env_headers":{"x-api-key":"MISSING_TEST_KEY"}}]"#).unwrap();
        let project =
            parse(r#"[{"name":"docs","url":"https://b.test","when":["provider:codex"]}]"#).unwrap();
        assert!(merge(personal, project, "claude\nedit\nprovider:codex").is_empty());
        for invalid in [
            "[]",
            r#"[" "]"#,
            r#"["provider:other"]"#,
            r#"["mode:wrong"]"#,
        ] {
            assert!(parse(&format!(
                r#"[{{"name":"docs","url":"https://a.test","when":{invalid}}}]"#
            ))
            .is_err());
        }
    }

    #[test]
    fn project_servers_override_personal_names() {
        let personal = parse(r#"[{"name":"docs","url":"https://personal.example/mcp"},{"name":"other","url":"https://other.example/mcp"}]"#).unwrap();
        let project = parse(r#"[{"name":"docs","url":"https://project.example/mcp"}]"#).unwrap();
        let merged = merge(personal, project, "");
        assert_eq!(merged.len(), 2);
        assert_eq!(
            merged
                .iter()
                .find(|server| server.name == "docs")
                .unwrap()
                .url,
            "https://project.example/mcp"
        );
        assert!(
            validate_personal_mcp("[{\"name\":\"x\",\"url\":\"http://example.test\"}]".into())
                .is_err()
        );
    }

    #[test]
    fn only_portable_https_definitions_are_imported() {
        for url in [
            "http://example.test/mcp",
            "https://user:secret@example.test/mcp",
            "https://example.test/mcp?token=secret",
            "https://example.test/mcp#fragment",
            "https://example.test/{file:~/.secret}",
            "https://example.test/${SECRET}",
        ] {
            assert!(
                parse(&json!([{ "name": "docs", "url": url }]).to_string()).is_err(),
                "{url}"
            );
        }
        assert!(
            parse(r#"[{"name":"docs","url":"https://example.test","command":"echo"}]"#).is_err()
        );
        assert!(parse(r#"[{"name":"docs","url":"https://example.test"},{"name":"docs","url":"https://elsewhere.test"}]"#).is_err());
        let draft = from_claude(r#"{
            "account": "personal",
            "mcpServers": {
                "docs": {"type": "http", "url": "https://global.example/mcp"},
                "local": {"command": "echo"},
                "private": {"type": "http", "url": "https://example.test/mcp", "headers": {"Authorization": "secret"}}
            },
            "projects": {
                "/fixture": {"mcpServers": {"docs": {"type": "http", "url": "https://project.example/mcp"}}},
                "/other": {"mcpServers": {"other": {"type": "http", "url": "https://other.example/mcp"}}}
            }
        }"#, "/fixture").unwrap();
        let servers = parse(&draft).unwrap();
        assert_eq!(servers.len(), 1);
        assert_eq!(servers[0].url, "https://project.example/mcp");
        assert!(!draft.contains("secret") && !draft.contains("personal"));
    }
}
