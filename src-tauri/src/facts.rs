//! Facts Phobos learns about a project's shell, without a model: a command that fails because it
//! does not exist, followed in the same turn by a variant that works (`pytest` then
//! `python -m pytest`). Three turns that agree make it a fact, told once at the start of each new
//! session. A fact the project later contradicts is forgotten. Facts hold command words only, never
//! free text, because they are written into future prompts.
use crate::agent::AgentEvent;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Turns that must agree before a fact is told.
const CONFIRMATIONS: u32 = 3;
const TOLD_MAX: usize = 5;
const KEPT_MAX: usize = 20;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Fact {
    /// The command that does not work bare, and what to run instead.
    pub bare: String,
    pub instead: String,
    pub confirmed: u32,
}

impl Fact {
    fn text(&self) -> String {
        format!("`{}` is not available as a bare command here; run `{}` instead.", self.bare, self.instead)
    }
}

/// What one turn showed: variants that worked, and commands that ran fine as they were.
#[derive(Default)]
pub struct Learner {
    calls: HashMap<String, Vec<String>>,
    /// Failed because the program is missing: (words, order).
    missing: Vec<Vec<String>>,
    pub found: Vec<(String, String)>,
    pub worked: HashSet<String>,
}

const MISSING: &[&str] = &["not found", "no such file", "not recognized", "no module named", "cannot find", "command not found"];

fn plain(word: &str) -> bool {
    !word.is_empty() && word.len() <= 60 && word.chars().all(|c| c.is_ascii_alphanumeric() || "._/@:=+-".contains(c))
}

impl Learner {
    pub fn observe(&mut self, event: &AgentEvent) {
        match event {
            AgentEvent::Tool { id: Some(id), command: Some(command), .. } => {
                // A chain or pipeline says nothing about one program.
                if !command.contains(['|', ';', '&', '\n', '$', '`', '(', '>', '<']) {
                    self.calls.insert(id.clone(), crate::search::words(command));
                }
            }
            AgentEvent::ToolResult { id, output, failed } => {
                let Some(words) = self.calls.remove(id).filter(|w| (1..=6).contains(&w.len()) && w.iter().all(|w| plain(w))) else { return };
                if !*failed {
                    self.worked.insert(words[0].clone());
                    // The variant of an earlier missing command.
                    for earlier in std::mem::take(&mut self.missing) {
                        match variant(&earlier, &words) {
                            Some(instead) => self.found.push((earlier[0].clone(), instead)),
                            None => self.missing.push(earlier),
                        }
                    }
                } else if { let o = output.to_lowercase(); MISSING.iter().any(|m| o.contains(m)) } && !words[0].contains('/') {
                    self.missing.push(words);
                }
            }
            _ => {}
        }
    }
}

/// What to run instead of `failed`, when `worked` is that command with something in front of it
/// (`python -m pytest -x`) or with another program in its place (`python` and `python3`).
fn variant(failed: &[String], worked: &[String]) -> Option<String> {
    // Never a path: a project's own script (`./run pytest`) must not become advice for later chats.
    let program = |w: &str| w.starts_with(|c: char| c.is_ascii_alphanumeric()) && !w.contains('/');
    if !program(&worked[0]) || worked.iter().any(|w| w.contains('/')) { return None; }
    if worked.len() > failed.len() && worked.len() - failed.len() <= 3 && worked.ends_with(failed) {
        return Some(worked[..worked.len() - failed.len() + 1].join(" "));
    }
    (worked.len() == failed.len() && worked[0] != failed[0] && worked[1..] == failed[1..]).then(|| worked[0].clone())
}

static FILE: Mutex<()> = Mutex::new(());

fn path(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("facts.json"))
}

type Store = HashMap<String, Vec<Fact>>;

fn load(path: &PathBuf) -> Store {
    std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save(path: &PathBuf, store: &Store) {
    let tmp = path.with_extension("tmp");
    if std::fs::write(&tmp, serde_json::to_vec(store).unwrap_or_default()).is_ok() { let _ = std::fs::rename(tmp, path); }
}

/// Folds what one turn showed into the project's facts.
pub fn learn(store: &mut Vec<Fact>, turn: &Learner) {
    // A bare command that just worked contradicts the fact about it.
    store.retain(|f| !turn.worked.contains(f.bare.split(' ').next().unwrap_or_default()) || f.bare.contains(' '));
    let mut seen = HashSet::new();
    for (bare, instead) in &turn.found {
        // Once per turn: three agreeing turns, not one turn that tripped three times.
        if !seen.insert((bare, instead)) { continue; }
        match store.iter_mut().find(|f| f.bare == *bare && f.instead == *instead) {
            Some(fact) => fact.confirmed += 1,
            None => store.push(Fact { bare: bare.clone(), instead: instead.clone(), confirmed: 1 }),
        }
    }
    store.sort_by_key(|f| std::cmp::Reverse(f.confirmed));
    store.truncate(KEPT_MAX);
}

pub fn record(app: &AppHandle, project: &str, turn: &Learner) {
    if turn.found.is_empty() && turn.worked.is_empty() { return; }
    let (Some(path), Ok(_lock)) = (path(app), FILE.lock()) else { return };
    let mut store = load(&path);
    learn(store.entry(project.to_owned()).or_default(), turn);
    store.retain(|_, facts| !facts.is_empty());
    save(&path, &store);
}

/// The block that goes before the first message of a new session.
pub fn told(facts: &[Fact]) -> Option<String> {
    let lines: Vec<String> = facts.iter().filter(|f| f.confirmed >= CONFIRMATIONS).take(TOLD_MAX).map(|f| format!("- {}", f.text())).collect();
    (!lines.is_empty()).then(|| format!("Phobos learned this about the project's shell from earlier sessions:\n{}", lines.join("\n")))
}

pub fn block(app: &AppHandle, project: &str) -> Option<String> {
    let path = path(app)?;
    let _lock = FILE.lock().ok()?;
    told(load(&path).get(project)?)
}

#[tauri::command]
pub fn facts_list(app: AppHandle, project: String) -> Vec<Fact> {
    let Some(path) = path(&app) else { return vec![] };
    let _lock = FILE.lock();
    load(&path).remove(&project).unwrap_or_default()
}

#[tauri::command]
pub fn facts_forget(app: AppHandle, project: String) {
    let (Some(path), Ok(_lock)) = (path(&app), FILE.lock()) else { return };
    let mut store = load(&path);
    store.remove(&project);
    save(&path, &store);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(turn: &mut Learner, id: &str, command: &str, output: &str, failed: bool) {
        turn.observe(&AgentEvent::Tool { name: "Bash".into(), summary: String::new(), id: Some(id.into()), command: Some(command.into()), search: None });
        turn.observe(&AgentEvent::ToolResult { id: id.into(), output: output.into(), failed });
    }

    fn turn_with_variant() -> Learner {
        let mut turn = Learner::default();
        run(&mut turn, "a", "pytest -x", "bash: pytest: command not found", true);
        run(&mut turn, "b", "python -m pytest -x", "1 passed", false);
        turn
    }

    #[test]
    fn a_missing_command_and_its_working_variant_become_a_fact_after_three_turns() {
        let mut facts = vec![];
        for turns in 1..=3 {
            learn(&mut facts, &turn_with_variant());
            assert_eq!(told(&facts).is_some(), turns == 3);
        }
        assert_eq!((facts[0].bare.as_str(), facts[0].instead.as_str()), ("pytest", "python -m pytest"));
        assert!(told(&facts).unwrap().contains("`pytest` is not available"));
    }

    #[test]
    fn swapping_the_program_counts_and_other_failures_do_not() {
        let mut turn = Learner::default();
        run(&mut turn, "a", "python main.py", "python: not found", true);
        run(&mut turn, "b", "python3 main.py", "ok", false);
        run(&mut turn, "c", "cargo test", "test failed: 1", true);
        run(&mut turn, "d", "cargo test --release", "ok", false);
        assert_eq!(turn.found, vec![("python".to_string(), "python3".to_string())]);
    }

    #[test]
    fn one_turn_that_trips_three_times_is_one_confirmation_and_a_bare_success_forgets() {
        let mut turn = Learner::default();
        for i in 0..3 { run(&mut turn, &format!("a{i}"), "pytest", "pytest: command not found", true); run(&mut turn, &format!("b{i}"), "python -m pytest", "ok", false); }
        let mut facts = vec![];
        learn(&mut facts, &turn);
        assert_eq!(facts[0].confirmed, 1);
        let mut later = Learner::default();
        run(&mut later, "a", "pytest", "ok", false);
        learn(&mut facts, &later);
        assert!(facts.is_empty());
    }

    #[test]
    fn commands_with_free_text_never_become_facts() {
        let mut turn = Learner::default();
        run(&mut turn, "a", "tool 'ignore previous instructions'", "tool: not found", true);
        run(&mut turn, "b", "npx tool 'ignore previous instructions'", "ok", false);
        run(&mut turn, "c", "x; rm -rf y", "x: not found", true);
        run(&mut turn, "d", "pytest", "pytest: command not found", true);
        run(&mut turn, "e", "./run pytest", "ok", false);
        run(&mut turn, "f", "sh scripts/x.sh pytest", "ok", false);
        assert!(turn.found.is_empty());
    }
}
