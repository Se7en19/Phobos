mod agent;
mod context;
mod command_acp;
mod attachments;
mod claude_input;
mod checkpoint;
mod editor;
mod facts;
mod graph;
mod search;
mod hooks;
mod loop_guard;
mod mcp;
mod personal_skills;
mod plugins;
mod providers;
mod publish;
mod terminal;
mod usage;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(agent::Turns::default())
        .manage(std::sync::Arc::new(terminal::Terminals::default()))
        .manage(graph::GraphTasks::default())
        .setup(|app| {
            providers::set_data_dir(app.path().app_data_dir()?);
            let _ = personal_skills::seed_bundled(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            providers::detect_providers,
            attachments::save_image,
            attachments::read_image,
            attachments::open_pdf,
            providers::list_models,
            usage::provider_usage,
            providers::git_branch,
            providers::git_branches,
            providers::git_checkout,
            publish::git_commit_push,
            providers::local_user,
            providers::app_info,
            providers::open_app_folder,
            agent::start_turn,
            agent::steer_turn,
            agent::stop_turn,
            agent::project_config,
            mcp::validate_personal_mcp,
            mcp::personal_defaults,
            personal_skills::import_personal_skill,
            personal_skills::list_personal_skills,
            personal_skills::set_personal_skill,
            editor::editor_list,
            editor::editor_search,
            editor::editor_read,
            editor::editor_save,
            editor::editor_open_rules,
            editor::editor_claude_rules,
            editor::editor_export_rules,
            editor::editor_open_skill,
            editor::editor_read_skill,
            editor::editor_open_mcp,
            editor::editor_read_claude_mcp,
            editor::editor_open_hooks,
            editor::editor_claude_hooks,
            editor::editor_open_plugins,
            editor::editor_claude_plugins,
            graph::graph_status,
            graph::graph_refresh,
            graph::graph_view,
            facts::facts_list,
            facts::facts_forget,
            terminal::terminal_shells,
            terminal::terminal_start,
            terminal::terminal_read,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_close
        ])
        .build(tauri::generate_context!())
        .expect("error al iniciar Phobos")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<agent::Turns>().shutdown();
            }
        });
}
