import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { getExecutablePath } from "../services/tauri";

export interface GitSetupModalProps {
  onClose: () => void;
}

export function GitSetupModal({ onClose }: GitSetupModalProps) {
  const [exePath, setExePath] = useState("/Applications/Nice Diff.app/Contents/MacOS/nice-diff");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    getExecutablePath().then(setExePath).catch(() => {});
  }, []);

  const symlinkCmd = `sudo ln -sf "${exePath}" /usr/local/bin/nice-diff`;

  const gitOneLiner = `# Configure git difftool
git config --global diff.tool nicediff
git config --global difftool.nicediff.cmd 'nice-diff "$LOCAL" "$REMOTE"'
git config --global difftool.prompt false

# Configure git mergetool (3-way merge)
git config --global merge.tool nicediff
git config --global mergetool.nicediff.cmd 'nice-diff merge "$LOCAL" "$REMOTE" "$BASE" "$MERGED"'
git config --global mergetool.nicediff.trustExitCode true
git config --global mergetool.keepBackup false`;

  const gitConfigSnippet = `[diff]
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
    keepBackup = false`;

  const cliExamples = `# Compare two files (read-only 2-way diff)
nice-diff path/to/old.ts path/to/new.ts

# Three-way merge (Local | Result | Remote)
nice-diff merge local.ts remote.ts base.ts merged.ts

# Single-file Code History & Git Pickaxe (-S)
nice-diff history src/app.ts
nice-diff history src/app.ts:40-65
nice-diff history src/app.ts -S "downloadDimensionDetail"

# Run with Git
git difftool
git mergetool`;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>CLI, git difftool &amp; git mergetool Setup</h3>
          <button
            type="button"
            className="tb-btn icon-only"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 6,
              }}
            >
              <strong>1. Install CLI symlink (macOS / Linux)</strong>
              <button
                type="button"
                className="mini-btn"
                onClick={() => copyText("sym", symlinkCmd)}
              >
                {copiedId === "sym" ? <Check size={12} /> : <Copy size={12} />}
                {copiedId === "sym" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="code-block">{symlinkCmd}</pre>
          </div>

          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 6,
              }}
            >
              <strong>2. Configure Git difftool &amp; mergetool (one-step)</strong>
              <button
                type="button"
                className="mini-btn"
                onClick={() => copyText("one", gitOneLiner)}
              >
                {copiedId === "one" ? <Check size={12} /> : <Copy size={12} />}
                {copiedId === "one" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="code-block">{gitOneLiner}</pre>
          </div>

          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 6,
              }}
            >
              <strong>Or add manually to ~/.gitconfig</strong>
              <button
                type="button"
                className="mini-btn"
                onClick={() => copyText("git", gitConfigSnippet)}
              >
                {copiedId === "git" ? <Check size={12} /> : <Copy size={12} />}
                {copiedId === "git" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="code-block">{gitConfigSnippet}</pre>
          </div>

          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 6,
              }}
            >
              <strong>3. Command-line usage</strong>
              <button
                type="button"
                className="mini-btn"
                onClick={() => copyText("cli", cliExamples)}
              >
                {copiedId === "cli" ? <Check size={12} /> : <Copy size={12} />}
                {copiedId === "cli" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="code-block">{cliExamples}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
