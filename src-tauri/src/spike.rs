//! Soporte Rust del spike de rendimiento (desechable). Ver docs/superpowers/plans.
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::Read;
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

static START_MS: OnceLock<u64> = OnceLock::new();

pub fn mark_start() {
    START_MS.get_or_init(|| SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64);
}

/// Suma las líneas `VmRSS` (kB) de varios textos de /proc/<pid>/status.
pub fn sum_rss_kb(status_texts: &[&str]) -> u64 {
    status_texts
        .iter()
        .filter_map(|t| t.lines().find(|l| l.starts_with("VmRSS:")))
        .filter_map(|l| l.split_whitespace().nth(1)?.parse::<u64>().ok())
        .sum()
}

fn ppid(status: &str) -> Option<u32> {
    status.lines().find(|l| l.starts_with("PPid:"))?.split_whitespace().nth(1)?.parse().ok()
}

// ponytail: recorre todo /proc; suficiente para un spike, no para polling frecuente
fn descendants_status(root: u32) -> Vec<String> {
    let all: Vec<(u32, String)> = std::fs::read_dir("/proc")
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let pid: u32 = e.file_name().to_str()?.parse().ok()?;
            Some((pid, std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?))
        })
        .collect();
    let mut keep = vec![root];
    loop {
        let before = keep.len();
        for (pid, st) in &all {
            if !keep.contains(pid) && ppid(st).is_some_and(|p| keep.contains(&p)) {
                keep.push(*pid);
            }
        }
        if keep.len() == before {
            break;
        }
    }
    all.into_iter().filter(|(p, _)| keep.contains(p)).map(|(_, s)| s).collect()
}

#[tauri::command]
pub fn spike_enabled() -> bool {
    std::env::var("PHOBOS_SPIKE").as_deref() == Ok("1")
}

#[tauri::command]
pub fn startup_epoch_ms() -> u64 {
    *START_MS.get().unwrap_or(&0)
}

#[tauri::command]
pub fn memory_mb() -> f64 {
    let texts = descendants_status(std::process::id());
    let refs: Vec<&str> = texts.iter().map(String::as_str).collect();
    sum_rss_kb(&refs) as f64 / 1024.0
}

/// Genera ~`bytes` de salida por un PTY y la emite como eventos `pty-data` agrupados.
#[tauri::command]
pub async fn pty_flood(app: AppHandle, bytes: u64) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pair = native_pty_system()
            .openpty(PtySize { rows: 40, cols: 120, pixel_width: 0, pixel_height: 0 })
            .map_err(|e| e.to_string())?;
        let mut cmd = CommandBuilder::new("sh");
        // base64 expande 4/3 y parte líneas cada 120 columnas
        cmd.args(["-c", &format!("head -c {} /dev/urandom | base64 -w 120", bytes * 3 / 4)]);
        let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let (mut buf, mut pending, mut total) = ([0u8; 16384], Vec::<u8>::new(), 0u64);
        let mut last = Instant::now();
        loop {
            let n = match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            total += n as u64;
            pending.extend_from_slice(&buf[..n]);
            if pending.len() >= 65536 || last.elapsed() >= Duration::from_millis(8) {
                let _ = app.emit("pty-data", String::from_utf8_lossy(&pending).into_owned());
                pending.clear();
                last = Instant::now();
            }
        }
        if !pending.is_empty() {
            let _ = app.emit("pty-data", String::from_utf8_lossy(&pending).into_owned());
        }
        let _ = child.wait();
        Ok(total)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Escribe el reporte y cierra la app. Ruta: $PHOBOS_SPIKE_OUT o ./spike-results.json.
#[tauri::command]
pub fn spike_report(app: AppHandle, json: String) -> Result<(), String> {
    let path = std::env::var("PHOBOS_SPIKE_OUT").unwrap_or_else(|_| "spike-results.json".into());
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sum_rss_kb_adds_vmrss_lines() {
        let a = "Name:\tx\nVmRSS:\t  1000 kB\n";
        let b = "VmRSS:    2500 kB\nThreads: 1\n";
        assert_eq!(sum_rss_kb(&[a, b]), 3500);
        assert_eq!(sum_rss_kb(&["Name:\tx\n"]), 0);
    }
}
