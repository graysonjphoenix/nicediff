use clap::{Parser, Subcommand};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Parser)]
#[command(
    name = "nice-diff",
    version,
    about = "Standalone IntelliJ IDEA-style diff and merge tool"
)]
pub struct CliArgs {
    #[command(subcommand)]
    pub command: Option<CliCommand>,

    /// Left file path (shorthand for `nice-diff diff <left> <right>`)
    pub left: Option<PathBuf>,

    /// Right file path (shorthand for `nice-diff diff <left> <right>`)
    pub right: Option<PathBuf>,

    /// Custom title for the left pane
    #[arg(long = "title-left")]
    pub title_left: Option<String>,

    /// Custom title for the right pane
    #[arg(long = "title-right")]
    pub title_right: Option<String>,
}

#[derive(Debug, Subcommand)]
pub enum CliCommand {
    /// Compare two files side by side
    Diff {
        left: PathBuf,
        right: PathBuf,
        #[arg(long = "title-left")]
        title_left: Option<String>,
        #[arg(long = "title-right")]
        title_right: Option<String>,
    },
    /// Three-way merge (Local | Result | Remote) for git mergetool
    Merge {
        local: PathBuf,
        remote: PathBuf,
        base: PathBuf,
        output: PathBuf,
        #[arg(long = "title-left")]
        title_left: Option<String>,
        #[arg(long = "title-right")]
        title_right: Option<String>,
    },
    /// Inspect Git commit history for a file, line range, or code snippet
    History {
        /// File path, optionally with `:start` or `:start-end` (e.g. `src/app.rs:40-65`)
        target: String,
        /// Optional Git branch or ref (default: HEAD)
        #[arg(long = "ref")]
        git_ref: Option<String>,
        /// Optional code snippet to search with `git log -S`
        #[arg(short = 'S', long = "search")]
        search: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LaunchMode {
    Empty,
    TwoWay,
    ThreeWay,
    History,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchContext {
    pub mode: LaunchMode,
    pub left_path: Option<String>,
    pub right_path: Option<String>,
    pub base_path: Option<String>,
    pub output_path: Option<String>,
    pub title_left: Option<String>,
    pub title_right: Option<String>,
    pub left_branch: Option<String>,
    pub right_branch: Option<String>,
    pub left_display_path: Option<String>,
    pub right_display_path: Option<String>,
    pub left_reveal_path: Option<String>,
    pub right_reveal_path: Option<String>,
    pub repo_root: Option<String>,
    pub left_git_ref: Option<String>,
    pub right_git_ref: Option<String>,
    pub history_start_line: Option<usize>,
    pub history_end_line: Option<usize>,
    pub history_search_query: Option<String>,
    pub invoked_from_cli: bool,
}

fn empty_launch_context(mode: LaunchMode, invoked_from_cli: bool) -> LaunchContext {
    LaunchContext {
        mode,
        left_path: None,
        right_path: None,
        base_path: None,
        output_path: None,
        title_left: None,
        title_right: None,
        left_branch: None,
        right_branch: None,
        left_display_path: None,
        right_display_path: None,
        left_reveal_path: None,
        right_reveal_path: None,
        repo_root: None,
        left_git_ref: None,
        right_git_ref: None,
        history_start_line: None,
        history_end_line: None,
        history_search_query: None,
        invoked_from_cli,
    }
}

/// Parses `path/to/file.rs:42` or `path/to/file.rs:42-68` safely (preserving Windows drive colons).
pub fn parse_target_with_line_range(raw: &str) -> (PathBuf, Option<usize>, Option<usize>) {
    if let Some((prefix, suffix)) = raw.rsplit_once(':') {
        if !prefix.is_empty() && !suffix.is_empty() {
            if let Some((s, e)) = suffix.split_once('-') {
                if let (Ok(start), Ok(end)) = (s.parse::<usize>(), e.parse::<usize>()) {
                    if start >= 1 {
                        return (PathBuf::from(prefix), Some(start), Some(end.max(start)));
                    }
                }
            } else if let Ok(line) = suffix.parse::<usize>() {
                if line >= 1 {
                    return (PathBuf::from(prefix), Some(line), Some(line));
                }
            }
        }
    }
    (PathBuf::from(raw), None, None)
}

fn resolve_path(p: PathBuf) -> String {
    if p.is_absolute() {
        p.to_string_lossy().to_string()
    } else if let Ok(cwd) = std::env::current_dir() {
        let joined = cwd.join(&p);
        joined
            .canonicalize()
            .unwrap_or(joined)
            .to_string_lossy()
            .to_string()
    } else {
        p.to_string_lossy().to_string()
    }
}

pub fn parse_launch_context_from<I, T>(args: I) -> Result<LaunchContext, String>
where
    I: IntoIterator<Item = T>,
    T: Into<String>,
{
    // Filter macOS Finder -psn_* arguments before passing to clap
    let filtered_args: Vec<String> = args
        .into_iter()
        .map(Into::into)
        .filter(|arg| !arg.starts_with("-psn_"))
        .collect();

    let parsed = match CliArgs::try_parse_from(&filtered_args) {
        Ok(args) => args,
        Err(e) => {
            // Print --help / --version cleanly and exit immediately
            if matches!(
                e.kind(),
                clap::error::ErrorKind::DisplayHelp | clap::error::ErrorKind::DisplayVersion
            ) {
                let _ = e.print();
                std::process::exit(0);
            }
            return Err(e.to_string());
        }
    };

    match parsed.command {
        Some(CliCommand::Diff {
            left,
            right,
            title_left,
            title_right,
        }) => {
            let mut ctx = empty_launch_context(LaunchMode::TwoWay, true);
            ctx.left_path = Some(resolve_path(left));
            ctx.right_path = Some(resolve_path(right));
            ctx.title_left = title_left;
            ctx.title_right = title_right;
            Ok(ctx)
        }
        Some(CliCommand::Merge {
            local,
            remote,
            base,
            output,
            title_left,
            title_right,
        }) => {
            let mut ctx = empty_launch_context(LaunchMode::ThreeWay, true);
            ctx.left_path = Some(resolve_path(local));
            ctx.right_path = Some(resolve_path(remote));
            ctx.base_path = Some(resolve_path(base));
            ctx.output_path = Some(resolve_path(output));
            ctx.title_left = title_left;
            ctx.title_right = title_right;
            Ok(ctx)
        }
        Some(CliCommand::History {
            target,
            git_ref,
            search,
        }) => {
            let (path, start_line, end_line) = parse_target_with_line_range(&target);
            let mut ctx = empty_launch_context(LaunchMode::History, true);
            ctx.left_path = Some(resolve_path(path));
            ctx.left_git_ref = git_ref;
            ctx.history_start_line = start_line;
            ctx.history_end_line = end_line;
            ctx.history_search_query = search;
            Ok(ctx)
        }
        None => match (parsed.left, parsed.right) {
            (Some(left), Some(right)) => {
                let mut ctx = empty_launch_context(LaunchMode::TwoWay, true);
                ctx.left_path = Some(resolve_path(left));
                ctx.right_path = Some(resolve_path(right));
                ctx.title_left = parsed.title_left;
                ctx.title_right = parsed.title_right;
                Ok(ctx)
            }
            (Some(left), None) => {
                let raw = left.to_string_lossy().to_string();
                let (path, start_line, end_line) = parse_target_with_line_range(&raw);
                let mut ctx = empty_launch_context(LaunchMode::History, true);
                ctx.left_path = Some(resolve_path(path));
                ctx.history_start_line = start_line;
                ctx.history_end_line = end_line;
                Ok(ctx)
            }
            _ => Ok(empty_launch_context(LaunchMode::Empty, false)),
        },
    }
}

pub fn parse_launch_context() -> Result<LaunchContext, String> {
    parse_launch_context_from(std::env::args())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_positional_two_way_and_finder_psn() {
        let ctx = parse_launch_context_from([
            "nice-diff",
            "-psn_0_12345",
            "/tmp/a.rs",
            "/tmp/b.rs",
            "--title-left",
            "BASE",
        ])
        .unwrap();
        assert!(matches!(ctx.mode, LaunchMode::TwoWay));
        assert_eq!(ctx.left_path.as_deref(), Some("/tmp/a.rs"));
        assert_eq!(ctx.right_path.as_deref(), Some("/tmp/b.rs"));
        assert_eq!(ctx.title_left.as_deref(), Some("BASE"));
        assert!(ctx.invoked_from_cli);
    }

    #[test]
    fn test_diff_and_merge_subcommands() {
        let diff_ctx =
            parse_launch_context_from(["nice-diff", "diff", "/tmp/1", "/tmp/2"]).unwrap();
        assert!(matches!(diff_ctx.mode, LaunchMode::TwoWay));
        assert_eq!(diff_ctx.left_path.as_deref(), Some("/tmp/1"));
        assert_eq!(diff_ctx.right_path.as_deref(), Some("/tmp/2"));

        let merge_ctx = parse_launch_context_from([
            "nice-diff",
            "merge",
            "/tmp/local",
            "/tmp/remote",
            "/tmp/base",
            "/tmp/out",
        ])
        .unwrap();
        assert!(matches!(merge_ctx.mode, LaunchMode::ThreeWay));
        assert_eq!(merge_ctx.base_path.as_deref(), Some("/tmp/base"));
        assert_eq!(merge_ctx.output_path.as_deref(), Some("/tmp/out"));
    }

    #[test]
    fn test_empty_launch() {
        let ctx = parse_launch_context_from(["nice-diff"]).unwrap();
        assert!(matches!(ctx.mode, LaunchMode::Empty));
        assert!(!ctx.invoked_from_cli);
    }

    #[test]
    fn test_history_subcommand_and_line_range() {
        let ctx = parse_launch_context_from([
            "nice-diff",
            "history",
            "/tmp/app.rs:12-35",
            "--ref",
            "main",
            "-S",
            "timeoutMs",
        ])
        .unwrap();
        assert!(matches!(ctx.mode, LaunchMode::History));
        assert_eq!(ctx.left_path.as_deref(), Some("/tmp/app.rs"));
        assert_eq!(ctx.left_git_ref.as_deref(), Some("main"));
        assert_eq!(ctx.history_start_line, Some(12));
        assert_eq!(ctx.history_end_line, Some(35));
        assert_eq!(ctx.history_search_query.as_deref(), Some("timeoutMs"));

        let single = parse_launch_context_from(["nice-diff", "/tmp/only.ts:42"]).unwrap();
        assert!(matches!(single.mode, LaunchMode::History));
        assert_eq!(single.left_path.as_deref(), Some("/tmp/only.ts"));
        assert_eq!(single.history_start_line, Some(42));
        assert_eq!(single.history_end_line, Some(42));
    }
}
