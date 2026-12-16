# Contributing to Nice Diff

Thank you for your interest in contributing to **Nice Diff**!

## Development Setup

1. Install [Node.js >= 20](https://nodejs.org/) and [Rust](https://rustup.rs/).
2. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
3. Launch the desktop app in live-reload development mode:
   ```bash
   npm run tauri dev
   ```

## Testing & Verification

Before opening a pull request, please make sure all checks pass cleanly:

```bash
# Frontend TypeScript check & production build
npm run build

# Rust diff engine, file I/O, and CLI unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Optional: Rust lint & formatting
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## Codebase Guidelines

- **Rust Backend (`src-tauri/src/`)**: Keep diff algorithms (`diff/two_way.rs`, `diff/three_way.rs`) pure and thoroughly unit-tested, independent of Tauri window state. Remember that CodeMirror uses UTF-16 code units for column offsets.
- **Frontend (`src/`)**: Keep diff viewer components read-only for files; future merge editing capabilities should be scoped explicitly to merge sessions.
- **Cross-platform**: Avoid OS-specific assumptions in core diff/UI logic so macOS, Windows, and Linux stay first-class citizens.

## Roadmap Ideas Welcome

- 3-way merge (`Local | Result | Remote`) with automatic simple-conflict resolution
- Recursive directory diff view
- Additional syntax highlighting grammars or custom theme presets
- Windows / Linux installer polish
