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
    url: String,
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
        if !valid_name(&server.name) || !names.insert(&server.name) {
            return Err(
                "Use unique MCP names of up to 24 lowercase letters, digits and internal hyphens"
                    .into(),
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
    for scope in [&config, &config["projects"][project]] {
        if let Some(servers) = scope["mcpServers"].as_object() {
            definitions.extend(servers);
        }
    }
    let servers: Vec<Server> = definitions
        .into_iter()
        .filter_map(|(name, entry)| {
            let entry = entry.as_object()?;
            if entry.len() != 2
                || !matches!(entry.get("type")?.as_str()?, "http" | "streamable-http")
                || !valid_name(name)
            {
                return None;
            }
            let url = entry.get("url")?.as_str()?;
            endpoint(url)?;
            Some(Server {
                name: name.clone(),
                url: url.into(),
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
    parse(&draft)?;
    Ok(draft)
}

pub fn configure(cmd: &mut Command, provider: ProviderId, project: &str, servers: &[Server]) {
    if servers.is_empty() {
        return;
    }
    let mut definitions = serde_json::Map::new();
    for server in servers {
        // Bind the CLI name to the endpoint and project to avoid reusing native credentials.
        let digest = format!(
            "{:x}",
            Sha256::digest(format!("{project}\0{}\0{}", server.name, server.url))
        );
        let name = format!("phobos_{}_{}", server.name, &digest[..16]);
        match provider {
            ProviderId::Codex => {
                // A JSON-quoted, validated ASCII URL is also a TOML basic string.
                let url = json!(server.url);
                cmd.args(["--config", &format!("mcp_servers.{name}={{url={url}}}")]);
            }
            ProviderId::Claude => {
                definitions.insert(name, json!({ "type": "http", "url": server.url }));
            }
            ProviderId::Opencode | ProviderId::Command => return,
        }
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
