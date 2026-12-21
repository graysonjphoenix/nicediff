import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extension } from "@codemirror/state";
import {
  FileClock,
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  History,
  Home,
  Lock,
  Moon,
  Search,
  SearchCode,
  Sun,
  Terminal,
  WrapText,
} from "lucide-react";
import { openSearchPanel } from "@codemirror/search";
import {
  getFileGitInfo,
  getGitFileAtRef,
  getLineBlame,
  isTauriRuntime,
  revealInFolder,
} from "../services/tauri";
import type {
  FileGitInfo,
  LineBlameInfo,
  PaneFileState,
  ThemeMode,
} from "../types/diff";
import { detectLanguageMeta, loadLanguageExtension } from "../utils/language";
import type { FontSettings } from "../utils/prefs";
import {
  CodeEditorPane,
  type EditorContextMenuPayload,
  type EditorPaneHandle,
} from "./CodeEditorPane";
import {
  EditorContextMenu,
  type EditorContextMenuState,
} from "./EditorContextMenu";
import { FontSettingsPopover } from "./FontSettingsPopover";
import { PathHoverLabel } from "./PathHoverLabel";
import {
  SelectionHistoryModal,
  type CompareCommitPayload,
} from "./SelectionHistoryModal";

export type HistoryWorkspaceTab = "file" | "code" | "lines" | "search";

export interface FileHistoryWorkspaceProps {
  file: PaneFileState;
  initialTab?: HistoryWorkspaceTab;
  initialStartLine?: number;
  initialEndLine?: number;
  initialSearchQuery?: string;
  theme: ThemeMode;
  wordWrap: boolean;
  fontSettings: FontSettings;
  onFontSettingsChange: (patch: Partial<FontSettings>) => void;
  onToggleWordWrap: () => void;
  onToggleTheme: () => void;
  onOpenGitModal: () => void;
  onReturnWelcome: () => void;
  onPickAnotherFile: () => void;
  onCompareWithRef: (params: {
    repoRoot: string;
    gitRef: string;
    relPath: string;
    branchLabel: string;
  }) => void;
  onCompareCommitWithCurrent: (payload: CompareCommitPayload) => void;
}

const EMPTY_HUNKS: never[] = [];
const EMPTY_BLOCKS: never[] = [];
const EMPTY_SET = new Set<string>();

export function FileHistoryWorkspace({
  file,
  initialTab = "file",
  initialStartLine = 1,
  initialEndLine = 1,
  initialSearchQuery = "",
  theme,
  wordWrap,
  fontSettings,
  onFontSettingsChange,
  onToggleWordWrap,
  onToggleTheme,
  onOpenGitModal,
  onReturnWelcome,
  onPickAnotherFile,
  onCompareWithRef,
  onCompareCommitWithCurrent,
}: FileHistoryWorkspaceProps) {
  const editorRef = useRef<EditorPaneHandle | null>(null);
  const [activeTab, setActiveTab] = useState<HistoryWorkspaceTab>(initialTab);
  const [embeddedScope, setEmbeddedScope] = useState<"selection" | "commit">(
    "selection"
  );
  const [searchSeed, setSearchSeed] = useState(initialSearchQuery);

  const [gitInfo, setGitInfo] = useState<FileGitInfo | null>(null);
  const [activeRef, setActiveRef] = useState<string>(
    file.gitRef && file.gitRef !== "HEAD" ? file.gitRef : "__WORKING__"
  );
  const [displayedContent, setDisplayedContent] = useState<string>(file.content);
  const [refError, setRefError] = useState<string | null>(null);
  const [selection, setSelection] = useState<{
    startLine: number;
    endLine: number;
    selectedText: string;
  }>({
    startLine: initialStartLine,
    endLine: initialEndLine,
    selectedText: "",
  });
  const [lineBlame, setLineBlame] = useState<LineBlameInfo | null>(null);
  const [contextMenu, setContextMenu] = useState<EditorContextMenuState | null>(
    null
  );

  // Sync when opening a new file
  useEffect(() => {
    setDisplayedContent(file.content);
    setActiveRef(
      file.gitRef && file.gitRef !== "HEAD" ? file.gitRef : "__WORKING__"
    );
    setRefError(null);
    setActiveTab(initialTab);
    setEmbeddedScope("selection");
    setSearchSeed(initialSearchQuery);
    setSelection({
      startLine: initialStartLine,
      endLine: initialEndLine,
      selectedText: "",
    });
    setLineBlame(null);
  }, [
    file.path,
    file.content,
    file.gitRef,
    initialTab,
    initialStartLine,
    initialEndLine,
    initialSearchQuery,
  ]);

  // Discover Git repo, relative path, and local branches for the file
  useEffect(() => {
    const target = file.revealPath ?? file.path;
    if (!target) {
      setGitInfo(null);
      return;
    }
    let cancelled = false;
    getFileGitInfo(target)
      .then((info) => {
        if (!cancelled) setGitInfo(info);
      })
      .catch(() => {
        if (!cancelled) setGitInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [file.path, file.revealPath]);

  // Load content when user switches to a specific branch ref
  useEffect(() => {
    if (activeRef === "__WORKING__") {
      setDisplayedContent(file.content);
      setRefError(null);
      return;
    }
    if (!gitInfo) return;
    let cancelled = false;
    getGitFileAtRef(gitInfo.repoRoot, activeRef, gitInfo.relPath)
      .then((text) => {
        if (!cancelled) {
          setDisplayedContent(text);
          setRefError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setRefError(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [activeRef, gitInfo, file.content]);

  // Lightweight debounced Git Blame for the active cursor line (when browsing Code tab)
  useEffect(() => {
    if (activeTab !== "code" || !gitInfo) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const targetRef = activeRef === "__WORKING__" ? "HEAD" : activeRef;
      const curContent = activeRef === "__WORKING__" ? displayedContent : null;
      getLineBlame(
        gitInfo.repoRoot,
        gitInfo.relPath,
        targetRef,
        selection.startLine,
        curContent
      )
        .then((info) => {
          if (!cancelled) setLineBlame(info);
        })
        .catch(() => {
          if (!cancelled) setLineBlame(null);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, gitInfo, activeRef, selection.startLine, displayedContent]);

  const langMeta = useMemo(
    () => detectLanguageMeta(file.path ?? file.title),
    [file.path, file.title]
  );
  const [langExt, setLangExt] = useState<Extension | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadLanguageExtension(langMeta.key).then((ext) => {
      if (!cancelled) setLangExt(ext);
    });
    return () => {
      cancelled = true;
    };
  }, [langMeta.key]);

  const effectiveGitRef = activeRef === "__WORKING__" ? "HEAD" : activeRef;
  const branchBadgeLabel =
    activeRef === "__WORKING__"
      ? gitInfo?.currentBranch
        ? `${gitInfo.currentBranch} (Working Tree)`
        : file.branchLabel || "HEAD"
      : activeRef;

  const switchToEmbeddedTab = useCallback(
    (
      tab: "file" | "lines" | "search",
      opts?: {
        startLine?: number;
        endLine?: number;
        selectedText?: string;
        scopeMode?: "selection" | "commit";
      }
    ) => {
      if (opts?.startLine !== undefined) {
        setSelection({
          startLine: opts.startLine,
          endLine: opts.endLine ?? opts.startLine,
          selectedText: opts.selectedText ?? "",
        });
      }
      if (opts?.selectedText) {
        setSearchSeed(opts.selectedText);
      }
      setEmbeddedScope(opts?.scopeMode ?? "selection");
      setActiveTab(tab);
    },
    []
  );

  const handleContextMenu = useCallback(
    (payload: EditorContextMenuPayload) => {
      const targetPath = file.revealPath ?? file.path;
      setContextMenu({
        x: payload.clientX,
        y: payload.clientY,
        startLine: payload.startLine,
        endLine: payload.endLine,
        selectedText: payload.selectedText,
        canShowHistory: Boolean(targetPath),
        revealPath: targetPath,
        onShowHistory: () =>
          switchToEmbeddedTab("lines", {
            startLine: payload.startLine,
            endLine: payload.endLine,
            selectedText: payload.selectedText,
          }),
        onShowFileHistory: () => switchToEmbeddedTab("file"),
        onSearchCodeHistory: () =>
          switchToEmbeddedTab("search", {
            startLine: payload.startLine,
            endLine: payload.endLine,
            selectedText: payload.selectedText,
          }),
        onReveal: () => {
          if (targetPath) void revealInFolder(targetPath);
        },
      });
    },
    [file.revealPath, file.path, switchToEmbeddedTab]
  );

  const noop = useCallback(() => {}, []);

  const selLabel =
    selection.startLine === selection.endLine
      ? `L${selection.startLine}`
      : `L${selection.startLine}–L${selection.endLine}`;

  const lineCount = useMemo(
    () => (displayedContent === "" ? 0 : displayedContent.split("\n").length),
    [displayedContent]
  );

  const embeddedRequest = useMemo(() => {
    const targetPath = file.revealPath ?? file.path ?? "";
    const queryMode: "file" | "lines" | "search" =
      activeTab === "code" ? "file" : activeTab;
    return {
      filePath: targetPath,
      repoRoot: gitInfo?.repoRoot ?? file.repoRoot,
      relPath: gitInfo?.relPath ?? file.displayPath,
      gitRef: effectiveGitRef,
      startLine: selection.startLine,
      endLine: selection.endLine,
      currentContent: activeRef === "__WORKING__" ? displayedContent : null,
      selectedText: selection.selectedText || searchSeed,
      displayName: file.title,
      branchLabel: branchBadgeLabel,
      initialQueryMode: queryMode,
      initialSearchQuery: searchSeed || undefined,
      initialScopeMode: embeddedScope,
    };
  }, [
    file.revealPath,
    file.path,
    file.repoRoot,
    file.displayPath,
    file.title,
    gitInfo?.repoRoot,
    gitInfo?.relPath,
    effectiveGitRef,
    activeRef,
    displayedContent,
    selection.startLine,
    selection.endLine,
    selection.selectedText,
    searchSeed,
    branchBadgeLabel,
    activeTab,
    embeddedScope,
  ]);

  return (
    <div className="history-workspace">
      {/* Unified Top Toolbar */}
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

          <button
            type="button"
            className="tb-btn"
            title="Open another file to inspect its Git history"
            onClick={onPickAnotherFile}
          >
            <FolderOpen size={14} />
            Open File
          </button>

          <div className="toolbar-divider" />

          {/* Primary 4-Mode Workspace Switcher */}
          <div className="segmented" role="group" aria-label="History workspace view">
            <button
              type="button"
              className={activeTab === "file" ? "active" : ""}
              title="Complete commit history for this file (git log --follow)"
              onClick={() => switchToEmbeddedTab("file")}
            >
              <FileClock size={12} />
              File History
            </button>
            <button
              type="button"
              className={activeTab === "code" ? "active" : ""}
              title="Read file & select any lines to trace their specific commit history"
              onClick={() => setActiveTab("code")}
            >
              <FileCode2 size={12} />
              Code
            </button>
            <button
              type="button"
              className={activeTab === "lines" ? "active" : ""}
              title="Trace commit history for selected lines (git log -L)"
              onClick={() => switchToEmbeddedTab("lines")}
            >
              <History size={12} />
              Selection ({selLabel})
            </button>
            <button
              type="button"
              className={activeTab === "search" ? "active" : ""}
              title="Search commits adding, modifying, or deleting a code snippet (git log -S)"
              onClick={() => switchToEmbeddedTab("search")}
            >
              <SearchCode size={12} />
              Code Search (-S)
            </button>
          </div>

          {gitInfo && (
            <>
              <div className="toolbar-divider" />
              <select
                className="tb-select"
                title="Inspect file & history on another branch"
                value={activeRef}
                onChange={(e) => setActiveRef(e.target.value)}
              >
                <option value="__WORKING__">
                  {gitInfo.currentBranch
                    ? `${gitInfo.currentBranch} (Working Tree)`
                    : "HEAD (Working Tree)"}
                </option>
                <option value="HEAD">HEAD (Committed)</option>
                {gitInfo.branches.map((branch) => (
                  <option key={branch} value={branch}>
                    {branch}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="tb-btn"
                title="Compare current working-tree file against HEAD in 2-Way Diff"
                onClick={() =>
                  onCompareWithRef({
                    repoRoot: gitInfo.repoRoot,
                    gitRef: activeRef === "__WORKING__" ? "HEAD" : activeRef,
                    relPath: gitInfo.relPath,
                    branchLabel:
                      activeRef === "__WORKING__"
                        ? gitInfo.currentBranch
                          ? `${gitInfo.currentBranch} (HEAD)`
                          : "HEAD"
                        : activeRef,
                  })
                }
              >
                <GitCompareArrows size={14} />
                Diff vs {activeRef === "__WORKING__" ? "HEAD" : activeRef}
              </button>
            </>
          )}
        </div>

        <div className="toolbar-group">
          {activeTab === "code" && (
            <button
              type="button"
              className={`tb-btn icon-only${wordWrap ? " active" : ""}`}
              title="Toggle Soft Wraps"
              onClick={onToggleWordWrap}
            >
              <WrapText size={15} />
            </button>
          )}

          <button
            type="button"
            className="tb-btn"
            title="Configure CLI & Git integration"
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

      {/* File Context Bar (always visible so user knows which file & branch they're inspecting) */}
      <div className="pane-header history-file-header">
        <div className="pane-title-group">
          <span className="readonly-badge" title="Read-only file history viewer">
            <Lock size={10} />
          </span>
          <span className="branch-pill">
            <GitBranch size={10} />
            {branchBadgeLabel}
          </span>
          <PathHoverLabel
            filename={file.title}
            displayPath={gitInfo?.relPath ?? file.displayPath ?? null}
            fullPath={file.revealPath ?? file.path}
          />
        </div>

        <div className="pane-actions">
          {activeTab === "code" ? (
            <>
              {lineBlame ? (
                <button
                  type="button"
                  className="blame-pill-btn"
                  title={`Click to inspect full commit ${lineBlame.hash}\n${lineBlame.summary}`}
                  onClick={() =>
                    switchToEmbeddedTab("lines", {
                      startLine: selection.startLine,
                      endLine: selection.startLine,
                      selectedText: selection.selectedText,
                      scopeMode: "commit",
                    })
                  }
                >
                  <GitCommitHorizontal size={12} />
                  <span className="blame-hash">{lineBlame.shortHash}</span>
                  <span className="blame-author">{lineBlame.author}</span>
                  <span className="blame-date">{lineBlame.dateIso}</span>
                  <span className="blame-summary">{lineBlame.summary}</span>
                </button>
              ) : (
                gitInfo && (
                  <span className="blame-uncommitted-pill">
                    Uncommitted local line
                  </span>
                )
              )}

              <button
                type="button"
                className="mini-btn icon-only"
                title="Find in file (Cmd/Ctrl+F)"
                onClick={() => {
                  const v = editorRef.current?.getView();
                  if (v) openSearchPanel(v);
                }}
              >
                <Search size={13} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="mini-btn"
              title="Switch to Code view to drag-select specific lines and trace their history"
              onClick={() => setActiveTab("code")}
            >
              <FileCode2 size={12} />
              Select Lines in Code...
            </button>
          )}
        </div>
      </div>

      {refError && (
        <div className="history-info-banner error">
          <span>{refError}</span>
        </div>
      )}

      {/* Main Content Area: Full-Bleed Embedded History OR Code Selector */}
      {activeTab === "code" ? (
        <div className="history-workspace-editor">
          <CodeEditorPane
            ref={editorRef}
            side="left"
            content={displayedContent}
            languageExtension={langExt}
            theme={theme}
            readOnly={true}
            wordWrap={wordWrap}
            hunks={EMPTY_HUNKS}
            equalBlocks={EMPTY_BLOCKS}
            activeHunkId={null}
            highlightPolicy="none"
            collapseUnchanged={false}
            expandedBlocks={EMPTY_SET}
            onExpandBlock={noop}
            onChange={noop}
            onScroll={noop}
            onSaveShortcut={noop}
            onSelectionChange={setSelection}
            onContextMenu={handleContextMenu}
            onHistoryShortcut={({ startLine, endLine, selectedText }) =>
              switchToEmbeddedTab("lines", {
                startLine,
                endLine,
                selectedText,
              })
            }
          />
        </div>
      ) : (
        <SelectionHistoryModal
          embedded={true}
          request={embeddedRequest}
          onQueryModeChange={(nextMode) => setActiveTab(nextMode)}
          onCompareCommitWithCurrent={
            isTauriRuntime() ? onCompareCommitWithCurrent : undefined
          }
        />
      )}

      {/* Status Bar */}
      <footer className="status-bar">
        <div className="status-group">
          <span>
            {activeTab === "file"
              ? "File History"
              : activeTab === "code"
                ? "Code View"
                : activeTab === "lines"
                  ? `Selection History (${selLabel})`
                  : "Code Search (-S)"}
          </span>
          <span>·</span>
          <span>{langMeta.label}</span>
          <span>·</span>
          <span>
            {file.encoding} · {file.lineEnding}
          </span>
          <span>·</span>
          <span>{lineCount} lines</span>
        </div>
        <div className="status-group">
          <span>
            {activeTab === "code"
              ? "Drag-select lines & press ⇧⌘H (or right-click) to trace Selection History"
              : "Use ↑ / ↓ to switch commits · Double-click a commit for Full Commit view"}
          </span>
        </div>
      </footer>

      <EditorContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
      />
    </div>
  );
}
