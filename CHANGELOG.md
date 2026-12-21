# Changelog

All notable changes to **Nice Diff** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.6] - 2026-12-21

### Fixed
- **Zero Windows Console Flashes (`CREATE_NO_WINDOW`)**: Centralized all Git subprocess invocations through a unified `git_command()` helper with `CREATE_NO_WINDOW (0x0800_0000)` on Windows, completely eliminating transient `cmd` / `conhost.exe` console windows flashing during diffs, merges, branch detection, blame lookups, and history queries.
- **Non-Blocking UI on Windows & Large Repos**: Converted all 13 I/O, Git, and diff/merge Tauri IPC commands to `async fn` running on background worker threads (`tauri::async_runtime::spawn_blocking`), preventing UI freezes and WebView2 input lag while Git or file operations execute.

### Changed
- **Faster Windows Git Subprocess Performance**:
  - Replaced the up-to-80 sequential `git rev-parse` branch detection loop with a single batched `git cat-file --batch-check` call (dramatically accelerating `git difftool` startup on Windows).
  - Parsed `author-time` and `author-tz` directly from `git blame --porcelain` in pure Rust instead of spawning an extra `git show` process on every cursor click.
  - Added in-memory caching for the most recently read Git blob to avoid redundant `git show` calls when navigating within the same file.
- **Smoother History Diff Scrolling in WebView2**: Cached left/right row DOM element lists and pre-resolved ribbon CSS theme colors in `SyncedSideBySideView`, avoiding repeated `querySelectorAll` scans on every scroll frame.

## [0.1.5] - 2026-12-21

### Added
- **Standalone File Code History Workspace**: Launch single-file Git history directly without opening a diff or merge first — via CLI (`nice-diff history <file>`, `nice-diff history <file>:40-65`, `nice-diff history <file> -S "query"`, or `nice-diff <file>`), the Welcome screen's **File Code History** button, or by dragging a single file onto the window. Uses a unified full-window 4-tab workspace (`File History` | `Code` | `Selection (-L)` | `Code Search (-S)`) with branch/ref switching, live current-line Git Blame pill, and one-click `Diff vs HEAD` / `Compare w/ Current` handoff into 2-Way Diff.
- **Whole-File Commit History (`git log --follow`)**: Browse every commit that touched a file across renames with `A`/`M`/`R` status badges, lazy-loaded & cached full-file diffs, merge-commit `^2` parent fallback, and default collapsible unchanged context (`Changes Only` / `Full File` toggle + expandable `⋯ N unchanged lines ⋯` dividers).
- **Automatic Working-Tree Line Mapping & Git Pickaxe (`-S`) Content Search**: Automatically diffs edited working-tree or merge-result buffers against `<git_ref>` to remap shifted editor line numbers before running `git log -L` (displaying an auto-mapping banner). When lines are purely uncommitted additions or deleted/moved code, switch seamlessly to `Code Search (-S)` (across **This File** or **Whole Repo**) with smart snippet pre-filling.
- **Retina Curved Bezier Ribbons in History Diffs**: Upgraded the History & Full Commit Side-by-Side diff viewer to compact panes (zero empty placeholder voids) linked by a 36px Retina `<canvas>` cubic-Bezier ribbon gutter with anchor-mapped vertical scroll sync, 1:1 horizontal scroll sync, hairline insert/delete markers, and clickable ribbons.
- **Draggable Resizable Splitters with Persistent Layout**: Added smooth drag-to-resize splitters between the Commit Table and Diff Pane (vertical) and between the Changed Files sidebar and Diff Pane in Full Commit mode (horizontal), with double-click reset and automatic `localStorage` persistence.

## [0.1.4] - 2026-12-18

### Added
- **Show History for Selection (IDEA-Style Modal)**: Right-click any selected lines (or press `Cmd/Ctrl + Shift + H`) in any 2-Way Diff or 3-Way Merge pane to trace their exact Git commit history (`git log -L`) against that pane's Git ref (`HEAD`, `<branch>`, or `MERGE_HEAD`). Features a top commit table (`↑`/`↓` keyboard navigation & `Load More` pagination), sticky line numbers, synchronized vertical & horizontal Side-by-Side char-level diff, and Unified patch preview.
- **Full Commit Inspector**: Toggle **Full Commit** (or double-click any commit row) inside the history modal to inspect every affected file in that commit (`A` / `M` / `D` / `R` status badges, `+add -del` diff stats, current-file indicator) with full-file synchronized Side-by-Side / Unified diff and `↑` / `↓` change navigation.
- **Bundled JetBrains Mono & Editor Typography Popover**: Ships official **JetBrains Mono** (`Regular` / `Medium` / `Bold`, SIL OFL 1.1) out of the box, paired with a toolbar typography popover (`T`) supporting preset fonts, custom locally installed system fonts (e.g. `Berkeley Mono`, `Maple Mono`), font size (`10px–22px`), and programming ligatures (`=> != ===`) with automatic preference persistence and live ribbon re-alignment.
- **Updated Feature Showcase & Retina Screenshots**: Refreshed English and Chinese READMEs with 5 Retina 2x screenshots covering 2-Way Diff, 3-Way Merge, Show History for Selection, Full Commit Inspector, and IntelliJ Light theme.

### Fixed
- **Canvas Connector Resize Alignment**: Added `ResizeObserver` and exact pixel canvas height binding to `DiffConnectorGutter` and `MergeConnectorGutter` so curved Bezier ribbons never stretch or shift vertically during initial flex layout or window resize.
- **History Modal Scrollbars**: Replaced per-row horizontal overflow cells with dedicated left/right synchronized scroll panes, eliminating stacked per-line scrollbars.

## [0.1.3] - 2026-12-17

### Added
- **Synchronized Horizontal Scrolling**: When `Sync Scroll` is enabled, both vertical (`scrollTop`) and horizontal (`scrollLeft`) scrolling synchronize smoothly across panes in 2-Way Diff and 3-Way Merge, making long code lines effortless to compare.
- **Full-Path Hover Tooltip & Reveal in File Manager**: Hovering over a filename or path displays an instant floating tooltip with the complete path, paired with a one-click Reveal in Finder / Explorer / File Manager button (`open -R` / `explorer /select,` / `xdg-open`). Git temporary blobs automatically map back to the real working-tree source file.
- **IDEA-Style Empty-Side Conflict Auto-Resolution & Dotted Guides**: In 3-Way Merge, when one side of a conflict is empty (modify-vs-delete), accepting either side resolves the entire conflict immediately without requiring an extra `×` click, leaving a subtle dotted alignment guide line just like IntelliJ IDEA.

## [0.1.2] - 2026-12-17

### Added
- **3-Way Merge Inline Highlighting & Policy Switcher**: Added `Highlight chars (IDEA)` / `Highlight words` / `Highlight lines` / `Do not highlight` selector to the 3-Way Merge toolbar, with character-level inline highlights inside both non-conflicting and red conflict blocks (preserving all resolved chunks and edits when switching modes).
- **Persistent Viewer Preferences**: Automatically remembers highlight policy, whitespace policy, diff algorithm, view mode, theme, sync scroll, collapse unchanged, and soft wrap across multi-file `git difftool` / `git mergetool` runs and future launches.

### Fixed
- **Unified 3-Way Merge Undo / Redo**: Replaced text-only CodeMirror undo in Merge mode with a unified snapshot history stack that atomically restores center text, chunk resolution states, curved connector ribbons, diagonal append arrows, and `×` Ignore actions via `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` (or header buttons) regardless of focus.
- **Immediate Merge Ribbon Refresh & Canvas Connectors**: Replaced SVG gutter ribbons with full-buffer Retina HTML5 Canvas in both 2-Way Diff and 3-Way Merge (eliminating macOS WKWebView 256px tile-tearing / split-ribbon glitches) and scheduled redraws strictly after CodeMirror 6 post-edit DOM measurement (`requestMeasure`).

## [0.1.1] - 2026-12-17

### Added
- **Git Branch Badges & Clean Paths**: Automatically detects Git branch/ref names (e.g., `feature`, `master (Working Tree)`, incoming merge branch) and repo-relative paths when launched via `git difftool` or `git mergetool`, replacing temporary `/tmp/.../git-blob-*` paths in pane headers.
- **IDEA-Style Diagonal Append Arrows**: In 3-Way Merge conflicts, once one side is accepted, the opposite side's apply icon changes to a 45° diagonal-down double-chevron (`↘` / `↙`) indicating "Append below (keep both)".
- Official Retina screenshots and feature comparison tables in English and Chinese READMEs.

### Fixed
- **3-Way Merge Scroll Sync**: Fixed scroll-fighting and jumping when scrolling inside the center Result pane by separating layout-redraw callbacks from DOM scroll sync, tracking the active user-scrolled pane, and upgrading 3-way sync to line-anchor mapping.
- **Syntax Highlighting with Custom Titles**: Fixed language detection when pane titles include parenthesized suffixes (e.g. `task_runner.ts (HEAD)`).

## [0.1.0] - 2026-12-16

### Added
- Standalone cross-platform desktop diff & merge tool built with Tauri v2 (Rust) + React + TypeScript + CodeMirror 6.
- **2-Way Diff Viewer**:
  - IntelliJ IDEA-inspired Side-by-Side and Unified views with Darcula Dark and IntelliJ Light themes.
  - Smooth SVG cubic-Bezier connector ribbons synchronized at 60fps across scroll and resize.
  - Two-stage IDEA-style inline character-level diffing (line pairing → word anchors → UTF-16 character refinement) with full CJK and Emoji support.
  - Hunk boundary beautification heuristic aligning pure insertions/deletions to blank-line boundaries.
  - Anchor-mapped piece-wise linear synchronized scrolling.
  - Strict read-only file diff mode plus a dedicated Blank Text Compare scratchpad.
  - Automatic jump to the first difference on open and disabled Prev/Next navigation when `≤ 1` difference exists.
  - Overview minimap ruler, collapsible unchanged code blocks, and lazy-loaded syntax highlighting for 14+ languages.
- **3-Way Merge Tool (`git mergetool`)**:
  - Three-pane IDEA layout (`Local | Result | Remote`) with dual curved Bezier connectors and red conflict highlighting.
  - diff3 three-way merge engine (`LeftOnly`, `RightOnly`, `BothSame`, `Conflict`) in Rust.
  - Magic Wand (`Resolve Non-Conflicting`) for one-click atomic resolution of all non-conflicting changes.
  - Per-chunk `>>` (Accept Local), `<<` (Accept Remote), `×` (Ignore), and Accept-then-Append-Both workflow with undo/redo.
  - Clean `git mergetool` exit-code handling (`0` on Apply & Finish, `1` on Abort or window close without applying).
- **CLI, Encodings & Release Automation**:
  - Multi-encoding file detection (`UTF-8`, `UTF-8 BOM`, `UTF-16LE/BE`, `GB18030`), binary detection, and `LF` / `CRLF` / `CR` preservation.
  - CLI (`nice-diff <left> <right>`, `nice-diff diff`, `nice-diff merge`), `git difftool` & `git mergetool` setup modal, macOS `.app` installer script, and GitHub Actions CI + cross-platform Release workflows.
