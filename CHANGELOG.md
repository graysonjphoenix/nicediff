# Changelog

All notable changes to **Nice Diff** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
