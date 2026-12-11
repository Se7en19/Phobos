mod spike;

#[tauri::command]
fn ping() -> String {
    "phobos".into()
}

pub fn run() {
    spike::mark_start();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            ping,
            spike::spike_enabled,
            spike::startup_epoch_ms,
            spike::memory_mb,
            spike::pty_flood,
            spike::spike_report
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Phobos");
}
