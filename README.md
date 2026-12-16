<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="96" height="96" alt="Nice Diff Logo" />
</p>

<h1 align="center">Nice Diff</h1>

<p align="center">
  <strong>A fast, lightweight, standalone IntelliJ IDEA-style 2-way diff &amp; 3-way merge desktop tool.</strong><br/>
  Built with Tauri v2 (Rust) + React + TypeScript + CodeMirror 6.
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./CHANGELOG.md">Changelog</a> ·
  <a href="./CONTRIBUTING.md">Contributing</a> ·
  <a href="./LICENSE">MIT License</a>
</p>

---

## Why Nice Diff?

IntelliJ IDEA has one of the best code diff and 3-way merge viewers ever built — curved connector ribbons, crisp two-tier inline character highlighting, anchor-mapped synchronized scrolling, Magic Wand conflict auto-resolution, and effortless keyboard navigation (`F7` / `Shift+F7`). However, launching a full IDE just to run `git difftool` or `git mergetool` is heavy and slow.

**Nice Diff** brings IDEA's beloved diff & merge experience into a **~12 MB standalone native desktop app** with instant startup and seamless CLI / Git integration across **macOS, Windows, and Linux**.

### Screenshots

**2-Way Side-by-Side Diff (Darcula Dark)** — semantic Blue (modified) / Green (inserted) / Gray (deleted) coloring, IDEA-style per-character inline highlighting (English & CJK), smooth curved SVG Bezier connectors with zero empty hatched padding, and right-edge overview minimap:

<p align="center">
  <img src="docs/screenshots/diff-side-by-side.png" alt="Nice Diff — 2-Way Side-by-Side Diff (Darcula Dark)" width="100%" />
</p>

**3-Way Merge (`git mergetool`)** — `Local | Result | Remote` layout with dual curved Bezier gutters, red conflict highlighting, `>>` / `<<` / `×` chunk actions, and one-click **Resolve Non-Conflicting** Magic Wand:

<p align="center">
  <img src="docs/screenshots/merge-three-way.png" alt="Nice Diff — 3-Way Merge Tool" width="100%" />
</p>

<details>
<summary><strong>Preview IntelliJ Light Theme</strong></summary>
<br/>
<p align="center">
  <img src="docs/screenshots/diff-light.png" alt="Nice Diff — IntelliJ Light Theme" width="100%" />
</p>
</details>

### How Nice Diff Stands Out

| Aspect | Traditional Diff Tools | Nice Diff |
|---|---|---|
| **Visual Alignment** | Inserts large diagonal-hatched blank voids (`////`), wasting screen space | Keeps both files compact and links hunks with smooth **curved Bezier ribbons** |
| **Change Semantics** | Often colors modifications and insertions in the same flat tint | Clear 3-color semantics (**Blue** modified / **Green** inserted / **Gray** deleted, **Red** merge conflicts) |
| **Inline Precision** | Whole-line highlight or coarse word blocks | **Two-stage character-level highlighting** down to every single character (including CJK & Emoji) |
| **Code Readability** | Plain uncolored text or dated UI | Modern **Darcula Dark & IntelliJ Light** themes with lazy-loaded syntax highlighting (14+ languages) |
| **Startup & Footprint** | Full IDE (~1 GB, slow boot) or legacy commercial desktop suite | **~12 MB native Tauri binary**, instant startup, **MIT open source** |

## Features

### 2-Way File Diff (Read-Only Display)
- **Side-by-Side & Unified Views** with one-click switching.
- **Curved SVG Bezier Connector Ribbons** smoothly linking changed blocks across panes at 60fps.
- **Two-Stage Character-Level Highlighting (IDEA-style)**: pairs corresponding lines inside modified hunks, aligns unchanged words as anchors, and refines changed segments down to every single character (with accurate UTF-16 offsets for CJK & Emoji).
- **Anchor-Mapped Synchronized Scrolling**: keeps unchanged code aligned across panes even across large insertions or deletions.
- **Read-Only Safety**: file diffs are strictly read-only so you never accidentally modify source files while reviewing; includes a dedicated **Blank Text Compare** scratchpad for quick clipboard snippets.
- **Smart Navigation**: automatically jumps to the first difference on open and disables Prev/Next navigation when `≤ 1` difference exists.
- **Hunk Boundary Beautification**: shifts pure insert/delete boundaries onto blank lines for cleaner code hunks.
- **Overview Minimap Ruler**, **Collapsible Unchanged Fragments**, and **Darcula Dark / IntelliJ Light** themes.

### 3-Way Merge (`git mergetool`)
- **Authentic IDEA 3-Pane Layout**: `Local (Read-Only)` | `Result (Editable)` | `Remote (Read-Only)` with dual curved SVG Bezier gutters on both sides.
- **Magic Wand (`Resolve Non-Conflicting`)**: one-click atomic resolution of all `LeftOnly`, `RightOnly`, and `BothSame` changes, leaving only true conflicts highlighted in red.
- **Per-Chunk Conflict Resolution**: `>>` (Accept Local), `<<` (Accept Remote), `×` (Ignore), plus IDEA's **Accept One → Append the Other** workflow to keep both sides in any order, with full `Cmd/Ctrl+Z` undo/redo in the Result pane.
- **Git Exit-Code Contract (`trustExitCode = true`)**: clicking **Apply & Finish** writes `$MERGED` (preserving encoding & line endings) and exits `0`; clicking **Abort** or closing the window exits `1` so Git never silently marks unresolved conflicts as merged.

### Comparison Policies & Languages
- **Whitespace policies**: `Do not ignore`, `Trim whitespaces`, `Ignore whitespaces`, `Ignore whitespaces & empty`.
- **Highlighting levels**: `Highlight chars (IDEA)`, `Highlight words`, `Highlight lines`, `Do not highlight`.
- **Diff algorithms**: `Myers` & `Patience`.
- **Lazy-Loaded Syntax Highlighting**: TypeScript, JavaScript, Rust, Python, Java/Kotlin, Go, C/C++, JSON, YAML, HTML, CSS, Markdown, SQL, and XML.
- **Multi-Encoding Support**: `UTF-8`, `UTF-8 BOM`, `UTF-16LE/BE`, `GB18030`, binary detection, and `LF` / `CRLF` / `CR` preservation.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `F7` / `Alt + Down` | Jump to Next Difference / Unresolved Change |
| `Shift + F7` / `Alt + Up` | Jump to Previous Difference / Unresolved Change |
| `Cmd / Ctrl + F` | Find in active pane |
| `Cmd / Ctrl + Z` / `Shift+Z` | Undo / Redo (Merge Result pane) |
| `Cmd / Ctrl + S` | Apply & Finish (Merge mode) |

## Installation

### Download Prebuilt Installers (GitHub Releases)

Download the latest installer for your OS from the **Releases** page:
- **macOS (Apple Silicon / Intel)**: `.dmg`
- **Windows**: `.exe` (NSIS) or `.msi`
- **Linux**: `.AppImage` or `.deb`

> **macOS note**: For unsigned open-source builds, if macOS Gatekeeper warns on first launch, run:
> ```bash
> xattr -cr "/Applications/Nice Diff.app"
> ```

### Build from Source

Prerequisites: **Node.js `>= 20`**, **Rust** ([rustup](https://rustup.rs/)), and Tauri v2 OS dependencies.

```bash
git clone https://github.com/graysonjphoenix/nicediff.git
cd nicediff

npm install
npm run tauri build
```

> On macOS, to build only the `.app` bundle quickly: `npm run tauri build -- --bundles app`

### Install CLI & macOS App

On macOS, install `Nice Diff.app` into `/Applications` and link `/usr/local/bin/nice-diff` into `.app/Contents/MacOS/nice-diff` (so the Dock shows the real app icon when launched from Git/CLI):

```bash
sudo ./scripts/install-cli.sh --install-app
```

## Git `difftool` & `mergetool` Integration

Configure both in one step:

```bash
# git difftool
git config --global diff.tool nicediff
git config --global difftool.nicediff.cmd 'nice-diff "$LOCAL" "$REMOTE"'
git config --global difftool.prompt false

# git mergetool (3-way merge)
git config --global merge.tool nicediff
git config --global mergetool.nicediff.cmd 'nice-diff merge "$LOCAL" "$REMOTE" "$BASE" "$MERGED"'
git config --global mergetool.nicediff.trustExitCode true
git config --global mergetool.keepBackup false
```

Or add directly to `~/.gitconfig`:

```gitconfig
[diff]
    tool = nicediff
[difftool "nicediff"]
    cmd = nice-diff "$LOCAL" "$REMOTE"
[difftool]
    prompt = false

[merge]
    tool = nicediff
[mergetool "nicediff"]
    cmd = nice-diff merge "$LOCAL" "$REMOTE" "$BASE" "$MERGED"
    trustExitCode = true
[mergetool]
    keepBackup = false
```

CLI usage:

```bash
# 2-way file diff
nice-diff path/to/old.ts path/to/new.ts
nice-diff diff a.rs b.rs --title-left "HEAD" --title-right "Working Tree"

# 3-way merge
nice-diff merge local.ts remote.ts base.ts merged.ts

# Git workflow
git difftool
git mergetool
```

## Architecture

```text
nice-diff-tool/
├── src/                        # React + TypeScript + CodeMirror 6 frontend
│   ├── components/             # Toolbar, DiffWorkspace, MergeWorkspace, CodeEditorPane,
│   │                           # DiffConnectorGutter, MergeConnectorGutter, UnifiedDiffView,
│   │                           # OverviewRuler, EmptyWelcome, GitSetupModal
│   ├── services/tauri.ts       # Tauri IPC wrapper + browser preview fallback
│   ├── utils/                  # Lazy CodeMirror language loader & line-range merge helpers
│   └── styles/themes.css       # Darcula Dark & IntelliJ Light design tokens
├── src-tauri/                  # Tauri v2 Rust backend
│   └── src/
│       ├── cli.rs              # clap CLI parser (diff / merge subcommands)
│       ├── fs_ops.rs           # File I/O, encoding & binary detection, line endings
│       └── diff/
│           ├── two_way.rs      # Myers/Patience diff + boundary beautifier + IDEA char diff
│           └── three_way.rs    # diff3 three-way merge engine (LeftOnly/RightOnly/BothSame/Conflict)
├── scripts/install-cli.sh      # macOS/Linux CLI & .app installer
└── .github/workflows/          # Automated CI & cross-platform GitHub Releases
```

## Roadmap

- [x] **v0.1.0**: Read-only 2-way Side-by-Side & Unified diff, 3-way merge with Magic Wand & dual Bezier gutters, CLI + `git difftool` + `git mergetool`.
- [ ] **v0.2.0**: Recursive Directory Diff tree view & multi-file session tabs.

## License

Released under the [MIT License](./LICENSE).
