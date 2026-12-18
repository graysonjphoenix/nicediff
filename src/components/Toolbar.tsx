import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Columns2,
  FoldVertical,
  Home,
  Link2,
  Moon,
  RefreshCw,
  Rows2,
  Sun,
  Terminal,
  WrapText,
} from "lucide-react";
import type {
  DiffAlgorithm,
  DiffOptions,
  HighlightPolicy,
  IgnorePolicy,
  ThemeMode,
  ViewMode,
} from "../types/diff";
import type { FontSettings } from "../utils/prefs";
import { FontSettingsPopover } from "./FontSettingsPopover";

export interface ToolbarProps {
  totalHunks: number;
  activeHunkIndex: number;
  viewMode: ViewMode;
  options: DiffOptions;
  syncScroll: boolean;
  collapseUnchanged: boolean;
  wordWrap: boolean;
  theme: ThemeMode;
  fontSettings: FontSettings;
  canReload: boolean;
  onPrevDiff: () => void;
  onNextDiff: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onOptionsChange: (patch: Partial<DiffOptions>) => void;
  onFontSettingsChange: (patch: Partial<FontSettings>) => void;
  onToggleSyncScroll: () => void;
  onToggleCollapseUnchanged: () => void;
  onToggleWordWrap: () => void;
  onSwapSides: () => void;
  onReloadFiles: () => void;
  onToggleTheme: () => void;
  onOpenGitModal: () => void;
  onReturnWelcome: () => void;
}

export function Toolbar({
  totalHunks,
  activeHunkIndex,
  viewMode,
  options,
  syncScroll,
  collapseUnchanged,
  wordWrap,
  theme,
  fontSettings,
  canReload,
  onPrevDiff,
  onNextDiff,
  onViewModeChange,
  onOptionsChange,
  onFontSettingsChange,
  onToggleSyncScroll,
  onToggleCollapseUnchanged,
  onToggleWordWrap,
  onSwapSides,
  onReloadFiles,
  onToggleTheme,
  onOpenGitModal,
  onReturnWelcome,
}: ToolbarProps) {
  return (
    <header className="toolbar">
      <div className="toolbar-group">
        <button
          type="button"
          className="tb-btn icon-only"
          title="Welcome / Open Files"
          onClick={onReturnWelcome}
        >
          <Home size={15} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="tb-btn icon-only"
          title={
            totalHunks <= 1
              ? "Previous Difference (unavailable: fewer than 2 differences)"
              : "Previous Difference (Shift+F7 / Alt+Up)"
          }
          disabled={totalHunks <= 1}
          onClick={onPrevDiff}
        >
          <ArrowUp size={15} />
        </button>
        <button
          type="button"
          className="tb-btn icon-only"
          title={
            totalHunks <= 1
              ? "Next Difference (unavailable: fewer than 2 differences)"
              : "Next Difference (F7 / Alt+Down)"
          }
          disabled={totalHunks <= 1}
          onClick={onNextDiff}
        >
          <ArrowDown size={15} />
        </button>

        <span className="hunk-counter">
          {totalHunks === 0
            ? "Identical"
            : `${activeHunkIndex >= 0 ? activeHunkIndex + 1 : 0} / ${totalHunks}`}
        </span>

        <div className="toolbar-divider" />

        <div className="segmented" role="group" aria-label="Diff view mode">
          <button
            type="button"
            className={viewMode === "side-by-side" ? "active" : ""}
            onClick={() => onViewModeChange("side-by-side")}
            title="Side-by-Side Viewer"
          >
            <Columns2 size={13} />
            Side-by-Side
          </button>
          <button
            type="button"
            className={viewMode === "unified" ? "active" : ""}
            onClick={() => onViewModeChange("unified")}
            title="Unified Viewer"
          >
            <Rows2 size={13} />
            Unified
          </button>
        </div>

        <div className="toolbar-divider" />

        <select
          className="tb-select"
          title="Whitespace ignore policy"
          value={options.ignorePolicy}
          onChange={(e) =>
            onOptionsChange({ ignorePolicy: e.target.value as IgnorePolicy })
          }
        >
          <option value="none">Do not ignore</option>
          <option value="trim">Trim whitespaces</option>
          <option value="ignore_whitespace">Ignore whitespaces</option>
          <option value="ignore_whitespace_and_empty">
            Ignore whitespaces &amp; empty
          </option>
        </select>

        <select
          className="tb-select"
          title="Highlighting level"
          value={options.highlightPolicy}
          onChange={(e) =>
            onOptionsChange({ highlightPolicy: e.target.value as HighlightPolicy })
          }
        >
          <option value="chars">Highlight chars (IDEA)</option>
          <option value="words">Highlight words</option>
          <option value="lines">Highlight lines</option>
          <option value="none">Do not highlight</option>
        </select>

        <select
          className="tb-select"
          title="Diff algorithm"
          value={options.algorithm}
          onChange={(e) =>
            onOptionsChange({ algorithm: e.target.value as DiffAlgorithm })
          }
        >
          <option value="myers">Myers</option>
          <option value="patience">Patience</option>
        </select>
      </div>

      <div className="toolbar-group">
        {viewMode === "side-by-side" && (
          <button
            type="button"
            className={`tb-btn icon-only${syncScroll ? " active" : ""}`}
            title="Synchronize Scrolling"
            onClick={onToggleSyncScroll}
          >
            <Link2 size={15} />
          </button>
        )}

        <button
          type="button"
          className={`tb-btn icon-only${collapseUnchanged ? " active" : ""}`}
          title="Collapse Unchanged Fragments"
          onClick={onToggleCollapseUnchanged}
        >
          <FoldVertical size={15} />
        </button>

        <button
          type="button"
          className={`tb-btn icon-only${wordWrap ? " active" : ""}`}
          title="Toggle Soft Wraps"
          onClick={onToggleWordWrap}
        >
          <WrapText size={15} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="tb-btn icon-only"
          title="Swap Sides"
          onClick={onSwapSides}
        >
          <ArrowLeftRight size={15} />
        </button>

        <button
          type="button"
          className="tb-btn icon-only"
          title="Reload Files from Disk"
          disabled={!canReload}
          onClick={onReloadFiles}
        >
          <RefreshCw size={14} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="tb-btn"
          title="Configure CLI & git difftool"
          onClick={onOpenGitModal}
        >
          <Terminal size={14} />
          Git / CLI
        </button>

        <FontSettingsPopover
          fontSettings={fontSettings}
          onChange={onFontSettingsChange}
        />

        <button
          type="button"
          className="tb-btn icon-only"
          title={`Switch to ${theme === "dark" ? "IntelliJ Light" : "Darcula Dark"} theme`}
          onClick={onToggleTheme}
        >
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
}
