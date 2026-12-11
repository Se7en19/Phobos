mod agent;
mod providers;


pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(agent::Turns::default())
        .invoke_handler(tauri::generate_handler![
            providers::detect_providers,
            providers::git_branch,
            providers::local_user,
            agent::start_turn,
            agent::stop_turn,
            agent::project_config
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Phobos");
}
