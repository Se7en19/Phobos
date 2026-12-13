use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use std::path::{Component, Path};

pub const PATH: &str = ".phobos/plugins.json";
pub const LIMIT: usize = 8 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Settings {
    claude: Vec<String>,
    #[serde(default)]
    when: std::collections::BTreeMap<String, Vec<String>>,
}

fn plugin_id(id: &str) -> Option<(&str, &str)> {
    let parts = id.split_once('@')?;
    [parts.0, parts.1]
        .into_iter()
        .all(|part| {
            part.len() <= 96
                && part.starts_with(|c: char| c.is_ascii_alphanumeric())
                && part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
        })
        .then_some(parts)
}

pub fn parse(text: &str) -> Result<Vec<String>, String> {
    parse_for(text, None)
}

pub fn parse_for(text: &str, query: Option<&str>) -> Result<Vec<String>, String> {
    let mut settings: Settings = serde_json::from_str(text).map_err(|e| {
        format!(
            "Use a JSON object with a claude array (line {}, column {})",
            e.line(),
            e.column()
        )
    })?;
    let mut seen = HashSet::new();
    if settings
        .claude
        .iter()
        .any(|id| plugin_id(id).is_none() || !seen.insert(id))
    {
        return Err("Use unique plugin IDs in name@marketplace format".into());
    }
    for (id, tags) in &settings.when {
        if !settings.claude.contains(id) {
            return Err("Only listed Claude plugins can have a when filter".into());
        }
        crate::context::validate_when(tags)?;
    }
    if let Some(query) = query {
        settings.claude.retain(|id| {
            settings
                .when
                .get(id)
                .is_none_or(|tags| crate::context::active(tags, query))
        });
    }
    Ok(settings.claude)
}

pub fn installed_ids(
    text: &str,
    claude_dir: &Path,
    exists: impl Fn(&Path) -> bool,
) -> Result<BTreeSet<String>, String> {
    let registry: Value =
        serde_json::from_str(text).map_err(|_| "Claude's plugin registry is not valid JSON")?;
    let entries = registry["plugins"]
        .as_object()
        .filter(|_| registry["version"] == 2)
        .ok_or("Claude's plugin registry has an unsupported format")?;
    let cache = claude_dir.join("plugins/cache");
    let mut installed = BTreeSet::new();
    for (id, registrations) in entries {
        let Some((name, market)) = plugin_id(id) else {
            continue;
        };
        let Some([registration]) = registrations.as_array().map(Vec::as_slice) else {
            continue;
        };
        if registration["scope"] != "user" {
            continue;
        }
        let Some(raw) = registration["installPath"].as_str() else {
            continue;
        };
        let location = Path::new(raw);
        let prefix = cache.join(market).join(name);
        let Some(version) = location.strip_prefix(prefix).ok().and_then(|rest| {
            let mut parts = rest.components();
            match (parts.next(), parts.next()) {
                (Some(Component::Normal(version)), None) => Some(version),
                _ => None,
            }
        }) else {
            continue;
        };
        let manifest = Path::new("plugins/cache")
            .join(market)
            .join(name)
            .join(version)
            .join(".claude-plugin/plugin.json");
        if exists(&manifest) {
            installed.insert(id.clone());
        }
    }
    Ok(installed)
}

pub fn from_claude(text: &str, installed: &BTreeSet<String>) -> Result<String, String> {
    let settings: Value =
        serde_json::from_str(text).map_err(|_| "Personal Claude settings are not valid JSON")?;
    let ids: Vec<_> = installed
        .iter()
        .filter(|id| settings["enabledPlugins"][id.as_str()] == true)
        .collect();
    if ids.is_empty() {
        return Err("No enabled user plugins with a local Claude cache were found".into());
    }
    let draft =
        serde_json::to_string_pretty(&json!({ "claude": ids })).map_err(|e| e.to_string())? + "\n";
    if draft.len() > LIMIT {
        return Err("The imported plugins exceed 8 KiB".into());
    }
    Ok(draft)
}

pub fn enabled_settings(ids: Vec<String>, installed: &BTreeSet<String>) -> Result<Value, String> {
    if let Some(id) = ids.iter().find(|id| !installed.contains(*id)) {
        return Err(format!("Install {id} in Claude Code's user scope or remove it from {PATH}. Phobos requires a local cached copy."));
    }
    Ok(Value::Object(
        ids.into_iter().map(|id| (id, Value::Bool(true))).collect(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_filter_listed_plugins_on_launch() {
        let text =
            r#"{"claude":["base@team","docs@team"],"when":{"docs@team":["mode:plan","manual"]}}"#;
        assert_eq!(parse(text).unwrap().len(), 2);
        assert_eq!(
            parse_for(text, Some("claude\nedit\nfix")).unwrap(),
            ["base@team"]
        );
        assert_eq!(parse_for(text, Some("claude\nplan\nfix")).unwrap().len(), 2);
        assert!(parse(r#"{"claude":[],"when":{"missing@team":["docs"]}}"#).is_err());
    }

    #[test]
    fn selects_only_installed_user_plugins_and_imports_only_enabled_ids() {
        let registry = json!({"version": 2, "plugins": {
            "docs@team": [{"scope":"user","installPath":"/personal/plugins/cache/team/docs/1.0"}],
            "other@team": [{"scope":"user","installPath":"/personal/plugins/cache/team/other/1.0"}],
            "missing@team": [{"scope":"user","installPath":"/personal/plugins/cache/team/missing/1.0"}],
            "local@team": [{"scope":"user","installPath":"/repo/local"}],
            "wrong@team": [{"scope":"user","installPath":"/personal/plugins/cache/team/docs/1.0"}],
            "scoped@team": [{"scope":"project","installPath":"/personal/plugins/cache/team/scoped/1.0"}],
            "shadowed@team": [{"scope":"user","installPath":"/personal/plugins/cache/team/shadowed/1.0"}, {"scope":"project","installPath":"/repo/local"}]
        }});
        let installed = installed_ids(&registry.to_string(), Path::new("/personal"), |manifest| {
            !manifest.to_string_lossy().contains("missing")
        })
        .unwrap();
        assert_eq!(
            installed,
            BTreeSet::from(["docs@team".into(), "other@team".into()])
        );
        let personal = r#"{"enabledPlugins":{"docs@team":true,"other@team":false,"local@team":true},"env":{"TOKEN":"private"}}"#;
        let draft = from_claude(personal, &installed).unwrap();
        let ids = parse(&draft).unwrap();
        assert_eq!(ids, ["docs@team"]);
        assert_eq!(
            enabled_settings(ids, &installed).unwrap(),
            json!({"docs@team":true})
        );
        assert!(enabled_settings(vec!["missing@team".into()], &installed).is_err());
        assert!(parse(r#"{"claude":["../docs@team"]}"#).is_err());
        assert!(parse(r#"{"claude":["docs@team","docs@team"]}"#).is_err());
        assert!(parse(r#"{"claude":[],"extraKnownMarketplaces":{}}"#).is_err());
    }
}
