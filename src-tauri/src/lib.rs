mod cli;
mod diff;
mod fs_ops;
mod git_ctx;

use cli::{parse_launch_context, LaunchContext, LaunchMode};
use diff::three_way::{compute_three_way_merge, MergeResult};
use diff::two_way::{compute_two_way_diff, DiffOptions, DiffResult};
use fs_ops::{read_file_payload, reveal_in_file_manager, write_file_content, FilePayload};
use git_ctx::{
    query_code_history_search, query_commit_details, query_commit_file_diff, query_file_git_info,
    query_file_history, query_git_file_at_ref, query_line_blame, query_selection_history,
    CodeHistorySearchRequest, CodeHistorySearchResult, CommitDetails, CommitFileDiff, FileGitInfo,
    FileHistoryRequest, FileHistoryResult, LineBlameInfo, SelectionHistoryRequest,
    SelectionHistoryResult,
};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, RunEvent, State};

struct AppState {
    launch_context: Mutex<LaunchContext>,
    merge_applied: AtomicBool,
}

async fn run_blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Background task failed: {}", e))?
}

async fn run_blocking_infallible<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Background task failed: {}", e))
}

#[tauri::command]
fn get_launch_context(state: State<AppState>) -> LaunchContext {
    state.launch_context.lock().unwrap().clone()
}

#[tauri::command]
async fn read_file(path: String) -> Result<FilePayload, String> {
    run_blocking(move || read_file_payload(&path)).await
}

#[tauri::command]
async fn save_file(
    path: String,
    content: String,
    line_ending: String,
    encoding: String,
) -> Result<u64, String> {
    run_blocking(move || write_file_content(&path, &content, &line_ending, &encoding)).await
}

#[tauri::command]
async fn compute_diff(
    left: String,
    right: String,
    options: DiffOptions,
) -> Result<DiffResult, String> {
    run_blocking_infallible(move || compute_two_way_diff(&left, &right, &options)).await
}

#[tauri::command]
async fn compute_merge(
    local: String,
    base: String,
    remote: String,
    options: DiffOptions,
) -> Result<MergeResult, String> {
    run_blocking_infallible(move || compute_three_way_merge(&local, &base, &remote, &options)).await
}

#[tauri::command]
fn exit_app(app: AppHandle, state: State<AppState>, code: i32, applied: bool) {
    state.merge_applied.store(applied, Ordering::SeqCst);
    app.exit(code);
}

#[tauri::command]
async fn reveal_in_folder(path: String) -> Result<(), String> {
    run_blocking(move || reveal_in_file_manager(&path)).await
}

#[tauri::command]
async fn get_selection_history(
    request: SelectionHistoryRequest,
) -> Result<SelectionHistoryResult, String> {
    run_blocking(move || query_selection_history(request)).await
}

#[tauri::command]
async fn get_commit_details(
    repo_root: String,
    commit_hash: String,
) -> Result<CommitDetails, String> {
    run_blocking(move || query_commit_details(repo_root, commit_hash)).await
}

#[tauri::command]
async fn get_commit_file_diff(
    repo_root: String,
    commit_hash: String,
    path: String,
    old_path: Option<String>,
    status: String,
) -> Result<CommitFileDiff, String> {
    run_blocking(move || query_commit_file_diff(repo_root, commit_hash, path, old_path, status))
        .await
}

#[tauri::command]
async fn search_code_history(
    request: CodeHistorySearchRequest,
) -> Result<CodeHistorySearchResult, String> {
    run_blocking(move || query_code_history_search(request)).await
}

#[tauri::command]
async fn get_file_history(request: FileHistoryRequest) -> Result<FileHistoryResult, String> {
    run_blocking(move || query_file_history(request)).await
}

#[tauri::command]
async fn get_file_git_info(file_path: String) -> Result<FileGitInfo, String> {
    run_blocking(move || query_file_git_info(file_path)).await
}

#[tauri::command]
async fn get_git_file_at_ref(
    repo_root: String,
    git_ref: String,
    rel_path: String,
) -> Result<String, String> {
    run_blocking(move || query_git_file_at_ref(repo_root, git_ref, rel_path)).await
}

#[tauri::command]
async fn get_line_blame(
    repo_root: String,
    rel_path: String,
    git_ref: Option<String>,
    line: usize,
    current_content: Option<String>,
) -> Result<Option<LineBlameInfo>, String> {
    run_blocking(move || query_line_blame(repo_root, rel_path, git_ref, line, current_content))
        .await
}

#[tauri::command]
fn get_executable_path() -> String {
    std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "nice-diff".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut launch_context = match parse_launch_context() {
        Ok(ctx) => ctx,
        Err(err) => {
            eprintln!("{}", err);
            std::process::exit(2);
        }
    };
    git_ctx::enrich_launch_context(&mut launch_context);

    let is_cli_merge =
        matches!(launch_context.mode, LaunchMode::ThreeWay) && launch_context.invoked_from_cli;

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            launch_context: Mutex::new(launch_context),
            merge_applied: AtomicBool::new(false),
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_context,
            read_file,
            save_file,
            compute_diff,
            compute_merge,
            exit_app,
            reveal_in_folder,
            get_selection_history,
            get_file_history,
            get_commit_details,
            get_commit_file_diff,
            search_code_history,
            get_file_git_info,
            get_git_file_at_ref,
            get_line_blame,
            get_executable_path
        ])
        .build(tauri::generate_context!())
        .expect("error while building Nice Diff");

    app.run(move |app_handle, event| {
        if let RunEvent::Exit = event {
            if is_cli_merge {
                let state = app_handle.state::<AppState>();
                if !state.merge_applied.load(Ordering::SeqCst) {
                    // Signal abort/unresolved to `git mergetool` (trustExitCode = true)
                    std::process::exit(1);
                }
            }
        }
    });
}
