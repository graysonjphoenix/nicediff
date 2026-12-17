use std::path::Path;
use std::process::Command;

use crate::cli::{LaunchContext, LaunchMode};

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

fn run_git(cwd: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git")
        .current_dir(cwd)
        .args(args)
        .output()
        .ok()?;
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

/// Pure-Git fallback: hash the temp blob and find which branch's `<branch>:<rel_path>` matches it.
fn detect_branch_by_blob_hash(repo_root: &Path, temp_file: &str, rel_path: &str) -> Option<String> {
    let blob_hash = run_git(repo_root, &["hash-object", temp_file])?;

    // Check HEAD first
    let head_spec = format!("HEAD:{}", rel_path);
    if run_git(repo_root, &["rev-parse", &head_spec]).as_deref() == Some(blob_hash.as_str()) {
        return get_current_branch(repo_root).map(|b| format!("{} (HEAD)", b));
    }

    // Check local branches, then remote tracking branches
    let refs_out = run_git(
        repo_root,
        &[
            "for-each-ref",
            "--format=%(refname:short)",
            "refs/heads",
            "refs/remotes",
        ],
    )?;

    for branch in refs_out.lines().take(80) {
        let spec = format!("{}:{}", branch, rel_path);
        if run_git(repo_root, &["rev-parse", &spec]).as_deref() == Some(blob_hash.as_str()) {
            return Some(branch.to_string());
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

    if !left_is_temp && !right_is_temp && !from_git_env && !matches!(ctx.mode, LaunchMode::ThreeWay)
    {
        return;
    }

    let Some(repo_root) = find_repo_root(left_ref, right_ref, out_ref) else {
        return;
    };
    let current_branch = get_current_branch(&repo_root);

    match ctx.mode {
        LaunchMode::ThreeWay => {
            let rel_path = out_ref.and_then(|p| repo_relative_path(&repo_root, p));
            let incoming = get_merge_incoming_branch(&repo_root);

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

            let (mut left_label, mut right_label) = match parsed_cmd {
                Some((Some(l_ref), Some(r_ref), _)) => (Some(l_ref), Some(r_ref)),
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
                    (Some(l_ref), r)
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
                    (l, r)
                }
                _ => (None, None),
            };

            // Fallback via Git blob SHA matching (works even without `ps`, e.g. Windows)
            if left_label.is_none() && left_is_temp {
                if let (Some(lp), Some(rel)) = (left_ref, rel_path.as_deref()) {
                    left_label = detect_branch_by_blob_hash(&repo_root, lp, rel);
                }
            }
            if right_label.is_none() {
                if right_is_temp {
                    if let (Some(rp), Some(rel)) = (right_ref, rel_path.as_deref()) {
                        right_label = detect_branch_by_blob_hash(&repo_root, rp, rel);
                    }
                } else if left_is_temp || from_git_env {
                    right_label = current_branch
                        .clone()
                        .map(|b| format!("{} (Working Tree)", b));
                }
            }

            if ctx.left_branch.is_none() {
                ctx.left_branch = left_label;
            }
            if ctx.right_branch.is_none() {
                ctx.right_branch = right_label;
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
        LaunchMode::Empty => {}
    }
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
}
