//! Claude Code reads its prompts from stdin as stream-json, so a message can join a running turn:
//! the CLI takes it after the current tool, or right after the answer it is writing. Each message
//! comes back on stdout with its id when the CLI picks it up.
use serde_json::json;
use std::collections::HashSet;
use std::io::Write;
use std::path::PathBuf;

pub struct Input<W> {
    pipe: Option<W>,
    /// Sent and not yet picked up.
    pending: HashSet<String>,
}

/// Claude Code takes pasted images by path, in the prompt.
pub fn with_images(prompt: &str, images: &[PathBuf]) -> String {
    if images.is_empty() {
        return prompt.into();
    }
    let list: Vec<_> = images.iter().map(|path| path.display().to_string()).collect();
    format!("{prompt}\n\nAttached images (open each one with your Read tool):\n{}", list.join("\n"))
}

impl<W: Write> Input<W> {
    pub fn new(pipe: W) -> Self {
        Self { pipe: Some(pipe), pending: HashSet::new() }
    }

    pub fn send(&mut self, id: &str, text: &str) -> Result<(), String> {
        let pipe = self.pipe.as_mut().ok_or("The turn is already finishing")?;
        let message = json!({ "type": "user", "uuid": id, "message": { "role": "user", "content": text } });
        writeln!(pipe, "{message}").and_then(|()| pipe.flush()).map_err(|e| format!("Could not send the message: {e}"))?;
        self.pending.insert(id.into());
        Ok(())
    }

    pub fn picked_up(&mut self, id: &str) {
        self.pending.remove(id);
    }

    /// Called on each result. Closes stdin, which ends the CLI, unless a message still waits for
    /// its own turn. Returns whether that result was the last one.
    pub fn finish(&mut self, failed: bool) -> bool {
        if !failed && !self.pending.is_empty() {
            return false;
        }
        self.pipe = None;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_open_until_every_message_is_picked_up() {
        let mut input = Input::new(Vec::new());
        input.send("a", "change the color").unwrap();
        input.picked_up("a");
        input.send("b", "and make it bigger").unwrap();
        assert!(!input.finish(false), "b still waits");
        let sent = String::from_utf8(input.pipe.clone().unwrap()).unwrap();
        assert_eq!(sent.lines().count(), 2);
        assert!(sent.contains(r#""uuid":"b""#));
        input.picked_up("b");
        assert!(input.finish(false));
        assert!(input.send("c", "too late").is_err());
    }

    #[test]
    fn a_failed_turn_closes_with_messages_left() {
        let mut input = Input::new(Vec::new());
        input.send("a", "go").unwrap();
        assert!(input.finish(true));
        assert!(input.send("b", "again").is_err());
    }
}
