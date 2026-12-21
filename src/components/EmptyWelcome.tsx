import {
  FileCode2,
  FileText,
  FolderOpen,
  GitMerge,
  History,
  Sparkles,
  Terminal,
} from "lucide-react";

export interface EmptyWelcomeProps {
  leftPath: string | null;
  rightPath: string | null;
  onPickLeft: () => void;
  onPickRight: () => void;
  onCompareSelected: () => void;
  onOpenFileHistory: () => void;
  onOpenBlankScratch: () => void;
  onLoadDemo: () => void;
  onLoadMergeDemo: () => void;
  onOpenGitSetup: () => void;
}

export function EmptyWelcome({
  leftPath,
  rightPath,
  onPickLeft,
  onPickRight,
  onCompareSelected,
  onOpenFileHistory,
  onOpenBlankScratch,
  onLoadDemo,
  onLoadMergeDemo,
  onOpenGitSetup,
}: EmptyWelcomeProps) {
  return (
    <div className="welcome-screen">
      <div className="welcome-card">
        <div className="welcome-header">
          <img
            src="/logo.png"
            alt="Nice Diff"
            width={48}
            height={48}
            style={{ borderRadius: 10, flexShrink: 0 }}
          />
          <div>
            <h1 className="welcome-title">Nice Diff</h1>
            <p className="welcome-subtitle">
              Standalone IntelliJ IDEA-style 2-way diff &amp; 3-way merge tool — fast, lightweight, Git-ready
            </p>
          </div>
        </div>

        <div className="drop-grid">
          <button type="button" className="drop-zone" onClick={onPickLeft}>
            <FolderOpen size={22} color="var(--text-accent)" />
            <span className="drop-zone-label">Left File (Original)</span>
            <span className="drop-zone-path">
              {leftPath ?? "Click to choose left file..."}
            </span>
          </button>

          <button type="button" className="drop-zone" onClick={onPickRight}>
            <FolderOpen size={22} color="var(--diff-insert-border)" />
            <span className="drop-zone-label">Right File (Modified)</span>
            <span className="drop-zone-path">
              {rightPath ?? "Click to choose right file..."}
            </span>
          </button>
        </div>

        <div className="welcome-actions">
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="primary-btn"
              disabled={!leftPath && !rightPath}
              onClick={onCompareSelected}
            >
              <FileCode2 size={15} />
              Compare Files
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={onOpenFileHistory}
              title="Open a single Git-tracked file to trace commit history for any code selection or snippet"
            >
              <History size={14} />
              File Code History
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={onOpenBlankScratch}
            >
              <FileText size={14} />
              Blank Text Compare
            </button>

            <button type="button" className="secondary-btn" onClick={onLoadDemo}>
              <Sparkles size={14} />
              Diff Demo
            </button>

            <button type="button" className="secondary-btn" onClick={onLoadMergeDemo}>
              <GitMerge size={14} />
              3-Way Merge Demo
            </button>
          </div>

          <button type="button" className="secondary-btn" onClick={onOpenGitSetup}>
            <Terminal size={14} />
            Git / CLI Setup
          </button>
        </div>
      </div>
    </div>
  );
}
