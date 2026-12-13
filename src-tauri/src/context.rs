//! Solo se pueden omitir bloques marcados expresamente. Las reglas ordinarias son incondicionales.
use std::borrow::Cow;

// The provider and access selectors are anchored to the first two fields. User
// text mentioning another provider must not activate that provider's guidance.
fn matches(tag: &str, query: &str) -> bool {
    let tag = tag.trim().to_lowercase();
    let mut fields = query.splitn(3, '\n');
    let provider = fields.next().unwrap_or_default();
    let access = fields.next().unwrap_or_default();
    if let Some(id) = tag.strip_prefix("provider:") {
        provider == id
    } else if let Some(mode) = tag.strip_prefix("mode:") {
        access == mode
    } else {
        fields.next().unwrap_or(query).contains(&tag)
    }
}

pub fn validate_when(tags: &[String]) -> Result<(), String> {
    if tags.is_empty()
        || tags.iter().any(|raw| {
            let tag = raw.trim().to_lowercase();
            match tag.split_once(':') {
                Some(("provider", id)) => {
                    !matches!(id, "claude" | "codex" | "command" | "opencode")
                }
                Some(("mode", mode)) => !matches!(mode, "standard" | "edit" | "auto" | "plan"),
                _ => tag.is_empty() || raw.contains(['\r', '\n']),
            }
        })
    {
        return Err("Use a nonempty when list with valid keywords, providers or modes".into());
    }
    Ok(())
}

pub fn active(tags: &[String], query: &str) -> bool {
    tags.iter().any(|tag| matches(tag, query))
}

pub fn select<'a>(text: &'a str, query: &str) -> Cow<'a, str> {
    const OPEN: &str = "<!-- phobos:when ";
    const CLOSE: &str = "<!-- /phobos:when -->";
    if !text.contains(OPEN) {
        return Cow::Borrowed(text);
    }
    let mut out = String::new();
    let mut include = None;
    for line in text.split_inclusive('\n') {
        let clean = line.trim_end();
        if let Some(tags) = clean
            .strip_prefix(OPEN)
            .and_then(|s| s.strip_suffix(" -->"))
        {
            if include.is_some() || tags.split('|').any(|tag| tag.trim().is_empty()) {
                return Cow::Borrowed(text);
            }
            include = Some(tags.split('|').any(|tag| matches(tag, query)));
        } else if clean == CLOSE {
            if include.take().is_none() {
                return Cow::Borrowed(text);
            }
        } else if clean.starts_with("<!-- phobos:when") || clean.starts_with("<!-- /phobos:when") {
            return Cow::Borrowed(text);
        } else if include != Some(false) {
            out.push_str(line);
        }
    }
    if include.is_some() {
        Cow::Borrowed(text)
    } else {
        Cow::Owned(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_and_mode_are_not_prompt_keywords() {
        let query = "codex\nplan\ncompare provider:claude and mode:auto";
        assert!(matches("provider:codex", query));
        assert!(matches("mode:plan", query));
        assert!(!matches("provider:claude", query));
        assert!(!matches("mode:auto", query));
    }

    #[test]
    fn only_explicit_details_are_optional() {
        let text = "Always\n<!-- phobos:when CSS | diseño -->\nLayout\n<!-- /phobos:when -->\nKeep";
        assert_eq!(select(text, "un diseño"), "Always\nLayout\nKeep");
        assert_eq!(select(text, "rust"), "Always\nKeep");
        assert_eq!(select("unchanged\r\n", ""), "unchanged\r\n");
        for bad in [
            text.replace("CSS", ""),
            text.replace("Layout", "<!-- phobos:when inner -->"),
            text.replace("<!-- /phobos:when -->", ""),
        ] {
            assert_eq!(select(&bad, ""), bad);
        }
    }
}
