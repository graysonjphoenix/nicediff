use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};

use crate::cli::{LaunchContext, LaunchMode};
use crate::diff::two_way::{compute_two_way_diff, DiffOptions, HighlightPolicy};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionHistoryRequest {
    pub file_path: String,
    pub repo_root: Option<String>,
    pub rel_path: Option<String>,
    pub git_ref: Option<String>,
    pub start_line: usize,
    pub end_line: usize,
    pub current_content: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SelectionHistoryEntry {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub date_iso: String,
    pub relative_date: String,
    pub subject: String,
    pub body: String,
    pub old_snippet: String,
    pub new_snippet: String,
    pub raw_patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionHistoryResult {
    pub repo_root: String,
    pub rel_path: String,
    pub git_ref: String,
    pub start_line: usize,
    pub end_line: usize,
    pub mapped_start_line: usize,
    pub mapped_end_line: usize,
    pub line_mapping_note: Option<String>,
    pub entries: Vec<SelectionHistoryEntry>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeHistorySearchRequest {
    pub file_path: Option<String>,
    pub repo_root: Option<String>,
    pub rel_path: Option<String>,
    pub git_ref: Option<String>,
    pub query: String,
    pub scope: String, // "file" | "repo"
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeHistorySearchResult {
    pub repo_root: String,
    pub rel_path: Option<String>,
    pub git_ref: String,
    pub query: String,
    pub scope: String,
    pub entries: Vec<SelectionHistoryEntry>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryRequest {
    pub file_path: String,
    pub repo_root: Option<String>,
    pub rel_path: Option<String>,
    pub git_ref: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryEntry {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub date_iso: String,
    pub relative_date: String,
    pub subject: String,
    pub body: String,
    pub status: String,
    pub path_at_commit: String,
    pub old_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryResult {
    pub repo_root: String,
    pub rel_path: String,
    pub git_ref: String,
    pub entries: Vec<FileHistoryEntry>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileGitInfo {
    pub repo_root: String,
    pub rel_path: String,
    pub current_branch: Option<String>,
    pub branches: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineBlameInfo {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub date_iso: String,
    pub summary: String,
    pub mapped_line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileChange {
    pub status: String,
    pub path: String,
    pub old_path: Option<String>,
    pub additions: Option<usize>,
    pub deletions: Option<usize>,
    pub is_binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetails {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub author_email: String,
    pub date_iso: String,
    pub relative_date: String,
    pub subject: String,
    pub body: String,
    pub parents: Vec<String>,
    pub files: Vec<CommitFileChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub old_content: String,
    pub new_content: String,
    pub raw_patch: String,
    pub is_binary: bool,
}

fn is_git_temp_path(path: &str) -> bool {
    let lower = path.to_lowercase();
    if lower.contains("git-blob-")
        || lower.contains("_local_")
        || lower.contains("_remote_")
        || lower.contains("_base_")
    {
        return true;
    }
    if let Ok(tmp) = std::env::temp_dir().canonicalize() {
        let tmp_str = tmp.to_string_lossy();
        if path.starts_with(tmp_str.as_ref()) {
            return true;
        }
    }
    let raw_tmp = std::env::temp_dir();
    let raw_tmp_str = raw_tmp.to_string_lossy();
    path.starts_with(raw_tmp_str.as_ref())
}

/// Builds a `git` Command configured to suppress console window flashes on Windows.
fn git_command(cwd: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.current_dir(cwd);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn run_git(cwd: &Path, args: &[&str]) -> Option<String> {
    let out = git_command(cwd).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn find_repo_root(
    left_path: Option<&str>,
    right_path: Option<&str>,
    output_path: Option<&str>,
) -> Option<std::path::PathBuf> {
    // Prefer a non-temp file's parent directory, otherwise current_dir
    let candidates = [output_path, right_path, left_path];
    for c in candidates.into_iter().flatten() {
        if is_git_temp_path(c) {
            continue;
        }
        let p = Path::new(c);
        let dir = if p.is_dir() { p } else { p.parent()? };
        if let Some(root) = run_git(dir, &["rev-parse", "--show-toplevel"]) {
            return Some(std::path::PathBuf::from(root));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if let Some(root) = run_git(&cwd, &["rev-parse", "--show-toplevel"]) {
            return Some(std::path::PathBuf::from(root));
        }
    }
    None
}

fn repo_relative_path(repo_root: &Path, file_path: &str) -> Option<String> {
    let canonical_root = repo_root
        .canonicalize()
        .unwrap_or_else(|_| repo_root.to_path_buf());
    let p = Path::new(file_path);
    let canonical_file = p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    canonical_file
        .strip_prefix(&canonical_root)
        .ok()
        .map(|rel| rel.to_string_lossy().replace('\\', "/"))
}

fn get_current_branch(repo_root: &Path) -> Option<String> {
    if let Some(branch) = run_git(repo_root, &["rev-parse", "--abbrev-ref", "HEAD"]) {
        if branch != "HEAD" {
            return Some(branch);
        }
    }
    run_git(repo_root, &["rev-parse", "--short", "HEAD"])
}

fn get_merge_incoming_branch(repo_root: &Path) -> Option<String> {
    // 1. Check .git/MERGE_MSG (e.g. "Merge branch 'feature' into master")
    if let Some(git_dir) = run_git(repo_root, &["rev-parse", "--git-dir"]) {
        let gd = if Path::new(&git_dir).is_absolute() {
            std::path::PathBuf::from(git_dir)
        } else {
            repo_root.join(git_dir)
        };
        if let Ok(msg) = std::fs::read_to_string(gd.join("MERGE_MSG")) {
            if let Some(first_line) = msg.lines().next() {
                if let Some(name) = extract_quoted_branch_name(first_line) {
                    return Some(name);
                }
            }
        }
    }
    // 2. Fallback to git name-rev MERGE_HEAD
    if let Some(rev) = run_git(
        repo_root,
        &["name-rev", "--name-only", "--exclude=tags/*", "MERGE_HEAD"],
    ) {
        let cleaned = rev
            .strip_prefix("remotes/origin/")
            .or_else(|| rev.strip_prefix("remotes/"))
            .unwrap_or(&rev)
            .to_string();
        if !cleaned.is_empty() && cleaned != "undefined" {
            return Some(cleaned);
        }
    }
    None
}

fn extract_quoted_branch_name(line: &str) -> Option<String> {
    let start = line.find('\'')?;
    let rest = &line[start + 1..];
    let end = rest.find('\'')?;
    let name = rest[..end].trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

/// Parses refs from an ancestor `git ... difftool ...` command line string.
/// Returns `(Option<left_ref>, Option<right_ref>, is_cached)`.
pub fn parse_difftool_cmdline(cmdline: &str) -> Option<(Option<String>, Option<String>, bool)> {
    let tokens: Vec<&str> = cmdline.split_whitespace().collect();
    let difftool_idx = tokens
        .iter()
        .position(|t| *t == "difftool" || t.ends_with("/git-difftool"))?;

    let mut is_cached = false;
    let mut refs: Vec<String> = Vec::new();
    let mut skip_next = false;

    for tok in &tokens[difftool_idx + 1..] {
        if skip_next {
            skip_next = false;
            continue;
        }
        if *tok == "--" {
            break;
        }
        if *tok == "--cached" || *tok == "--staged" {
            is_cached = true;
            continue;
        }
        if matches!(
            *tok,
            "-t" | "--tool" | "-x" | "--extcmd" | "-U" | "--unified"
        ) {
            skip_next = true;
            continue;
        }
        if tok.starts_with('-') {
            continue;
        }
        refs.push((*tok).to_string());
    }

    match refs.len() {
        0 => Some((None, None, is_cached)),
        1 => {
            let r = &refs[0];
            if let Some((a, b)) = r.split_once("...") {
                Some((
                    if a.is_empty() {
                        None
                    } else {
                        Some(a.to_string())
                    },
                    if b.is_empty() {
                        None
                    } else {
                        Some(b.to_string())
                    },
                    is_cached,
                ))
            } else if let Some((a, b)) = r.split_once("..") {
                Some((
                    if a.is_empty() {
                        None
                    } else {
                        Some(a.to_string())
                    },
                    if b.is_empty() {
                        None
                    } else {
                        Some(b.to_string())
                    },
                    is_cached,
                ))
            } else {
                Some((Some(r.clone()), None, is_cached))
            }
        }
        _ => Some((Some(refs[0].clone()), Some(refs[1].clone()), is_cached)),
    }
}

#[cfg(unix)]
fn find_ancestor_difftool_cmdline() -> Option<String> {
    let mut pid = std::process::id();
    for _ in 0..8 {
        let out = Command::new("ps")
            .args(["-o", "ppid=,args=", "-p", &pid.to_string()])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let line = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let mut parts = line.splitn(2, char::is_whitespace);
        let ppid_str = parts.next()?.trim();
        let args = parts.next().unwrap_or("").trim();

        if args.contains("difftool")
            && !args.contains("git-difftool--helper")
            && !args.contains("nice-diff")
        {
            return Some(args.to_string());
        }

        let next_pid: u32 = ppid_str.parse().ok()?;
        if next_pid <= 1 || next_pid == pid {
            break;
        }
        pid = next_pid;
    }
    None
}

#[cfg(not(unix))]
fn find_ancestor_difftool_cmdline() -> Option<String> {
    None
}

/// Pure-Git fallback: hash the temp blob and find which branch's `<branch>:<rel_path>` matches it
/// using a single batched `git cat-file --batch-check` call (avoids spawning dozens of git.exe processes on Windows).
fn detect_branch_by_blob_hash(repo_root: &Path, temp_file: &str, rel_path: &str) -> Option<String> {
    let blob_hash = run_git(repo_root, &["hash-object", temp_file])?;

    let mut candidates: Vec<(String, String)> = Vec::new();
    let head_label = get_current_branch(repo_root)
        .map(|b| format!("{} (HEAD)", b))
        .unwrap_or_else(|| "HEAD".to_string());
    candidates.push((format!("HEAD:{}", rel_path), head_label));

    if let Some(refs_out) = run_git(
        repo_root,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)",
            "refs/heads",
            "refs/remotes",
        ],
    ) {
        for branch in refs_out.lines().take(80) {
            let trimmed = branch.trim();
            if !trimmed.is_empty() {
                candidates.push((format!("{}:{}", trimmed, rel_path), trimmed.to_string()));
            }
        }
    }

    let mut child = git_command(repo_root)
        .args(["cat-file", "--batch-check"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    if let Some(mut stdin) = child.stdin.take() {
        for (spec, _) in &candidates {
            let _ = writeln!(stdin, "{}", spec);
        }
    }

    let out = child.wait_with_output().ok()?;
    if !out.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    for (line, (_, label)) in stdout.lines().zip(candidates.iter()) {
        // Output line is either "<sha> blob <size>" or "<spec> missing"
        if let Some(sha) = line.split_whitespace().next() {
            if sha == blob_hash {
                return Some(label.clone());
            }
        }
    }
    None
}

pub fn enrich_launch_context(ctx: &mut LaunchContext) {
    if !ctx.invoked_from_cli {
        return;
    }

    let left_ref = ctx.left_path.as_deref();
    let right_ref = ctx.right_path.as_deref();
    let out_ref = ctx.output_path.as_deref();

    let left_is_temp = left_ref.is_some_and(is_git_temp_path);
    let right_is_temp = right_ref.is_some_and(is_git_temp_path);
    let from_git_env =
        std::env::var_os("GIT_DIR").is_some() || std::env::var_os("GIT_EXTERNAL_DIFF").is_some();

    if !left_is_temp
        && !right_is_temp
        && !from_git_env
        && !matches!(ctx.mode, LaunchMode::ThreeWay | LaunchMode::History)
    {
        return;
    }

    let Some(repo_root) = find_repo_root(left_ref, right_ref, out_ref) else {
        return;
    };
    ctx.repo_root = Some(repo_root.to_string_lossy().to_string());
    let current_branch = get_current_branch(&repo_root);

    match ctx.mode {
        LaunchMode::ThreeWay => {
            let rel_path = out_ref.and_then(|p| repo_relative_path(&repo_root, p));
            let incoming = get_merge_incoming_branch(&repo_root);

            ctx.left_git_ref = Some("HEAD".to_string());
            ctx.right_git_ref =
                if run_git(&repo_root, &["rev-parse", "--verify", "MERGE_HEAD"]).is_some() {
                    Some("MERGE_HEAD".to_string())
                } else {
                    incoming.clone().or_else(|| Some("HEAD".to_string()))
                };

            if ctx.left_branch.is_none() {
                ctx.left_branch = current_branch
                    .clone()
                    .map(|b| format!("{} (Local)", b))
                    .or_else(|| Some("Local".to_string()));
            }
            if ctx.right_branch.is_none() {
                ctx.right_branch = incoming
                    .map(|b| format!("{} (Remote)", b))
                    .or_else(|| Some("Remote".to_string()));
            }
            if let Some(ref rel) = rel_path {
                if ctx.left_display_path.is_none() {
                    ctx.left_display_path = Some(rel.clone());
                }
                if ctx.right_display_path.is_none() {
                    ctx.right_display_path = Some(rel.clone());
                }
                let abs = repo_root.join(rel).to_string_lossy().to_string();
                if ctx.left_reveal_path.is_none() {
                    ctx.left_reveal_path = Some(abs.clone());
                }
                if ctx.right_reveal_path.is_none() {
                    ctx.right_reveal_path = Some(abs);
                }
            }
        }
        LaunchMode::TwoWay => {
            // Determine clean repo-relative path from non-temp side (or $MERGED env)
            let rel_path = right_ref
                .filter(|p| !is_git_temp_path(p))
                .and_then(|p| repo_relative_path(&repo_root, p))
                .or_else(|| {
                    left_ref
                        .filter(|p| !is_git_temp_path(p))
                        .and_then(|p| repo_relative_path(&repo_root, p))
                })
                .or_else(|| std::env::var("MERGED").ok().filter(|s| !s.is_empty()));

            let parsed_cmd =
                find_ancestor_difftool_cmdline().and_then(|cmd| parse_difftool_cmdline(&cmd));

            let (mut left_label, mut right_label, mut left_git_ref, mut right_git_ref) =
                match parsed_cmd {
                    Some((Some(l_ref), Some(r_ref), _)) => (
                        Some(l_ref.clone()),
                        Some(r_ref.clone()),
                        Some(l_ref),
                        Some(r_ref),
                    ),
                    Some((Some(l_ref), None, is_cached)) => {
                        let r = if is_cached {
                            current_branch
                                .clone()
                                .map(|b| format!("{} (Staged)", b))
                                .or_else(|| Some("Staged".to_string()))
                        } else if right_is_temp {
                            current_branch.clone()
                        } else {
                            current_branch
                                .clone()
                                .map(|b| format!("{} (Working Tree)", b))
                                .or_else(|| Some("Working Tree".to_string()))
                        };
                        (
                            Some(l_ref.clone()),
                            r,
                            Some(l_ref),
                            Some("HEAD".to_string()),
                        )
                    }
                    Some((None, None, is_cached)) => {
                        let l = current_branch
                            .clone()
                            .map(|b| format!("{} (HEAD)", b))
                            .or_else(|| Some("HEAD".to_string()));
                        let r = if is_cached {
                            current_branch
                                .clone()
                                .map(|b| format!("{} (Staged)", b))
                                .or_else(|| Some("Staged".to_string()))
                        } else {
                            current_branch
                                .clone()
                                .map(|b| format!("{} (Working Tree)", b))
                                .or_else(|| Some("Working Tree".to_string()))
                        };
                        (l, r, Some("HEAD".to_string()), Some("HEAD".to_string()))
                    }
                    _ => (None, None, None, None),
                };

            // Fallback via Git blob SHA matching (works even without `ps`, e.g. Windows)
            if left_label.is_none() && left_is_temp {
                if let (Some(lp), Some(rel)) = (left_ref, rel_path.as_deref()) {
                    if let Some(detected) = detect_branch_by_blob_hash(&repo_root, lp, rel) {
                        let ref_token = detected
                            .strip_suffix(" (HEAD)")
                            .unwrap_or(&detected)
                            .to_string();
                        left_git_ref = Some(ref_token);
                        left_label = Some(detected);
                    }
                }
            }
            if right_label.is_none() {
                if right_is_temp {
                    if let (Some(rp), Some(rel)) = (right_ref, rel_path.as_deref()) {
                        if let Some(detected) = detect_branch_by_blob_hash(&repo_root, rp, rel) {
                            let ref_token = detected
                                .strip_suffix(" (HEAD)")
                                .unwrap_or(&detected)
                                .to_string();
                            right_git_ref = Some(ref_token);
                            right_label = Some(detected);
                        }
                    }
                } else if left_is_temp || from_git_env {
                    right_label = current_branch
                        .clone()
                        .map(|b| format!("{} (Working Tree)", b));
                    right_git_ref = Some("HEAD".to_string());
                }
            }

            if ctx.left_branch.is_none() {
                ctx.left_branch = left_label;
            }
            if ctx.right_branch.is_none() {
                ctx.right_branch = right_label;
            }
            if ctx.left_git_ref.is_none() {
                ctx.left_git_ref = left_git_ref.or_else(|| Some("HEAD".to_string()));
            }
            if ctx.right_git_ref.is_none() {
                ctx.right_git_ref = right_git_ref.or_else(|| Some("HEAD".to_string()));
            }

            if let Some(ref rel) = rel_path {
                let abs = repo_root.join(rel).to_string_lossy().to_string();
                if left_is_temp || from_git_env {
                    ctx.left_display_path = Some(rel.clone());
                    ctx.left_reveal_path = Some(abs.clone());
                }
                if right_is_temp || from_git_env {
                    ctx.right_display_path = Some(rel.clone());
                    ctx.right_reveal_path = Some(abs);
                }
            }
        }
        LaunchMode::History => {
            let rel_path = left_ref.and_then(|p| repo_relative_path(&repo_root, p));
            if ctx.left_git_ref.is_none() {
                ctx.left_git_ref = Some("HEAD".to_string());
            }
            if ctx.left_branch.is_none() {
                ctx.left_branch = current_branch.clone().or_else(|| ctx.left_git_ref.clone());
            }
            if let Some(ref rel) = rel_path {
                ctx.left_display_path = Some(rel.clone());
                let abs = repo_root.join(rel).to_string_lossy().to_string();
                ctx.left_reveal_path = Some(abs);
            }
        }
        LaunchMode::Empty => {}
    }
}

const COMMIT_MARKER: &str = "===NICEDIFF_COMMIT===";
const BODY_MARKER: &str = "===NICEDIFF_BODY===";
const PATCH_MARKER: &str = "===NICEDIFF_PATCH===";

fn extract_before_after_from_patch(raw_patch: &str) -> (String, String) {
    let mut old_lines: Vec<&str> = Vec::new();
    let mut new_lines: Vec<&str> = Vec::new();
    let mut in_hunk = false;

    for line in raw_patch.lines() {
        if line.starts_with("@@") {
            in_hunk = true;
            continue;
        }
        if !in_hunk {
            continue;
        }
        if line.starts_with("\\ No newline at end of file") {
            continue;
        }
        if let Some(rest) = line.strip_prefix('-') {
            old_lines.push(rest);
        } else if let Some(rest) = line.strip_prefix('+') {
            new_lines.push(rest);
        } else if let Some(rest) = line.strip_prefix(' ') {
            old_lines.push(rest);
            new_lines.push(rest);
        }
    }

    (old_lines.join("\n"), new_lines.join("\n"))
}

pub fn parse_selection_history_output(raw: &str) -> Vec<SelectionHistoryEntry> {
    let mut entries = Vec::new();
    for block in raw.split(COMMIT_MARKER) {
        let trimmed = block.trim_start_matches(['\r', '\n']);
        if trimmed.is_empty() {
            continue;
        }
        let Some((header_part, rest)) = trimmed.split_once(BODY_MARKER) else {
            continue;
        };
        let header_lines: Vec<&str> = header_part.lines().collect();
        if header_lines.len() < 6 {
            continue;
        }
        let hash = header_lines[0].trim().to_string();
        let short_hash = header_lines[1].trim().to_string();
        let author = header_lines[2].trim().to_string();
        let date_iso = header_lines[3].trim().to_string();
        let relative_date = header_lines[4].trim().to_string();
        let subject = header_lines[5].trim().to_string();

        let (body_part, patch_part) = rest.split_once(PATCH_MARKER).unwrap_or((rest, ""));

        let body = body_part.trim().to_string();
        let raw_patch = patch_part.trim().to_string();
        let (old_snippet, new_snippet) = extract_before_after_from_patch(&raw_patch);

        entries.push(SelectionHistoryEntry {
            hash,
            short_hash,
            author,
            date_iso,
            relative_date,
            subject,
            body,
            old_snippet,
            new_snippet,
            raw_patch,
        });
    }
    entries
}

/// Maps a 1-based inclusive line range `[start_1based, end_1based]` in `current_text`
/// (e.g., an edited working-tree or merge-result buffer) back to the corresponding
/// 1-based inclusive line range in `ref_text` (`<git_ref>:<rel_path>`).
///
/// Returns `None` if the selected lines fall strictly inside a pure local insertion
/// with no corresponding lines in `ref_text`.
pub fn map_lines_to_git_ref(
    ref_text: &str,
    current_text: &str,
    start_1based: usize,
    end_1based: usize,
) -> Option<(usize, usize)> {
    let ref_norm = ref_text.replace("\r\n", "\n");
    let cur_norm = current_text.replace("\r\n", "\n");

    let ref_line_count = ref_norm.lines().count().max(1);
    let cur_line_count = cur_norm.lines().count().max(1);

    let s1 = start_1based.clamp(1, cur_line_count);
    let e1 = end_1based.clamp(s1, cur_line_count);

    if ref_norm == cur_norm {
        return Some((s1.min(ref_line_count), e1.min(ref_line_count)));
    }

    let opts = DiffOptions {
        highlight_policy: HighlightPolicy::None,
        ..DiffOptions::default()
    };
    let diff = compute_two_way_diff(&ref_norm, &cur_norm, &opts);

    let sel_start = s1 - 1; // 0-based inclusive
    let sel_end = e1; // 0-based exclusive

    let mut min_ref: Option<usize> = None;
    let mut max_ref: Option<usize> = None;
    let mut record = |l0: usize, l1: usize| {
        if l1 <= l0 {
            return;
        }
        min_ref = Some(min_ref.map_or(l0, |v| v.min(l0)));
        max_ref = Some(max_ref.map_or(l1 - 1, |v| v.max(l1 - 1)));
    };

    let mut l_cur = 0usize;
    let mut r_cur = 0usize;

    for h in &diff.hunks {
        // Equal region before hunk: [r_cur .. h.right_start) <-> [l_cur .. h.left_start)
        if h.right_start > r_cur {
            let ov_s = sel_start.max(r_cur);
            let ov_e = sel_end.min(h.right_start);
            if ov_e > ov_s {
                let offset = ov_s - r_cur;
                let len = ov_e - ov_s;
                record(l_cur + offset, l_cur + offset + len);
            }
        }

        // Hunk region: [h.right_start .. h.right_end) <-> [h.left_start .. h.left_end)
        let ov_s = sel_start.max(h.right_start);
        let ov_e = sel_end.min(h.right_end);
        if ov_e > ov_s && h.left_end > h.left_start {
            record(h.left_start, h.left_end);
        }

        l_cur = h.left_end;
        r_cur = h.right_end;
    }

    // Trailing equal region after last hunk
    if cur_line_count > r_cur {
        let ov_s = sel_start.max(r_cur);
        let ov_e = sel_end.min(cur_line_count);
        if ov_e > ov_s {
            let offset = ov_s - r_cur;
            let len = ov_e - ov_s;
            record(l_cur + offset, (l_cur + offset + len).min(ref_line_count));
        }
    }

    match (min_ref, max_ref) {
        (Some(lo), Some(hi)) => Some((
            (lo + 1).clamp(1, ref_line_count),
            (hi + 1).clamp(1, ref_line_count),
        )),
        _ => None,
    }
}

fn resolve_repo_and_rel(
    file_path: Option<&str>,
    repo_root: Option<&str>,
    rel_path: Option<&str>,
) -> Result<(std::path::PathBuf, Option<String>), String> {
    let root = if let Some(r) = repo_root.filter(|s| !s.trim().is_empty()) {
        std::path::PathBuf::from(r)
    } else if let Some(fp) = file_path.filter(|s| !s.trim().is_empty()) {
        let p = Path::new(fp);
        let dir = if p.is_dir() {
            p
        } else {
            p.parent()
                .filter(|d| d.exists())
                .ok_or_else(|| "File is not inside an existing directory.".to_string())?
        };
        let root_str = run_git(dir, &["rev-parse", "--show-toplevel"])
            .ok_or_else(|| "This file is not inside a Git repository.".to_string())?;
        std::path::PathBuf::from(root_str)
    } else {
        return Err("Unable to determine Git repository root.".to_string());
    };

    let rel = if let Some(r) = rel_path.filter(|s| !s.trim().is_empty()) {
        Some(r.to_string())
    } else if let Some(fp) = file_path.filter(|s| !s.trim().is_empty()) {
        repo_relative_path(&root, fp)
    } else {
        None
    };

    Ok((root, rel))
}

/// Runs `git log -L <start>,<end>:<rel_path> <git_ref>` to inspect the commit
/// history of a selected line range (IntelliJ IDEA "Show History for Selection"),
/// automatically mapping shifted working-tree lines back to `<git_ref>`.
pub fn query_selection_history(
    req: SelectionHistoryRequest,
) -> Result<SelectionHistoryResult, String> {
    let start_line = req.start_line.max(1);
    let end_line = req.end_line.max(start_line);
    let limit = req.limit.unwrap_or(30).clamp(1, 200);

    let (repo_root, rel_opt) = resolve_repo_and_rel(
        Some(&req.file_path),
        req.repo_root.as_deref(),
        req.rel_path.as_deref(),
    )?;
    let rel_path = rel_opt
        .ok_or_else(|| "Unable to determine repository-relative path for this file.".to_string())?;

    let git_ref = req
        .git_ref
        .filter(|r| !r.trim().is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    // Auto-map working-tree / edited buffer line numbers back to `<git_ref>`
    let (mapped_start_line, mapped_end_line, line_mapping_note) = if let Some(ref cur_text) =
        req.current_content
    {
        let spec = format!("{}:{}", git_ref, rel_path);
        let (ref_text, is_bin) = read_git_blob_text_cached(&repo_root, &spec);
        if !is_bin && !ref_text.is_empty() {
            match map_lines_to_git_ref(&ref_text, cur_text, start_line, end_line) {
                Some((ms, me)) => {
                    let note = if ms != start_line || me != end_line {
                        Some(format!(
                            "Auto-mapped edited lines L{}–L{} → {} L{}–L{}",
                            start_line, end_line, git_ref, ms, me
                        ))
                    } else {
                        None
                    };
                    (ms, me, note)
                }
                None => {
                    return Err(format!(
                            "Selected lines L{}–L{} are purely uncommitted local additions not present in '{}'. Try searching by code content (-S) instead.",
                            start_line, end_line, git_ref
                        ));
                }
            }
        } else {
            (start_line, end_line, None)
        }
    } else {
        (start_line, end_line, None)
    };

    let line_spec = format!("{},{}:{}", mapped_start_line, mapped_end_line, rel_path);
    let format_arg = format!(
        "--format={}%n%H%n%h%n%an%n%ad%n%ar%n%s%n{}%n%b{}",
        COMMIT_MARKER, BODY_MARKER, PATCH_MARKER
    );
    let max_count = format!("-n{}", limit + 1);

    let output = git_command(&repo_root)
        .args([
            "-c",
            "core.quotePath=false",
            "log",
            &max_count,
            &format_arg,
            "--date=format:%Y-%m-%d %H:%M",
            "-L",
            &line_spec,
            &git_ref,
        ])
        .output()
        .map_err(|e| format!("Failed to invoke git: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if stderr.contains("has only") || stderr.contains("no such path") {
            return Err(format!(
                "No committed Git history found for L{}–L{} on '{}' (lines may be uncommitted local additions). Try Content Search (-S).",
                start_line, end_line, git_ref
            ));
        }
        return Err(if stderr.is_empty() {
            "git log -L failed for the selected range.".to_string()
        } else {
            stderr
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = parse_selection_history_output(&stdout);
    let has_more = entries.len() > limit;
    if has_more {
        entries.truncate(limit);
    }

    Ok(SelectionHistoryResult {
        repo_root: repo_root.to_string_lossy().to_string(),
        rel_path,
        git_ref,
        start_line,
        end_line,
        mapped_start_line,
        mapped_end_line,
        line_mapping_note,
        entries,
        has_more,
    })
}

/// Runs `git log -p -S <query>` (Pickaxe search) to find commits that introduced,
/// modified, moved, or deleted a code snippet across a file or the whole repo.
pub fn query_code_history_search(
    req: CodeHistorySearchRequest,
) -> Result<CodeHistorySearchResult, String> {
    let query = req.query.trim().to_string();
    if query.is_empty() {
        return Err("Please enter a code snippet or identifier to search.".to_string());
    }
    let limit = req.limit.unwrap_or(30).clamp(1, 200);
    let scope = if req.scope == "repo" {
        "repo".to_string()
    } else {
        "file".to_string()
    };

    let (repo_root, rel_opt) = resolve_repo_and_rel(
        req.file_path.as_deref(),
        req.repo_root.as_deref(),
        req.rel_path.as_deref(),
    )?;

    let git_ref = req
        .git_ref
        .filter(|r| !r.trim().is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    let format_arg = format!(
        "--format={}%n%H%n%h%n%an%n%ad%n%ar%n%s%n{}%n%b{}",
        COMMIT_MARKER, BODY_MARKER, PATCH_MARKER
    );
    let max_count = format!("-n{}", limit + 1);

    let mut args: Vec<String> = vec![
        "-c".into(),
        "core.quotePath=false".into(),
        "log".into(),
        max_count,
        format_arg,
        "--date=format:%Y-%m-%d %H:%M".into(),
        "-p".into(),
        "-S".into(),
        query.clone(),
        git_ref.clone(),
    ];

    if scope == "file" {
        if let Some(ref rel) = rel_opt {
            args.push("--".into());
            args.push(rel.clone());
        }
    }

    let output = git_command(&repo_root)
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to invoke git: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git log -S search failed.".to_string()
        } else {
            stderr
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = parse_selection_history_output(&stdout);
    let has_more = entries.len() > limit;
    if has_more {
        entries.truncate(limit);
    }

    Ok(CodeHistorySearchResult {
        repo_root: repo_root.to_string_lossy().to_string(),
        rel_path: rel_opt,
        git_ref,
        query,
        scope,
        entries,
        has_more,
    })
}

/// Runs `git log --follow --name-status` to fetch the complete commit history of a file
/// (including across renames), without eagerly generating full patches for every commit.
pub fn query_file_history(req: FileHistoryRequest) -> Result<FileHistoryResult, String> {
    let limit = req.limit.unwrap_or(50).clamp(1, 300);

    let (repo_root, rel_opt) = resolve_repo_and_rel(
        Some(&req.file_path),
        req.repo_root.as_deref(),
        req.rel_path.as_deref(),
    )?;
    let rel_path = rel_opt
        .ok_or_else(|| "Unable to determine repository-relative path for this file.".to_string())?;

    let git_ref = req
        .git_ref
        .filter(|r| !r.trim().is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    let format_arg = format!(
        "--format={}%n%H%n%h%n%an%n%ad%n%ar%n%s%n{}%n%b{}",
        COMMIT_MARKER, BODY_MARKER, PATCH_MARKER
    );
    let max_count = format!("-n{}", limit + 1);

    let output = git_command(&repo_root)
        .args([
            "-c",
            "core.quotePath=false",
            "log",
            &max_count,
            "--follow",
            "--name-status",
            &format_arg,
            "--date=format:%Y-%m-%d %H:%M",
            &git_ref,
            "--",
            &rel_path,
        ])
        .output()
        .map_err(|e| format!("Failed to invoke git: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git log --follow failed for this file.".to_string()
        } else {
            stderr
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = Vec::new();
    for block in stdout.split(COMMIT_MARKER) {
        let trimmed = block.trim_start_matches(['\r', '\n']);
        if trimmed.is_empty() {
            continue;
        }
        let Some((header_part, rest)) = trimmed.split_once(BODY_MARKER) else {
            continue;
        };
        let header_lines: Vec<&str> = header_part.lines().collect();
        if header_lines.len() < 6 {
            continue;
        }
        let hash = header_lines[0].trim().to_string();
        let short_hash = header_lines[1].trim().to_string();
        let author = header_lines[2].trim().to_string();
        let date_iso = header_lines[3].trim().to_string();
        let relative_date = header_lines[4].trim().to_string();
        let subject = header_lines[5].trim().to_string();

        let (body_part, status_part) = rest.split_once(PATCH_MARKER).unwrap_or((rest, ""));
        let body = body_part.trim().to_string();

        let mut status = "M".to_string();
        let mut path_at_commit = rel_path.clone();
        let mut old_path: Option<String> = None;

        for line in status_part.lines() {
            let l = line.trim();
            if l.is_empty() {
                continue;
            }
            let parts: Vec<&str> = l.split('\t').collect();
            if parts.len() >= 3 && (parts[0].starts_with('R') || parts[0].starts_with('C')) {
                status = parts[0].chars().next().unwrap_or('R').to_string();
                old_path = Some(parts[1].to_string());
                path_at_commit = parts[2].to_string();
                break;
            } else if parts.len() >= 2 {
                status = parts[0].chars().next().unwrap_or('M').to_string();
                path_at_commit = parts[1].to_string();
                break;
            }
        }

        entries.push(FileHistoryEntry {
            hash,
            short_hash,
            author,
            date_iso,
            relative_date,
            subject,
            body,
            status,
            path_at_commit,
            old_path,
        });
    }

    let has_more = entries.len() > limit;
    if has_more {
        entries.truncate(limit);
    }

    Ok(FileHistoryResult {
        repo_root: repo_root.to_string_lossy().to_string(),
        rel_path,
        git_ref,
        entries,
        has_more,
    })
}

/// Returns repository root, relative path, current branch, and local branches for a file.
pub fn query_file_git_info(file_path: String) -> Result<FileGitInfo, String> {
    let (repo_root, rel_opt) = resolve_repo_and_rel(Some(&file_path), None, None)?;
    let rel_path = rel_opt
        .ok_or_else(|| "Unable to determine repository-relative path for this file.".to_string())?;
    let current_branch = get_current_branch(&repo_root);
    let mut branches = Vec::new();
    if let Some(refs_out) = run_git(
        &repo_root,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)",
            "refs/heads",
        ],
    ) {
        for b in refs_out.lines().take(50) {
            let trimmed = b.trim();
            if !trimmed.is_empty() {
                branches.push(trimmed.to_string());
            }
        }
    }

    Ok(FileGitInfo {
        repo_root: repo_root.to_string_lossy().to_string(),
        rel_path,
        current_branch,
        branches,
    })
}

/// Reads the text content of `<git_ref>:<rel_path>` from Git.
pub fn query_git_file_at_ref(
    repo_root: String,
    git_ref: String,
    rel_path: String,
) -> Result<String, String> {
    let root = Path::new(&repo_root);
    let spec = format!("{}:{}", git_ref, rel_path);
    let out = git_command(root)
        .args(["show", &spec])
        .output()
        .map_err(|e| format!("Failed to invoke git show: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("File '{}' not found at '{}'.", rel_path, git_ref)
        } else {
            stderr
        });
    }
    let sample_len = out.stdout.len().min(8192);
    if out.stdout[..sample_len].contains(&0) {
        return Err(format!("Binary file cannot be displayed as text: {}", spec));
    }
    Ok(String::from_utf8_lossy(&out.stdout).replace("\r\n", "\n"))
}

/// Formats a Unix epoch timestamp + git timezone string (e.g. `+0800`, `-0500`) as `YYYY-MM-DD HH:MM`
/// in pure Rust without spawning an extra `git show` process.
fn format_unix_timestamp_with_tz(epoch_secs: i64, tz: &str) -> String {
    let tz_offset_secs: i64 = if tz.len() == 5 {
        let sign = if tz.starts_with('-') { -1 } else { 1 };
        let hours = tz[1..3].parse::<i64>().unwrap_or(0);
        let mins = tz[3..5].parse::<i64>().unwrap_or(0);
        sign * (hours * 3600 + mins * 60)
    } else {
        0
    };

    let local_secs = epoch_secs + tz_offset_secs;
    let days = local_secs.div_euclid(86_400);
    let secs_of_day = local_secs.rem_euclid(86_400);
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;

    // Howard Hinnant's civil_from_days algorithm (exact proleptic Gregorian calendar)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let mut y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }

    format!("{:04}-{:02}-{:02} {:02}:{:02}", y, m, d, hour, minute)
}

/// Returns lightweight Git blame info for a single line (with automatic line mapping if edited).
pub fn query_line_blame(
    repo_root: String,
    rel_path: String,
    git_ref: Option<String>,
    line: usize,
    current_content: Option<String>,
) -> Result<Option<LineBlameInfo>, String> {
    let root = Path::new(&repo_root);
    let target_ref = git_ref
        .filter(|r| !r.trim().is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    let mapped_line = if let Some(ref cur_text) = current_content {
        let spec = format!("{}:{}", target_ref, rel_path);
        let (ref_text, is_bin) = read_git_blob_text_cached(root, &spec);
        if !is_bin && !ref_text.is_empty() {
            match map_lines_to_git_ref(&ref_text, cur_text, line.max(1), line.max(1)) {
                Some((ms, _)) => ms,
                None => return Ok(None), // Uncommitted local addition
            }
        } else {
            line.max(1)
        }
    } else {
        line.max(1)
    };

    let range = format!("{},{}", mapped_line, mapped_line);
    let out = git_command(root)
        .args([
            "blame",
            "--porcelain",
            "-L",
            &range,
            &target_ref,
            "--",
            &rel_path,
        ])
        .output()
        .map_err(|e| format!("Failed to invoke git blame: {}", e))?;

    if !out.status.success() {
        return Ok(None);
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    let mut lines = stdout.lines();
    let Some(first) = lines.next() else {
        return Ok(None);
    };
    let hash = first.split_whitespace().next().unwrap_or("").to_string();
    if hash.len() < 7 || hash.chars().all(|c| c == '0') {
        return Ok(None);
    }
    let short_hash = hash[..7].to_string();

    let mut author = String::new();
    let mut summary = String::new();
    let mut author_time: Option<i64> = None;
    let mut author_tz = String::new();

    for l in lines {
        if let Some(v) = l.strip_prefix("author ") {
            author = v.trim().to_string();
        } else if let Some(v) = l.strip_prefix("author-time ") {
            author_time = v.trim().parse::<i64>().ok();
        } else if let Some(v) = l.strip_prefix("author-tz ") {
            author_tz = v.trim().to_string();
        } else if let Some(v) = l.strip_prefix("summary ") {
            summary = v.trim().to_string();
        }
    }

    let date_iso = author_time
        .map(|t| format_unix_timestamp_with_tz(t, &author_tz))
        .unwrap_or_default();

    Ok(Some(LineBlameInfo {
        hash,
        short_hash,
        author,
        date_iso,
        summary,
        mapped_line,
    }))
}

fn parse_z_name_status(bytes: &[u8]) -> Vec<(String, String, Option<String>)> {
    let tokens: Vec<String> = bytes
        .split(|&b| b == 0)
        .filter(|s| !s.is_empty())
        .map(|s| String::from_utf8_lossy(s).to_string())
        .collect();

    let mut out = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        let raw_status = &tokens[i];
        let code = raw_status.chars().next().unwrap_or('M').to_string();
        if (code == "R" || code == "C") && i + 2 < tokens.len() {
            let old_path = tokens[i + 1].clone();
            let new_path = tokens[i + 2].clone();
            out.push((code, new_path, Some(old_path)));
            i += 3;
        } else if i + 1 < tokens.len() {
            let path = tokens[i + 1].clone();
            out.push((code, path, None));
            i += 2;
        } else {
            break;
        }
    }
    out
}

fn parse_z_numstat(
    bytes: &[u8],
) -> std::collections::HashMap<String, (Option<usize>, Option<usize>, bool)> {
    let mut map = std::collections::HashMap::new();
    let tokens: Vec<&[u8]> = bytes.split(|&b| b == 0).collect();
    let mut i = 0;
    while i < tokens.len() {
        let tok = tokens[i];
        if tok.is_empty() {
            i += 1;
            continue;
        }
        let s = String::from_utf8_lossy(tok);
        let parts: Vec<&str> = s.splitn(3, '\t').collect();
        if parts.len() < 3 {
            i += 1;
            continue;
        }
        let is_binary = parts[0] == "-" || parts[1] == "-";
        let additions = parts[0].parse::<usize>().ok();
        let deletions = parts[1].parse::<usize>().ok();

        if parts[2].is_empty() {
            // Rename/copy entry: followed by old_path\0new_path\0
            if i + 2 < tokens.len() {
                let new_path = String::from_utf8_lossy(tokens[i + 2]).to_string();
                map.insert(new_path, (additions, deletions, is_binary));
                i += 3;
            } else {
                break;
            }
        } else {
            map.insert(parts[2].to_string(), (additions, deletions, is_binary));
            i += 1;
        }
    }
    map
}

/// Fetches full metadata and the complete list of affected files for a commit.
pub fn query_commit_details(
    repo_root: String,
    commit_hash: String,
) -> Result<CommitDetails, String> {
    let root = Path::new(&repo_root);
    let format_arg = format!(
        "--format=%H%n%h%n%an%n%ae%n%ad%n%ar%n%P%n%s%n{}%n%b",
        BODY_MARKER
    );
    let meta_out = git_command(root)
        .args([
            "show",
            "--no-patch",
            "--date=format:%Y-%m-%d %H:%M",
            &format_arg,
            &commit_hash,
        ])
        .output()
        .map_err(|e| format!("Failed to invoke git: {}", e))?;

    if !meta_out.status.success() {
        let stderr = String::from_utf8_lossy(&meta_out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("Failed to load commit '{}'.", commit_hash)
        } else {
            stderr
        });
    }

    let meta_str = String::from_utf8_lossy(&meta_out.stdout);
    let (header_part, body_part) = meta_str
        .split_once(BODY_MARKER)
        .unwrap_or((meta_str.as_ref(), ""));
    let lines: Vec<&str> = header_part.lines().collect();
    if lines.len() < 8 {
        return Err("Unexpected git commit header format.".to_string());
    }

    let hash = lines[0].trim().to_string();
    let short_hash = lines[1].trim().to_string();
    let author = lines[2].trim().to_string();
    let author_email = lines[3].trim().to_string();
    let date_iso = lines[4].trim().to_string();
    let relative_date = lines[5].trim().to_string();
    let parents: Vec<String> = lines[6].split_whitespace().map(|s| s.to_string()).collect();
    let subject = lines[7].trim().to_string();
    let body = body_part.trim().to_string();

    let status_out = git_command(root)
        .args([
            "-c",
            "core.quotePath=false",
            "diff-tree",
            "--no-commit-id",
            "-r",
            "--root",
            "-M",
            "--first-parent",
            "-z",
            "--name-status",
            &hash,
        ])
        .output()
        .map_err(|e| format!("Failed to list commit files: {}", e))?;

    let numstat_out = git_command(root)
        .args([
            "-c",
            "core.quotePath=false",
            "diff-tree",
            "--no-commit-id",
            "-r",
            "--root",
            "-M",
            "--first-parent",
            "-z",
            "--numstat",
            &hash,
        ])
        .output()
        .map_err(|e| format!("Failed to compute commit diff stats: {}", e))?;

    let stats_map = if numstat_out.status.success() {
        parse_z_numstat(&numstat_out.stdout)
    } else {
        std::collections::HashMap::new()
    };

    let files = if status_out.status.success() {
        parse_z_name_status(&status_out.stdout)
            .into_iter()
            .map(|(status, path, old_path)| {
                let (additions, deletions, is_binary) =
                    stats_map.get(&path).copied().unwrap_or((None, None, false));
                CommitFileChange {
                    status,
                    path,
                    old_path,
                    additions,
                    deletions,
                    is_binary,
                }
            })
            .collect()
    } else {
        Vec::new()
    };

    Ok(CommitDetails {
        hash,
        short_hash,
        author,
        author_email,
        date_iso,
        relative_date,
        subject,
        body,
        parents,
        files,
    })
}

fn read_git_blob_text(root: &Path, spec: &str) -> (String, bool) {
    let Ok(out) = git_command(root).args(["show", spec]).output() else {
        return (String::new(), false);
    };
    if !out.status.success() {
        return (String::new(), false);
    }
    let bytes = &out.stdout;
    // Detect binary (NUL byte in first 8KB) or guard against huge files (> 2 MiB)
    let sample_len = bytes.len().min(8192);
    if bytes[..sample_len].contains(&0) || bytes.len() > 2 * 1024 * 1024 {
        return (String::new(), true);
    }
    let text = String::from_utf8_lossy(bytes).replace("\r\n", "\n");
    (text, false)
}

/// Caches the most recently read `<repo_root>|<spec>` blob so repeated blame/line-mapping lookups
/// while moving the cursor through the same file avoid spawning `git show` on every click.
fn read_git_blob_text_cached(root: &Path, spec: &str) -> (String, bool) {
    type CachedBlobEntry = (String, (String, bool));
    static CACHE: OnceLock<Mutex<Option<CachedBlobEntry>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(None));
    let key = format!("{}|{}", root.to_string_lossy(), spec);
    if let Ok(guard) = cache.lock() {
        if let Some((ref k, ref val)) = *guard {
            if k == &key {
                return val.clone();
            }
        }
    }
    let val = read_git_blob_text(root, spec);
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((key, val.clone()));
    }
    val
}

/// Fetches the full before/after file content and unified patch for one file in a commit.
pub fn query_commit_file_diff(
    repo_root: String,
    commit_hash: String,
    path: String,
    old_path: Option<String>,
    status: String,
) -> Result<CommitFileDiff, String> {
    let root = Path::new(&repo_root);
    let mut parent_ref = format!("{}^1", commit_hash);
    let has_parent = run_git(root, &["rev-parse", "--verify", &parent_ref]).is_some();

    let (mut old_content, mut old_bin) = if status != "A" && has_parent {
        let src_path = old_path.as_deref().unwrap_or(&path);
        let spec = format!("{}:{}", parent_ref, src_path);
        read_git_blob_text(root, &spec)
    } else {
        (String::new(), false)
    };

    let (new_content, new_bin) = if status != "D" {
        let spec = format!("{}:{}", commit_hash, path);
        read_git_blob_text(root, &spec)
    } else {
        (String::new(), false)
    };

    // For merge commits where ^1 matches the commit identically, try ^2 so the actual incoming change is shown
    if !old_bin && !new_bin && old_content == new_content && has_parent {
        let second_parent = format!("{}^2", commit_hash);
        if run_git(root, &["rev-parse", "--verify", &second_parent]).is_some() {
            let src_path = old_path.as_deref().unwrap_or(&path);
            let spec = format!("{}:{}", second_parent, src_path);
            let (alt_old, alt_bin) = read_git_blob_text(root, &spec);
            if !alt_bin && alt_old != new_content {
                old_content = alt_old;
                old_bin = alt_bin;
                parent_ref = second_parent;
            }
        }
    }

    let is_binary = old_bin || new_bin;

    let raw_patch = if is_binary {
        format!("Binary file or file too large to preview inline: {}", path)
    } else {
        let mut args: Vec<String> = vec!["-c".into(), "core.quotePath=false".into()];
        if has_parent {
            args.extend([
                "diff".into(),
                "-M".into(),
                parent_ref,
                commit_hash.clone(),
                "--".into(),
            ]);
            if let Some(ref op) = old_path {
                args.push(op.clone());
            }
            args.push(path.clone());
        } else {
            args.extend([
                "show".into(),
                "--format=".into(),
                "--root".into(),
                commit_hash.clone(),
                "--".into(),
                path.clone(),
            ]);
        }
        git_command(root)
            .args(&args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default()
    };

    Ok(CommitFileDiff {
        path,
        old_path,
        status,
        old_content,
        new_content,
        raw_patch,
        is_binary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_difftool_cmdline_variants() {
        assert_eq!(
            parse_difftool_cmdline("git difftool feature"),
            Some((Some("feature".into()), None, false))
        );
        assert_eq!(
            parse_difftool_cmdline("git difftool -y --tool=nicediff main..feature -- src/app.go"),
            Some((Some("main".into()), Some("feature".into()), false))
        );
        assert_eq!(
            parse_difftool_cmdline("git difftool main feature"),
            Some((Some("main".into()), Some("feature".into()), false))
        );
        assert_eq!(
            parse_difftool_cmdline("git difftool --staged"),
            Some((None, None, true))
        );
    }

    #[test]
    fn test_extract_quoted_branch_name() {
        assert_eq!(
            extract_quoted_branch_name("Merge branch 'feature/login' into master"),
            Some("feature/login".into())
        );
    }

    #[test]
    fn test_parse_selection_history_output() {
        let sample = format!(
            "{}\nabcdef1234567890\nabcdef1\nAlice\n2026-12-17 10:00\n2 hours ago\nfeat: update timeout\n{}\nExtended body\n{}\ndiff --git a/app.rs b/app.rs\n--- a/app.rs\n+++ b/app.rs\n@@ -1,3 +1,3 @@\n fn main() {{\n-    let t = 3;\n+    let t = 5;\n }}\n",
            COMMIT_MARKER, BODY_MARKER, PATCH_MARKER
        );
        let parsed = parse_selection_history_output(&sample);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].short_hash, "abcdef1");
        assert_eq!(parsed[0].author, "Alice");
        assert_eq!(parsed[0].subject, "feat: update timeout");
        assert_eq!(parsed[0].body, "Extended body");
        assert_eq!(parsed[0].old_snippet, "fn main() {\n    let t = 3;\n}");
        assert_eq!(parsed[0].new_snippet, "fn main() {\n    let t = 5;\n}");
    }

    #[test]
    fn test_query_selection_history_real_git_repo() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let tmp = std::env::temp_dir().join(format!("nice_diff_hist_test_{}", unique));
        std::fs::create_dir_all(&tmp).unwrap();

        let git = |args: &[&str]| {
            let out = git_command(&tmp)
                .env("GIT_AUTHOR_NAME", "Tester")
                .env("GIT_AUTHOR_EMAIL", "tester@example.com")
                .env("GIT_COMMITTER_NAME", "Tester")
                .env("GIT_COMMITTER_EMAIL", "tester@example.com")
                .args(args)
                .output()
                .expect("run git");
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
        };

        git(&["init", "-b", "main"]);
        let file = tmp.join("demo.txt");
        std::fs::write(&file, "line1\nline2 v1\nline3\n").unwrap();
        git(&["add", "demo.txt"]);
        git(&["commit", "-m", "initial commit"]);

        std::fs::write(&file, "line1\nline2 v2\nline3\n").unwrap();
        git(&["add", "demo.txt"]);
        git(&["commit", "-m", "update line2 to v2", "-m", "details body"]);

        let res = query_selection_history(SelectionHistoryRequest {
            file_path: file.to_string_lossy().to_string(),
            repo_root: None,
            rel_path: None,
            git_ref: None,
            start_line: 2,
            end_line: 2,
            current_content: None,
            limit: Some(10),
        })
        .expect("query_selection_history should succeed");

        assert_eq!(res.rel_path, "demo.txt");
        assert_eq!(res.git_ref, "HEAD");
        assert_eq!(res.mapped_start_line, 2);
        assert_eq!(res.mapped_end_line, 2);
        assert!(res.line_mapping_note.is_none());
        assert!(!res.has_more);
        assert_eq!(res.entries.len(), 2);
        assert_eq!(res.entries[0].subject, "update line2 to v2");
        assert_eq!(res.entries[0].body, "details body");
        assert_eq!(res.entries[0].old_snippet, "line2 v1");
        assert_eq!(res.entries[0].new_snippet, "line2 v2");
        assert_eq!(res.entries[1].subject, "initial commit");
        assert_eq!(res.entries[1].old_snippet, "");
        assert_eq!(res.entries[1].new_snippet, "line2 v1");

        // Test shifted working-tree line mapping: prepend 3 uncommitted lines and select line 5
        let shifted_content = "newA\nnewB\nnewC\nline1\nline2 v2\nline3\n".to_string();
        let shifted = query_selection_history(SelectionHistoryRequest {
            file_path: file.to_string_lossy().to_string(),
            repo_root: None,
            rel_path: None,
            git_ref: None,
            start_line: 5,
            end_line: 5,
            current_content: Some(shifted_content.clone()),
            limit: Some(10),
        })
        .expect("shifted line mapping should succeed");
        assert_eq!(shifted.mapped_start_line, 2);
        assert_eq!(shifted.mapped_end_line, 2);
        assert!(shifted.line_mapping_note.is_some());
        assert_eq!(shifted.entries.len(), 2);
        assert_eq!(shifted.entries[0].subject, "update line2 to v2");

        // Test purely uncommitted addition fails cleanly with -S hint
        let uncomm = query_selection_history(SelectionHistoryRequest {
            file_path: file.to_string_lossy().to_string(),
            repo_root: None,
            rel_path: None,
            git_ref: None,
            start_line: 1,
            end_line: 2,
            current_content: Some(shifted_content.clone()),
            limit: Some(10),
        });
        assert!(uncomm.is_err());

        // Test whole-file commit history (git log --follow)
        let fh = query_file_history(FileHistoryRequest {
            file_path: file.to_string_lossy().to_string(),
            repo_root: None,
            rel_path: None,
            git_ref: None,
            limit: Some(10),
        })
        .expect("query_file_history should succeed");
        assert_eq!(fh.rel_path, "demo.txt");
        assert_eq!(fh.entries.len(), 2);
        assert_eq!(fh.entries[0].status, "M");
        assert_eq!(fh.entries[0].subject, "update line2 to v2");
        assert_eq!(fh.entries[1].status, "A");
        assert_eq!(fh.entries[1].subject, "initial commit");

        // Test Pickaxe (-S) code snippet history search
        let search_res = query_code_history_search(CodeHistorySearchRequest {
            file_path: Some(file.to_string_lossy().to_string()),
            repo_root: None,
            rel_path: None,
            git_ref: None,
            query: "line2 v1".into(),
            scope: "file".into(),
            limit: Some(10),
        })
        .expect("pickaxe -S search should succeed");
        assert_eq!(search_res.entries.len(), 2);

        // Test file git info, git show at ref, and line blame with shifted content
        let info = query_file_git_info(file.to_string_lossy().to_string())
            .expect("query_file_git_info should succeed");
        assert_eq!(info.rel_path, "demo.txt");
        assert_eq!(info.current_branch.as_deref(), Some("main"));

        let head_text =
            query_git_file_at_ref(info.repo_root.clone(), "HEAD".into(), "demo.txt".into())
                .expect("query_git_file_at_ref should succeed");
        assert_eq!(head_text, "line1\nline2 v2\nline3\n");

        let blame = query_line_blame(
            info.repo_root.clone(),
            "demo.txt".into(),
            Some("HEAD".into()),
            5,
            Some(shifted_content),
        )
        .expect("query_line_blame should succeed")
        .expect("shifted line 5 should map to blame on line 2");
        assert_eq!(blame.mapped_line, 2);
        assert_eq!(blame.summary, "update line2 to v2");
        assert_eq!(blame.date_iso.len(), 16); // YYYY-MM-DD HH:MM

        // Test single-process batched branch detection by blob hash
        let detected = detect_branch_by_blob_hash(&tmp, &file.to_string_lossy(), "demo.txt");
        assert_eq!(detected.as_deref(), Some("main (HEAD)"));

        // Also test pure-Rust timestamp formatting
        assert_eq!(
            format_unix_timestamp_with_tz(1_700_000_000, "+0800"),
            "2023-11-15 06:13"
        );
        assert_eq!(
            format_unix_timestamp_with_tz(0, "+0000"),
            "1970-01-01 00:00"
        );

        // Also test full commit details and commit file diff
        let commit_hash = res.entries[0].hash.clone();
        let details = query_commit_details(res.repo_root.clone(), commit_hash.clone())
            .expect("query_commit_details should succeed");
        assert_eq!(details.subject, "update line2 to v2");
        assert_eq!(details.body, "details body");
        assert_eq!(details.files.len(), 1);
        assert_eq!(details.files[0].status, "M");
        assert_eq!(details.files[0].path, "demo.txt");
        assert_eq!(details.files[0].additions, Some(1));
        assert_eq!(details.files[0].deletions, Some(1));

        let file_diff = query_commit_file_diff(
            res.repo_root.clone(),
            commit_hash,
            "demo.txt".into(),
            None,
            "M".into(),
        )
        .expect("query_commit_file_diff should succeed");
        assert!(!file_diff.is_binary);
        assert_eq!(file_diff.old_content, "line1\nline2 v1\nline3\n");
        assert_eq!(file_diff.new_content, "line1\nline2 v2\nline3\n");
        assert!(file_diff.raw_patch.contains("-line2 v1"));
        assert!(file_diff.raw_patch.contains("+line2 v2"));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
