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

### Screenshots & Feature Highlights

**1. 2-Way Side-by-Side Diff (Darcula Dark)** — automatic Git branch badges (`main (HEAD)` vs `feature/...`), semantic Blue (modified) / Green (inserted) / Gray (deleted) coloring, IDEA-style per-character inline highlighting (English & CJK), bundled **JetBrains Mono** with ligatures, Retina `<canvas>` curved Bezier connectors with zero empty hatched padding, and right-edge overview minimap:

<p align="center">
  <img src="docs/screenshots/diff-side-by-side.png" alt="Nice Diff — 2-Way Side-by-Side Diff (Darcula Dark)" width="100%" />
</p>

**2. 3-Way Merge (`git mergetool`)** — `Local | Result | Remote` layout with dual curved Bezier gutters, red conflict highlighting with char/word/line granularity, `>>` / `<<` / `×` chunk actions, IDEA diagonal append arrows (`↘`/`↙`) to keep both sides, one-click **Resolve Non-Conflicting** Magic Wand, and unified Undo/Redo:

<p align="center">
  <img src="docs/screenshots/merge-three-way.png" alt="Nice Diff — 3-Way Merge Tool" width="100%" />
</p>

**3. Standalone File Code History (`nice-diff history <file>`)** — inspect any file's complete Git commit history (`git log --follow`) in a unified full-window 4-tab workspace (`File History` | `Code` | `Selection (-L)` | `Code Search (-S)`), with draggable persistent splitters, branch switcher, `Changes Only` context folding, and Retina curved Bezier connector ribbons:

<p align="center">
  <img src="docs/screenshots/file-history.png" alt="Nice Diff — Standalone File Code History" width="100%" />
</p>

**4. Show History for Selection (`Right-Click` / `Cmd+Shift+H`)** — select any lines in any Diff or Merge pane to trace their exact Git commit history (`git log -L`) against that pane's branch/ref (`HEAD`, `<branch>`, or `MERGE_HEAD`), with automatic working-tree line mapping, `-S` Pickaxe fallback, and synchronized Side-by-Side curved Bezier ribbon diffs:

<p align="center">
  <img src="docs/screenshots/selection-history.png" alt="Nice Diff — Show History for Selection" width="100%" />
</p>

**5. Full Commit Inspector** — click **Full Commit** (or double-click any commit row) inside the history view to inspect every affected file (`M` / `A` / `D` / `R` badges & `+add -del` stats) with resizable Changed Files sidebar, full-file synchronized Side-by-Side ribbon diff, and `↑` / `↓` change navigation:

<p align="center">
  <img src="docs/screenshots/full-commit.png" alt="Nice Diff — Full Commit Inspector" width="100%" />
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
| **Visual Alignment** | Inserts large diagonal-hatched blank voids (`////`), wasting screen space | Keeps both files compact and links hunks with smooth **Retina curved Bezier ribbons** |
| **Change Semantics** | Often colors modifications and insertions in the same flat tint | Clear 3-color semantics (**Blue** modified / **Green** inserted / **Gray** deleted, **Red** merge conflicts) |
| **Inline Precision** | Whole-line highlight or coarse word blocks | **Two-stage character-level highlighting** down to every single character (including CJK & Emoji) |
| **Git Intelligence** | Raw `/tmp/git-blob-xxx` paths, no history lookup | **Branch pills**, hover full path + Reveal in Finder, **Show History for Selection** & **Full Commit Inspector** |
| **Typography & Themes** | Dated UI or plain system monospace | **Darcula Dark & IntelliJ Light**, **bundled JetBrains Mono** + live custom font / size / ligatures popover, 14+ syntax grammars |
| **Startup & Footprint** | Full IDE (~1 GB, slow boot) or paid commercial suite | **~13 MB native Tauri binary**, instant startup, **MIT open source** |

## Features

### 2-Way File Diff (Read-Only Display)
- **Side-by-Side & Unified Views** with one-click switching.
- **Retina `<canvas>` Curved Bezier Connector Ribbons** smoothly linking changed blocks across panes at 60fps with zero tile tearing.
- **Two-Stage Character-Level Highlighting (IDEA-style)**: pairs corresponding lines inside modified hunks, aligns unchanged words as anchors, and refines changed segments down to every single character (with accurate UTF-16 offsets for CJK & Emoji).
- **Vertical & Horizontal Synchronized Scrolling**: anchor-mapped vertical alignment plus simultaneous horizontal scroll sync across panes.
- **Git-Aware Headers**: replaces `/tmp/git-blob-...` paths with clean branch badges (`main (HEAD)`, `feature/...`), shows full file paths on hover, and opens the file's directory in Finder / Explorer with one click.
- **Read-Only Safety**: file diffs are strictly read-only so you never accidentally modify source files while reviewing; includes a dedicated **Blank Text Compare** scratchpad for quick clipboard snippets.
- **Smart Navigation & Beautification**: auto-jumps to the first difference on open, disables Prev/Next when `≤ 1` difference exists, and aligns insert/delete boundaries onto blank lines.

### 3-Way Merge (`git mergetool`)
- **Authentic IDEA 3-Pane Layout**: `Local (Read-Only)` | `Result (Editable)` | `Remote (Read-Only)` with dual Retina curved Bezier gutters on both sides.
- **Magic Wand (`Resolve Non-Conflicting`)**: one-click atomic resolution of all `LeftOnly`, `RightOnly`, and `BothSame` changes, leaving only true conflicts highlighted in red.
- **Per-Chunk Conflict Resolution**: `>>` (Accept Local), `<<` (Accept Remote), `×` (Ignore), **IDEA diagonal append arrows (`↘`/`↙`)** after accepting one side to keep both in any order, and automatic dual-side resolution with subtle dotted guides when the opposite side is empty/deleted.
- **Unified Undo / Redo & Persistent Preferences**: `Cmd/Ctrl+Z` and `Cmd/Ctrl+Shift+Z` atomically restore both Result text and chunk ribbon states; highlighting granularity, theme, and typography persist across multi-file `git mergetool` runs.
- **Git Exit-Code Contract (`trustExitCode = true`)**: clicking **Apply & Finish** writes `$MERGED` (preserving encoding & line endings) and exits `0`; clicking **Abort** or closing the window exits `1` so Git never silently marks unresolved conflicts as merged.

### Standalone File History, Selection History & Full Commit Inspector
- **Standalone Single-File History Workspace (`nice-diff history`)**: Open any Git-tracked file directly from CLI (`nice-diff history <file>`, `nice-diff history <file>:40-65`, `nice-diff history <file> -S "snippet"`), Welcome screen, or single-file drag-and-drop — featuring a unified full-window 4-tab layout (`File History` | `Code` | `Selection (-L)` | `Code Search (-S)`), branch/ref switcher, live line Git Blame pill, and one-click `Diff vs HEAD` / `Compare w/ Current`.
- **Whole-File History (`git log --follow`)**: Browse all commits touching a file across renames (`A/M/R` badges), with collapsible unchanged context (`Changes Only` / `Full File`) and Retina curved Bezier connector ribbons linking compact before/after panes.
- **Show History for Selection + Auto Line Mapping + Pickaxe (`-S`)**: Right-click any selected lines (or press `Cmd/Ctrl + Shift + H`) in Diff, Merge, or Code view to trace `git log -L` on that exact branch/ref — automatically remapping shifted working-tree lines back to `<git_ref>`, with one-click Git Pickaxe (`-S`) content search across this file or the whole repository when lines are uncommitted/moved/deleted.
- **Full Commit Inspector & Resizable Splitters**: Toggle **Full Commit** (or double-click any commit row) to browse every changed file (`A/M/D/R` badges + `+add -del` stats), with draggable, persisted splitters between the Commit Table, Changed Files sidebar, and Ribbon Diff viewer.

### Typography, Comparison Policies & Languages
- **Bundled JetBrains Mono + Live Typography Popover**: ships with official **JetBrains Mono** (SIL OFL 1.1) out of the box, plus a toolbar popover (`T`) to switch presets (`SF Mono`, `Menlo`, `Fira Code`, `Cascadia Code`, `Consolas`), enter **any custom locally installed font** (e.g. `Berkeley Mono`, `Maple Mono`), adjust font size (`10px–22px`), and toggle programming ligatures (`=> != ===`).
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
| `Cmd / Ctrl + Shift + H` | Show Git History for Selected Lines |
| `Cmd / Ctrl + F` | Find in active pane |
| `Cmd / Ctrl + Z` / `Shift+Z` | Undo / Redo (Merge Result pane & chunk states) |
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

# Standalone Git code history (whole file, line range, or -S pickaxe search)
nice-diff history src/app.ts
nice-diff history src/app.ts:40-65
nice-diff history src/app.ts -S "downloadDimensionDetail"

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

Bundled [JetBrains Mono](https://www.jetbrains.com/lp/mono/) font files (`src/assets/fonts/jetbrains-mono/`) are licensed under the [SIL Open Font License 1.1](./src/assets/fonts/jetbrains-mono/OFL.txt).
