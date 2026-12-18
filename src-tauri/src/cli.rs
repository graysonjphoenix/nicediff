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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LaunchMode {
    Empty,
    TwoWay,
    ThreeWay,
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
    pub invoked_from_cli: bool,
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
        }) => Ok(LaunchContext {
            mode: LaunchMode::TwoWay,
            left_path: Some(resolve_path(left)),
            right_path: Some(resolve_path(right)),
            base_path: None,
            output_path: None,
            title_left,
            title_right,
            left_branch: None,
            right_branch: None,
            left_display_path: None,
            right_display_path: None,
            left_reveal_path: None,
            right_reveal_path: None,
            repo_root: None,
            left_git_ref: None,
            right_git_ref: None,
            invoked_from_cli: true,
        }),
        Some(CliCommand::Merge {
            local,
            remote,
            base,
            output,
            title_left,
            title_right,
        }) => Ok(LaunchContext {
            mode: LaunchMode::ThreeWay,
            left_path: Some(resolve_path(local)),
            right_path: Some(resolve_path(remote)),
            base_path: Some(resolve_path(base)),
            output_path: Some(resolve_path(output)),
            title_left,
            title_right,
            left_branch: None,
            right_branch: None,
            left_display_path: None,
            right_display_path: None,
            left_reveal_path: None,
            right_reveal_path: None,
            repo_root: None,
            left_git_ref: None,
            right_git_ref: None,
            invoked_from_cli: true,
        }),
        None => match (parsed.left, parsed.right) {
            (Some(left), Some(right)) => Ok(LaunchContext {
                mode: LaunchMode::TwoWay,
                left_path: Some(resolve_path(left)),
                right_path: Some(resolve_path(right)),
                base_path: None,
                output_path: None,
                title_left: parsed.title_left,
                title_right: parsed.title_right,
                left_branch: None,
                right_branch: None,
                left_display_path: None,
                right_display_path: None,
                left_reveal_path: None,
                right_reveal_path: None,
                repo_root: None,
                left_git_ref: None,
                right_git_ref: None,
                invoked_from_cli: true,
            }),
            (Some(left), None) => Ok(LaunchContext {
                mode: LaunchMode::TwoWay,
                left_path: Some(resolve_path(left)),
                right_path: None,
                base_path: None,
                output_path: None,
                title_left: parsed.title_left,
                title_right: parsed.title_right,
                left_branch: None,
                right_branch: None,
                left_display_path: None,
                right_display_path: None,
                left_reveal_path: None,
                right_reveal_path: None,
                repo_root: None,
                left_git_ref: None,
                right_git_ref: None,
                invoked_from_cli: true,
            }),
            _ => Ok(LaunchContext {
                mode: LaunchMode::Empty,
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
                invoked_from_cli: false,
            }),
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
}
