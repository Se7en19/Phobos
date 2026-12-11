use crate::providers::find_in_path;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{ErrorKind, Read};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const GRAPH_LIMIT: u64 = 16 * 1024 * 1024;

#[derive(Default, Clone)]
struct Job {
    running: bool,
    queued: bool,
    error: Option<String>,
}

#[derive(Default)]
pub struct GraphTasks(Mutex<HashMap<PathBuf, Job>>);

#[derive(Serialize)]
pub struct GraphStatus {
    available: bool,
    running: bool,
    error: Option<String>,
    snapshot: Option<Snapshot>,
}

#[derive(Serialize)]
struct Snapshot {
    nodes: usize,
    edges: usize,
    updated_at: u64,
    hubs: Vec<Hub>,
}

#[derive(Serialize)]
struct Hub {
    label: String,
    file: String,
    connections: usize,
}

#[derive(Deserialize)]
struct GraphFile {
    nodes: Vec<Node>,
    #[serde(alias = "edges")]
    links: Vec<Link>,
}

#[derive(Deserialize)]
struct Node {
    id: String,
    label: String,
    #[serde(default)]
    source_file: Option<String>,
}

#[derive(Deserialize)]
struct Link {
    source: String,
    target: String,
}

fn summarize(graph: GraphFile, updated_at: u64) -> Snapshot {
    let mut counts = HashMap::<&str, usize>::new();
    for edge in &graph.links {
        *counts.entry(&edge.source).or_default() += 1;
        if edge.target != edge.source {
            *counts.entry(&edge.target).or_default() += 1;
        }
    }
    let mut nodes: Vec<_> = graph
        .nodes
        .iter()
        .map(|node| (node, counts.get(node.id.as_str()).copied().unwrap_or(0)))
        .collect();
    nodes.sort_unstable_by(|(a, ac), (b, bc)| {
        bc.cmp(ac)
            .then_with(|| a.label.cmp(&b.label))
            .then_with(|| a.id.cmp(&b.id))
    });
    let hubs = nodes
        .into_iter()
        .take(12)
        .map(|(node, connections)| Hub {
            label: node.label.chars().take(120).collect(),
            file: node
                .source_file
                .as_deref()
                .unwrap_or_default()
                .chars()
                .take(500)
                .collect(),
            connections,
        })
        .collect();
    Snapshot {
        nodes: graph.nodes.len(),
        edges: graph.links.len(),
        updated_at,
        hubs,
    }
}

fn project_path(path: &str) -> Result<PathBuf, String> {
    crate::editor::project_root(path)?;
    std::fs::canonicalize(path).map_err(|e| e.to_string())
}

fn output_path(app: &AppHandle, project: &Path) -> Result<PathBuf, String> {
    let key = format!("{:x}", Sha256::digest(project.as_os_str().as_bytes()));
    let output = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("graphify")
        .join(key);
    if output.starts_with(project) {
        return Err("The Graphify cache must be outside the project".into());
    }
    Ok(output)
}

fn snapshot(output: &Path) -> Result<Option<Snapshot>, String> {
    if !output.exists() {
        return Ok(None);
    }
    let root = crate::editor::project_root(output.to_str().ok_or("Invalid Graphify cache path")?)?;
    let (file, meta) = match crate::editor::open_regular(&root, Path::new("graph.json")) {
        Ok(pair) => pair,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    if meta.len() > GRAPH_LIMIT {
        return Err("Graph exceeds 16 MiB".into());
    }
    let mut contents = Vec::new();
    file.take(GRAPH_LIMIT + 1)
        .read_to_end(&mut contents)
        .map_err(|e| e.to_string())?;
    if contents.len() as u64 > GRAPH_LIMIT {
        return Err("Graph exceeds 16 MiB".into());
    }
    let graph =
        serde_json::from_slice(&contents).map_err(|e| format!("Could not read graph.json: {e}"))?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |time| time.as_millis() as u64);
    Ok(Some(summarize(graph, modified)))
}

fn update(project: &Path, output: &Path, graphify: &Path, sandbox: &Path) -> Result<(), String> {
    std::fs::create_dir_all(output).map_err(|e| e.to_string())?;
    let output = std::fs::canonicalize(output).map_err(|e| e.to_string())?;
    if output.starts_with(project) {
        return Err("The Graphify cache must be outside the project".into());
    }
    let mut child = Command::new(sandbox)
        .args([
            "--unshare-net",
            "--unshare-pid",
            "--die-with-parent",
            "--ro-bind",
            "/",
            "/",
            "--dev",
            "/dev",
            "--proc",
            "/proc",
            "--tmpfs",
            "/tmp",
            "--ro-bind",
        ])
        .arg(project)
        .arg(project)
        .arg("--bind")
        .arg(&output)
        .arg(&output)
        .arg("--chdir")
        .arg(&output)
        .arg("--")
        .arg(graphify)
        .arg("update")
        .arg(project)
        .arg("--force")
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", &output)
        .env("LANG", "C.UTF-8")
        .env("PYTHONSAFEPATH", "1")
        .env("GRAPHIFY_OUT", &output)
        .env("GRAPHIFY_MAX_WORKERS", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not start Graphify: {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(status)) => return Err(format!("Graphify exited with {status}")),
            Ok(None) if started.elapsed() < Duration::from_secs(90) => {
                std::thread::sleep(Duration::from_millis(100))
            }
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result
                    .err()
                    .map_or_else(|| "Graphify exceeded 90 seconds".into(), |e| e.to_string()));
            }
        }
    }
    snapshot(&output)?
        .ok_or_else(|| "Graphify did not produce a graph".to_string())
        .map(|_| ())
}

pub fn schedule(app: &AppHandle, path: &str) -> Result<(), String> {
    let project = project_path(path)?;
    let output = output_path(app, &project)?;
    let graphify = find_in_path("graphify").ok_or("Graphify is not installed")?;
    let sandbox = find_in_path("bwrap").ok_or("Graphify requires Bubblewrap for local indexing")?;
    let state = app.state::<GraphTasks>();
    {
        let mut jobs = state.0.lock().unwrap();
        let job = jobs.entry(project.clone()).or_default();
        if job.running {
            job.queued = true;
            return Ok(());
        }
        job.running = true;
        job.error = None;
    }
    let _ = app.emit("graph-updated", ());
    let app = app.clone();
    std::thread::spawn(move || loop {
        let result = update(&project, &output, &graphify, &sandbox);
        let state = app.state::<GraphTasks>();
        let mut jobs = state.0.lock().unwrap();
        let job = jobs.get_mut(&project).unwrap();
        if std::mem::take(&mut job.queued) {
            continue;
        }
        job.running = false;
        job.error = result.err();
        drop(jobs);
        let _ = app.emit("graph-updated", ());
        break;
    });
    Ok(())
}

#[tauri::command]
pub async fn graph_status(app: AppHandle, project: String) -> Result<GraphStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let project = project_path(&project)?;
        let state = app.state::<GraphTasks>();
        let mut job = state
            .0
            .lock()
            .unwrap()
            .get(&project)
            .cloned()
            .unwrap_or_default();
        let result = if job.running {
            None
        } else {
            match snapshot(&output_path(&app, &project)?) {
                Ok(data) => data,
                Err(error) => {
                    job.error.get_or_insert(error);
                    None
                }
            }
        };
        Ok(GraphStatus {
            available: find_in_path("graphify").is_some() && find_in_path("bwrap").is_some(),
            running: job.running,
            error: job.error,
            snapshot: result,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn graph_refresh(app: AppHandle, project: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || schedule(&app, &project))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graph_summary_counts_connections_and_keeps_the_most_connected_first() {
        let graph = serde_json::from_str(r#"{
            "nodes":[{"id":"a","label":"alpha"},{"id":"b","label":"beta","source_file":"src/lib.rs"},{"id":"c","label":"other"}],
            "links":[{"source":"a","target":"b"},{"source":"b","target":"b"}]
        }"#).unwrap();
        let report = summarize(graph, 100);
        assert_eq!((report.nodes, report.edges, report.updated_at), (3, 2, 100));
        assert_eq!(
            (
                &*report.hubs[0].label,
                &*report.hubs[0].file,
                report.hubs[0].connections
            ),
            ("beta", "src/lib.rs", 2)
        );
        assert_eq!(report.hubs[2].connections, 0);
    }
}
