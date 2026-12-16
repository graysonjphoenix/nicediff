#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_BUNDLE="${PROJECT_DIR}/src-tauri/target/release/bundle/macos/Nice Diff.app"
BARE_BIN="${PROJECT_DIR}/src-tauri/target/release/nice-diff"
TARGET="/usr/local/bin/nice-diff"
INSTALL_APP=false

for arg in "$@"; do
  case "$arg" in
    --install-app)
      INSTALL_APP=true
      ;;
    -h|--help)
      echo "Usage: ./scripts/install-cli.sh [--install-app] [target-path]"
      echo "  --install-app   Copy Nice Diff.app into /Applications (macOS) before linking CLI"
      exit 0
      ;;
    *)
      TARGET="$arg"
      ;;
  esac
done

if [[ "$(uname -s)" == "Darwin" ]]; then
  if [[ "$INSTALL_APP" == "true" ]]; then
    if [[ ! -d "${APP_BUNDLE}" ]]; then
      echo "macOS bundle not found at ${APP_BUNDLE}"
      echo "Run 'npm run tauri build -- --bundles app' first."
      exit 1
    fi
    echo "Installing Nice Diff.app to /Applications/Nice Diff.app ..."
    rm -rf "/Applications/Nice Diff.app"
    cp -R "${APP_BUNDLE}" "/Applications/"
    BIN_PATH="/Applications/Nice Diff.app/Contents/MacOS/nice-diff"
  elif [[ -x "/Applications/Nice Diff.app/Contents/MacOS/nice-diff" ]]; then
    BIN_PATH="/Applications/Nice Diff.app/Contents/MacOS/nice-diff"
  elif [[ -x "${APP_BUNDLE}/Contents/MacOS/nice-diff" ]]; then
    # Linking into .app/Contents/MacOS ensures macOS displays the app icon in the Dock
    BIN_PATH="${APP_BUNDLE}/Contents/MacOS/nice-diff"
  elif [[ -x "${BARE_BIN}" ]]; then
    BIN_PATH="${BARE_BIN}"
  else
    echo "Release build not found. Run 'npm run tauri build -- --bundles app' first."
    exit 1
  fi
else
  if [[ ! -x "${BARE_BIN}" ]]; then
    echo "Release binary not found at ${BARE_BIN}"
    echo "Run 'npm run tauri build' first."
    exit 1
  fi
  BIN_PATH="${BARE_BIN}"
fi

echo "Linking ${BIN_PATH} -> ${TARGET}"
ln -sf "${BIN_PATH}" "${TARGET}"
echo "Done! Test with: nice-diff --version"
