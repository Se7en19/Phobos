//! Which searches an agent runs: the code graph (graphify) or plain text (grep and friends).
//! Phobos only observes: the graph view counts both kinds and lights up what each one touched.
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Search {
    /// "graph" or "text".
    pub kind: &'static str,
    pub query: String,
}

fn search(kind: &'static str, query: &str) -> Option<Search> {
    Some(Search { kind, query: query.chars().take(200).collect() })
}

/// The search a tool call runs, if any: a search tool by name, or a shell command.
pub fn classify(tool: &str, input: &Value) -> Option<Search> {
    let text = |keys: &[&str]| keys.iter().find_map(|k| input[*k].as_str()).unwrap_or_default().to_owned();
    if tool.to_ascii_lowercase().contains("graphify") {
        return search("graph", &text(&["question", "query", "node", "label", "source"]));
    }
    if ["grep", "glob", "search", "codebase_search", "find"].iter().any(|t| tool.eq_ignore_ascii_case(t)) {
        return search("text", &text(&["pattern", "query", "glob"]));
    }
    // Codex sends the command as one string or as argv.
    let command = match &input["command"] {
        Value::String(s) => s.clone(),
        Value::Array(parts) => parts.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "),
        _ => return None,
    };
    classify_command(&command, 0)
}

// ponytail: a small shell splitter, no crate; it ignores escapes and substitutions, which is enough
// to name the program at the head of each statement.
pub fn words(statement: &str) -> Vec<String> {
    let (mut out, mut cur, mut quote) = (Vec::new(), String::new(), None);
    for c in statement.chars() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), c) => cur.push(c),
            (None, '\'' | '"') => quote = Some(c),
            (None, c) if c.is_whitespace() => if !cur.is_empty() { out.push(std::mem::take(&mut cur)) },
            (None, c) => cur.push(c),
        }
    }
    if !cur.is_empty() { out.push(cur) }
    out
}

fn classify_command(command: &str, depth: u8) -> Option<Search> {
    // Only the head of each pipeline counts: `ls | grep x` filters output, it does not search the code.
    command.split(['\n', ';']).flat_map(|s| s.split("&&")).flat_map(|s| s.split("||"))
        .find_map(|statement| classify_words(&words(statement.split('|').next()?), depth))
}

fn classify_words(words: &[String], depth: u8) -> Option<Search> {
    let mut rest = words.iter().map(String::as_str)
        .skip_while(|w| w.contains('=') && !w.starts_with('-') || ["sudo", "timeout", "env", "command", "exec"].contains(w) || w.parse::<f32>().is_ok());
    let program = rest.next()?.rsplit('/').next()?;
    let args: Vec<&str> = rest.collect();
    let first = |args: &[&str]| args.iter().find(|a| !a.starts_with('-')).copied().unwrap_or_default().to_owned();
    match program {
        "bash" | "sh" | "zsh" | "fish" if depth < 2 => {
            let at = args.iter().position(|a| a.starts_with('-') && a.contains('c'))?;
            classify_command(args.get(at + 1)?, depth + 1)
        }
        "graphify" if matches!(args.first(), Some(&("query" | "explain" | "path" | "affected"))) =>
            // The question (or both ends of `path`) comes before the options.
            search("graph", &args[1..].iter().take_while(|a| !a.starts_with('-')).copied().collect::<Vec<_>>().join(" ")),
        "grep" | "egrep" | "fgrep" | "rg" | "ag" | "ack" | "fd" => search("text", &first(&args)),
        "git" if args.first() == Some(&"grep") => search("text", &first(&args[1..])),
        "find" => {
            let name = args.iter().position(|a| matches!(*a, "-name" | "-iname" | "-path" | "-regex"));
            search("text", name.and_then(|i| args.get(i + 1)).copied().unwrap_or_default())
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn shell(command: &str) -> Option<(&'static str, String)> {
        classify("Bash", &json!({ "command": command })).map(|s| (s.kind, s.query))
    }

    #[test]
    fn tells_graph_queries_from_text_searches() {
        assert_eq!(shell(r#"graphify query "provider login" --budget 2000"#), Some(("graph", "provider login".into())));
        assert_eq!(shell(r#"cd src && rg -n "tool_event" src-tauri"#), Some(("text", "tool_event".into())));
        assert_eq!(shell("git grep -n Session"), Some(("text", "Session".into())));
        assert_eq!(shell(r#"find . -name "*.rs""#), Some(("text", "*.rs".into())));
        assert_eq!(shell(r#"/bin/bash -lc 'grep -rn "Turns" src'"#), Some(("text", "Turns".into())));
        assert_eq!(classify("Grep", &json!({ "pattern": "fn main" })).map(|s| s.query), Some("fn main".into()));
        assert_eq!(classify("mcp__graphify__query", &json!({ "question": "auth" })).map(|s| s.kind), Some("graph"));
        assert_eq!(classify("shell", &json!({ "command": ["rg", "Foo"] })).map(|s| s.query), Some("Foo".into()));
    }

    #[test]
    fn filtering_output_or_other_commands_is_not_a_search() {
        assert_eq!(shell("cargo test 2>&1 | grep FAILED"), None);
        assert_eq!(shell("git status"), None);
        assert_eq!(shell("graphify update ."), None);
        assert_eq!(classify("Read", &json!({ "file_path": "a.rs" })), None);
    }
}
