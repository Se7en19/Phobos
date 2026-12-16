use crate::providers::find_in_path;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{ErrorKind, Read};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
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
    #[serde(default)]
    community: Option<u32>,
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

fn read_graph(output: &Path) -> Result<Option<(GraphFile, u64)>, String> {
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
    Ok(Some((graph, modified)))
}

fn snapshot(output: &Path) -> Result<Option<Snapshot>, String> {
    Ok(read_graph(output)?.map(|(graph, modified)| summarize(graph, modified)))
}

#[derive(Serialize, Clone)]
struct ViewNode {
    label: String,
    file: String,
    community: u32,
    x: f32,
    y: f32,
    degree: u32,
}

#[derive(Serialize)]
pub struct GraphView {
    nodes: Arc<Vec<ViewNode>>,
    edges: Arc<Vec<[u32; 2]>>,
    /// For each query, the nodes whose name it mentions, most connected first.
    hits: Vec<Vec<u32>>,
    updated_at: u64,
}

type Layout = (u64, Arc<Vec<ViewNode>>, Arc<Vec<[u32; 2]>>);
static LAYOUTS: OnceLock<Mutex<HashMap<PathBuf, Layout>>> = OnceLock::new();

/// Force-directed layout (Fruchterman–Reingold), seeded by community so related code starts together.
/// Coordinates end in [0, 1].
// ponytail: repulsion only between nodes in neighbouring grid cells, O(n) a step; fine up to tens of
// thousands of nodes, Barnes–Hut if graphs grow past that.
fn layout(graph: &GraphFile) -> (Vec<ViewNode>, Vec<[u32; 2]>) {
    let index: HashMap<&str, u32> = graph.nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i as u32)).collect();
    let edges: Vec<[u32; 2]> = graph.links.iter()
        .filter_map(|l| Some([*index.get(l.source.as_str())?, *index.get(l.target.as_str())?]))
        .filter(|[a, b]| a != b).collect();
    let n = graph.nodes.len().max(1);
    let mut degree = vec![0u32; n];
    for [a, b] in &edges { degree[*a as usize] += 1; degree[*b as usize] += 1; }
    // Sunflower spiral of communities, and a small spiral of nodes inside each one.
    let golden = std::f32::consts::PI * (3.0 - 5f32.sqrt());
    let mut seen = HashMap::<u32, u32>::new();
    let mut pos: Vec<(f32, f32)> = graph.nodes.iter().map(|node| {
        let c = node.community.unwrap_or(u32::MAX / 2);
        let k = seen.entry(c).or_default();
        *k += 1;
        let (ca, cr) = (c as f32 * golden, (c as f32).sqrt() * 0.25);
        let (na, nr) = (*k as f32 * golden, (*k as f32).sqrt() * 0.02);
        (cr * ca.cos() + nr * na.cos(), cr * ca.sin() + nr * na.sin())
    }).collect();
    let k = (4.0 / n as f32).sqrt();
    let mut temp = 0.2f32;
    for _ in 0..300 {
        let mut disp = vec![(0f32, 0f32); n];
        // Cells as wide as the cut-off radius, and the cut-off measured as a distance, so no grid shows.
        let reach = 3.0 * k;
        let cell = |p: (f32, f32)| ((p.0 / reach).floor() as i32, (p.1 / reach).floor() as i32);
        let mut grid = HashMap::<(i32, i32), Vec<usize>>::new();
        for (i, p) in pos.iter().enumerate() { grid.entry(cell(*p)).or_default().push(i); }
        for (i, p) in pos.iter().enumerate() {
            let (cx, cy) = cell(*p);
            for dx in -1..=1 { for dy in -1..=1 {
                for &j in grid.get(&(cx + dx, cy + dy)).into_iter().flatten() {
                    if j == i { continue; }
                    let (vx, vy) = (p.0 - pos[j].0, p.1 - pos[j].1);
                    let d2 = (vx * vx + vy * vy).max(1e-6);
                    if d2 > reach * reach { continue; }
                    let f = k * k / d2;
                    disp[i].0 += vx * f; disp[i].1 += vy * f;
                }
            }}
        }
        for [a, b] in &edges {
            let (a, b) = (*a as usize, *b as usize);
            let (vx, vy) = (pos[a].0 - pos[b].0, pos[a].1 - pos[b].1);
            let d = (vx * vx + vy * vy).sqrt().max(1e-4);
            let f = d / k;
            disp[a].0 -= vx * f; disp[a].1 -= vy * f;
            disp[b].0 += vx * f; disp[b].1 += vy * f;
        }
        // Each node also leans toward the middle of its community, so communities read as clusters.
        let mut centre = HashMap::<u32, (f32, f32, f32)>::new();
        for (node, p) in graph.nodes.iter().zip(&pos) {
            let c = centre.entry(node.community.unwrap_or(u32::MAX)).or_default();
            c.0 += p.0; c.1 += p.1; c.2 += 1.0;
        }
        for ((node, p), d) in graph.nodes.iter().zip(&pos).zip(disp.iter_mut()) {
            let c = centre[&node.community.unwrap_or(u32::MAX)];
            d.0 += (c.0 / c.2 - p.0) / k * 0.6; d.1 += (c.1 / c.2 - p.1) / k * 0.6;
        }
        for (p, (dx, dy)) in pos.iter_mut().zip(disp) {
            // A weak pull to the centre keeps unconnected pieces on screen.
            let (dx, dy) = (dx - p.0 * 0.05 / k, dy - p.1 * 0.05 / k);
            let len = (dx * dx + dy * dy).sqrt().max(1e-9);
            let step = len.min(temp);
            p.0 += dx / len * step; p.1 += dy / len * step;
        }
        temp *= 0.985;
    }
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for p in &pos { x0 = x0.min(p.0); y0 = y0.min(p.1); x1 = x1.max(p.0); y1 = y1.max(p.1); }
    let span = (x1 - x0).max(y1 - y0).max(1e-6);
    let nodes = graph.nodes.iter().zip(pos).zip(degree).map(|((node, p), degree)| ViewNode {
        label: node.label.chars().take(120).collect(),
        file: node.source_file.as_deref().unwrap_or_default().chars().take(500).collect(),
        community: node.community.unwrap_or(0),
        x: (p.0 - x0) / span, y: (p.1 - y0) / span, degree,
    }).collect();
    (nodes, edges)
}

/// Nodes a search mentions by name: each word of three or more letters matched against node names.
fn hits(nodes: &[ViewNode], query: &str) -> Vec<u32> {
    const COMMON: &[&str] = &["the", "and", "for", "src", "with", "pub", "let", "fn", "rs", "tsx", "from", "que", "con", "los", "las", "del"];
    let terms: Vec<String> = query.split(|c: char| !(c.is_alphanumeric() || c == '_')).map(str::to_lowercase)
        .filter(|t| t.chars().count() >= 3 && !COMMON.contains(&t.as_str())).collect();
    if terms.is_empty() { return vec![]; }
    let mut found: Vec<u32> = nodes.iter().enumerate()
        .filter(|(_, n)| { let label = n.label.to_lowercase(); terms.iter().any(|t| label.contains(t.as_str())) })
        .map(|(i, _)| i as u32).collect();
    found.sort_by_key(|&i| std::cmp::Reverse(nodes[i as usize].degree));
    found.truncate(60);
    found
}

#[tauri::command]
pub async fn graph_view(app: AppHandle, project: String, queries: Vec<String>) -> Result<Option<GraphView>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let output = output_path(&app, &project_path(&project)?)?;
        let cache = LAYOUTS.get_or_init(Default::default);
        let cached = cache.lock().unwrap().get(&output).cloned();
        let (updated_at, nodes, edges) = match cached {
            // A graph rebuilt since then has a newer modification time and is laid out again.
            Some(layout) if std::fs::metadata(output.join("graph.json")).ok().and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok()).is_some_and(|t| t.as_millis() as u64 == layout.0) => layout,
            _ => {
                let Some((graph, modified)) = read_graph(&output)? else { return Ok(None) };
                let (nodes, edges) = layout(&graph);
                let layout = (modified, Arc::new(nodes), Arc::new(edges));
                cache.lock().unwrap().insert(output, layout.clone());
                layout
            }
        };
        let hits = queries.iter().take(500).map(|q| hits(&nodes, q)).collect();
        Ok(Some(GraphView { nodes, edges, hits, updated_at }))
    })
    .await
    .map_err(|e| e.to_string())?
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

    #[test]
    fn layout_fits_the_box_and_searches_light_up_named_nodes() {
        let graph: GraphFile = serde_json::from_str(r#"{
            "nodes":[{"id":"a","label":"tool_event()","community":0},{"id":"b","label":"AgentEvent","community":0},{"id":"c","label":"Turns","community":1}],
            "links":[{"source":"a","target":"b"},{"source":"a","target":"missing"}]
        }"#).unwrap();
        let (nodes, edges) = layout(&graph);
        assert_eq!(edges, vec![[0, 1]]);
        assert!(nodes.iter().all(|n| (0.0..=1.0).contains(&n.x) && (0.0..=1.0).contains(&n.y)));
        assert_eq!(hits(&nodes, r#"rg -n "tool_event" src"#), vec![0]);
        assert_eq!(hits(&nodes, "agentevent turns"), vec![1, 2]);
        assert!(hits(&nodes, "*.rs").is_empty());
    }
}
