//! Notices a turn that keeps hitting the same failure. It only tells you: it never stops or steers a
//! turn, and it speaks once per turn. No model call, so a threshold stands in for a judge.
use crate::agent::AgentEvent;
use std::collections::HashMap;

/// The same failing call this many times in one turn counts as stuck.
const REPEATS: u32 = 3;

#[derive(Default)]
pub struct LoopGuard {
    calls: HashMap<String, String>,
    failures: HashMap<String, u32>,
    warned: bool,
}

impl LoopGuard {
    /// Feed each event of the turn; a stuck turn yields one notice, shown like a tool row.
    pub fn observe(&mut self, event: &AgentEvent) -> Option<AgentEvent> {
        match event {
            AgentEvent::Tool { id: Some(id), name, command, summary, .. } => {
                // Same call, same key: the command if there is one, else the tool and what it was given.
                self.calls.insert(id.clone(), format!("{name}\u{1}{}", command.as_deref().unwrap_or(summary)));
                None
            }
            AgentEvent::ToolResult { id, output, failed: true } if !self.warned => {
                let call = self.calls.get(id)?;
                // The first line carries the error; later lines change with timestamps and paths.
                let key = format!("{call}\u{2}{}", output.lines().next().unwrap_or_default());
                let count = self.failures.entry(key).or_default();
                *count += 1;
                if *count < REPEATS { return None; }
                self.warned = true;
                let (name, what) = call.split_once('\u{1}')?;
                Some(AgentEvent::Tool {
                    name: "Loop guard".into(),
                    summary: format!("{name} failed the same way {REPEATS} times: {}", what.chars().take(80).collect::<String>()),
                    id: None, command: None, search: None,
                })
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(id: &str, command: &str) -> AgentEvent {
        AgentEvent::Tool { name: "Bash".into(), summary: String::new(), id: Some(id.into()), command: Some(command.into()), search: None }
    }
    fn result(id: &str, output: &str, failed: bool) -> AgentEvent {
        AgentEvent::ToolResult { id: id.into(), output: output.into(), failed }
    }

    #[test]
    fn warns_once_on_the_third_identical_failure() {
        let mut guard = LoopGuard::default();
        let mut notices = vec![];
        for i in 0..5 {
            let id = format!("t{i}");
            guard.observe(&call(&id, "pytest -x"));
            notices.extend(guard.observe(&result(&id, "pytest: command not found\nat 12:0{i}", true)));
        }
        assert_eq!(notices.len(), 1);
        assert!(matches!(&notices[0], AgentEvent::Tool { name, summary, .. } if name == "Loop guard" && summary.contains("pytest -x")));
    }

    #[test]
    fn different_failures_and_successes_are_not_a_loop() {
        let mut guard = LoopGuard::default();
        for (i, (command, output, failed)) in [("a", "boom", true), ("b", "boom", true), ("a", "other", true), ("a", "boom", false), ("b", "boom", true)].into_iter().enumerate() {
            let id = format!("t{i}");
            guard.observe(&call(&id, command));
            assert_eq!(guard.observe(&result(&id, output, failed)), None);
        }
    }
}
