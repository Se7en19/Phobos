mod providers;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            providers::detect_providers,
            providers::git_branch,
            providers::local_user
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Phobos");
}
