use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    mpsc, Arc, Mutex,
};
use std::time::Duration;
use tauri::{ipc::Response, State};

const CHUNK: usize = 16 * 1024;
const OUTPUT_WINDOW: usize = 4;

struct Session {
    master: Mutex<Box<dyn MasterPty + Send>>,
    input: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn Child + Send + Sync>>,
    output: Mutex<mpsc::Receiver<Vec<u8>>>,
}

impl Session {
    fn open(project: &Path, shell: &Path, size: PtySize, args: &[&str], env: Option<(&str, PathBuf)>) -> Result<Self, String> {
        if !project.is_absolute() || !project.is_dir() {
            return Err("Choose a project folder first".into());
        }
        let pair = native_pty_system()
            .openpty(size)
            .map_err(|e| e.to_string())?;
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let input = pair.master.take_writer().map_err(|e| e.to_string())?;
        let mut command = CommandBuilder::new(shell);
        command.cwd(project);
        command.args(args);
        if let Some((var, dir)) = env {
            // Phobos's own folder for the CLI; the personal plugin list would point back at ~/.claude.
            command.env(var, dir);
            command.env_remove("CLAUDE_CODE_PLUGIN_DIRS");
        }
        command.env("TERM", "xterm-256color");
        let child = pair
            .slave
            .spawn_command(command)
            .map_err(|e| e.to_string())?;
        drop(pair.slave);

        // A slow renderer stops reading the PTY after four chunks instead of growing a queue.
        let (send, output) = mpsc::sync_channel(OUTPUT_WINDOW);
        std::thread::spawn(move || {
            let mut buf = [0; CHUNK];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let mut frame = Vec::with_capacity(n + 1);
                        frame.push(1);
                        frame.extend_from_slice(&buf[..n]);
                        if send.send(frame).is_err() {
                            break;
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
        });
        Ok(Self {
            master: Mutex::new(pair.master),
            input: Mutex::new(input),
            child: Mutex::new(child),
            output: Mutex::new(output),
        })
    }

    fn read(&self) -> Vec<u8> {
        let output = self.output.lock().unwrap();
        match output.recv_timeout(Duration::from_millis(500)) {
            Ok(mut data) => {
                for _ in 1..OUTPUT_WINDOW {
                    let Ok(next) = output.try_recv() else { break };
                    data.extend_from_slice(&next[1..]);
                }
                data
            }
            Err(mpsc::RecvTimeoutError::Timeout) => vec![0],
            Err(mpsc::RecvTimeoutError::Disconnected) => vec![],
        }
    }

    fn write(&self, data: &str) -> Result<(), String> {
        if data.len() > CHUNK {
            return Err("Terminal input exceeds 16 KiB".into());
        }
        self.input
            .lock()
            .unwrap()
            .write_all(data.as_bytes())
            .map_err(|e| e.to_string())
    }

    fn close(&self) {
        let mut child = self.child.lock().unwrap();
        if matches!(child.try_wait(), Ok(None)) {
            let _ = child.kill();
        }
        let _ = child.wait();
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.close();
    }
}

#[derive(Default)]
pub struct Terminals {
    next: AtomicU64,
    sessions: Mutex<HashMap<u64, Arc<Session>>>,
}

impl Terminals {
    fn get(&self, id: u64) -> Result<Arc<Session>, String> {
        self.sessions
            .lock()
            .unwrap()
            .get(&id)
            .cloned()
            .ok_or_else(|| "The terminal is closed".into())
    }
}

fn dimensions(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.clamp(1, 500),
        cols: cols.clamp(2, 500),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Shells instalados según /etc/shells (rutas absolutas existentes).
fn installed_shells() -> Vec<String> {
    std::fs::read_to_string("/etc/shells").unwrap_or_default().lines()
        .map(str::trim).filter(|l| l.starts_with('/') && Path::new(l).is_file()).map(String::from).collect()
}

#[tauri::command]
pub fn terminal_shells() -> Vec<String> {
    installed_shells()
}

#[tauri::command]
pub async fn terminal_start(
    terminals: State<'_, Arc<Terminals>>,
    project: String,
    cols: u16,
    rows: u16,
    shell: Option<String>,
    doctor: Option<bool>,
    login: Option<crate::providers::ProviderId>,
) -> Result<u64, String> {
    let terminals = Arc::clone(&terminals);
    tauri::async_runtime::spawn_blocking(move || {
        let mut sessions = terminals.sessions.lock().unwrap();
        if sessions.len() >= 4 {
            return Err("Close an existing terminal before opening another".into());
        }
        // Solo shells de /etc/shells; cualquier otro valor cae al SHELL del sistema.
        let shell = shell.filter(|s| installed_shells().contains(s)).map(Into::into)
            .or_else(|| std::env::var_os("SHELL").filter(|s| Path::new(s).is_absolute()))
            .unwrap_or_else(|| "/bin/sh".into());
        // The doctor and the sign-in run a CLI directly, outside the unreviewed workspace.
        let home = || std::env::var("HOME").map_err(|_| "Missing home directory".to_string());
        let (project, shell, args, env): (String, std::ffi::OsString, &[&str], _) = if let Some(id) = login {
            let (bin, args, env) = crate::providers::login_command(id)?;
            (home()?, bin.into_os_string(), args, env)
        } else if doctor.unwrap_or(false) {
            let exe = crate::providers::ProviderId::Claude.binary().ok_or("Claude Code is not installed")?;
            (home()?, exe.into_os_string(), &["/doctor"], None)
        } else { (project, shell, &[], None) };
        let session = Session::open(
            Path::new(&project),
            Path::new(&shell),
            dimensions(cols, rows), args, env,
        )?;
        let id = terminals.next.fetch_add(1, Ordering::Relaxed);
        sessions.insert(id, Arc::new(session));
        Ok(id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminal_read(
    terminals: State<'_, Arc<Terminals>>,
    id: u64,
) -> Result<Response, String> {
    let session = terminals.get(id)?;
    tauri::async_runtime::spawn_blocking(move || Response::new(session.read()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn terminal_write(
    terminals: State<'_, Arc<Terminals>>,
    id: u64,
    data: String,
) -> Result<(), String> {
    let session = terminals.get(id)?;
    tauri::async_runtime::spawn_blocking(move || session.write(&data))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn terminal_resize(
    terminals: State<'_, Arc<Terminals>>,
    id: u64,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    terminals
        .get(id)?
        .master
        .lock()
        .unwrap()
        .resize(dimensions(cols, rows))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn terminal_close(terminals: State<'_, Arc<Terminals>>, id: u64) -> Result<(), String> {
    let session = terminals.sessions.lock().unwrap().remove(&id);
    if let Some(session) = session {
        tauri::async_runtime::spawn_blocking(move || session.close())
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn doctor_launches_the_interactive_slash_command() {
        let dir = std::env::current_dir().unwrap();
        let session = Session::open(&dir,Path::new("/bin/echo"),dimensions(80,24),&["/doctor"],None).unwrap();
        let frame = session.read();
        assert!(String::from_utf8_lossy(&frame).contains("/doctor"));
    }

    #[test]
    fn sign_in_points_the_cli_at_phobos_folder() {
        let dir = std::env::current_dir().unwrap();
        let session = Session::open(&dir, Path::new("/bin/sh"), dimensions(80, 24),
            &["-c", "echo \"home=$CLAUDE_CONFIG_DIR plugins=${CLAUDE_CODE_PLUGIN_DIRS:-none}\""],
            Some(("CLAUDE_CONFIG_DIR", PathBuf::from("/phobos/claude")))).unwrap();
        let frame = session.read();
        assert!(String::from_utf8_lossy(&frame).contains("home=/phobos/claude plugins=none"));
    }

    #[test]
    fn terminal_shell_reads_input_and_returns_output_from_project() {
        let dir = std::env::current_dir().unwrap();
        let session = Session::open(&dir, Path::new("/bin/sh"), dimensions(80, 24), &[], None).unwrap();
        session
            .write(
                "head -c 131072 /dev/zero | tr '\\000' x; printf 'PHOBOS:%s\\n' \"$PWD\"; exit\n",
            )
            .unwrap();
        let mut text = Vec::new();
        for _ in 0..128 {
            let frame = session.read();
            if frame.is_empty() {
                break;
            }
            assert!(frame.len() <= CHUNK * OUTPUT_WINDOW + 1);
            if frame[0] == 1 {
                text.extend_from_slice(&frame[1..]);
            }
        }
        assert!(text.iter().filter(|&&b| b == b'x').count() >= 131072);
        assert!(String::from_utf8_lossy(&text).contains(&format!("PHOBOS:{}", dir.display())));
    }
}
