import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extension } from "@codemirror/state";
import { FolderOpen, FolderSearch, GitBranch, Lock, Search } from "lucide-react";
import { revealInFolder } from "../services/tauri";
import type {
  DiffHunk,
  DiffResult,
  HighlightPolicy,
  PaneFileState,
  ThemeMode,
  ViewMode,
} from "../types/diff";
import { detectLanguageMeta, loadLanguageExtension } from "../utils/language";
import {
  CodeEditorPane,
  type EditorContextMenuPayload,
  type EditorPaneHandle,
} from "./CodeEditorPane";
import { DiffConnectorGutter } from "./DiffConnectorGutter";
import {
  EditorContextMenu,
  type EditorContextMenuState,
} from "./EditorContextMenu";
import { OverviewRuler } from "./OverviewRuler";
import { PathHoverLabel } from "./PathHoverLabel";
import type { SelectionHistoryModalProps } from "./SelectionHistoryModal";
import { UnifiedDiffView } from "./UnifiedDiffView";

export interface DiffWorkspaceProps {
  leftFile: PaneFileState;
  rightFile: PaneFileState;
  diffResult: DiffResult;
  activeHunkId: number | null;
  viewMode: ViewMode;
  highlightPolicy: HighlightPolicy;
  theme: ThemeMode;
  syncScroll: boolean;
  collapseUnchanged: boolean;
  wordWrap: boolean;
  onLeftContentChange: (next: string) => void;
  onRightContentChange: (next: string) => void;
  onPickLeftFile: () => void;
  onPickRightFile: () => void;
  onSelectHunk: (hunk: DiffHunk) => void;
  onRegisterJumpHandler: (fn: (hunk: DiffHunk) => void) => void;
  onShowSelectionHistory: (req: SelectionHistoryModalProps["request"]) => void;
}

function mapLineByAnchors(
  sourceLine: number,
  fromSide: "left" | "right",
  diffResult: DiffResult
): number {
  const anchors: Array<[number, number]> = [[0, 0]];
  for (const eb of diffResult.equalBlocks) {
    const aStart = fromSide === "left" ? eb.leftStart : eb.rightStart;
    const bStart = fromSide === "left" ? eb.rightStart : eb.leftStart;
    const aEnd = fromSide === "left" ? eb.leftEnd : eb.rightEnd;
    const bEnd = fromSide === "left" ? eb.rightEnd : eb.leftEnd;
    anchors.push([aStart, bStart], [aEnd, bEnd]);
  }
  const maxA =
    fromSide === "left"
      ? diffResult.stats.leftLineCount
      : diffResult.stats.rightLineCount;
  const maxB =
    fromSide === "left"
      ? diffResult.stats.rightLineCount
      : diffResult.stats.leftLineCount;
  anchors.push([Math.max(1, maxA), Math.max(1, maxB)]);

  for (let i = 0; i < anchors.length - 1; i++) {
    const [a0, b0] = anchors[i];
    const [a1, b1] = anchors[i + 1];
    if (sourceLine >= a0 && sourceLine <= a1) {
      if (a1 === a0) return b0;
      const t = (sourceLine - a0) / (a1 - a0);
      return b0 + t * (b1 - b0);
    }
  }
  return sourceLine;
}

export function DiffWorkspace({
  leftFile,
  rightFile,
  diffResult,
  activeHunkId,
  viewMode,
  highlightPolicy,
  theme,
  syncScroll,
  collapseUnchanged,
  wordWrap,
  onLeftContentChange,
  onRightContentChange,
  onPickLeftFile,
  onPickRightFile,
  onSelectHunk,
  onRegisterJumpHandler,
  onShowSelectionHistory,
}: DiffWorkspaceProps) {
  const leftPaneRef = useRef<EditorPaneHandle | null>(null);
  const rightPaneRef = useRef<EditorPaneHandle | null>(null);

  const [redrawTick, setRedrawTick] = useState(0);
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(() => new Set());
  const [contextMenu, setContextMenu] = useState<EditorContextMenuState | null>(
    null
  );
  const rafRef = useRef<number | null>(null);
  const userScrollOwnerRef = useRef<{ pane: "left" | "right" | null; until: number }>({
    pane: null,
    until: 0,
  });
  const programmaticScrollRef = useRef<
    Record<"left" | "right", { top: number; left: number; until: number }>
  >({
    left: { top: -1, left: -1, until: 0 },
    right: { top: -1, left: -1, until: 0 },
  });

  useEffect(() => {
    setExpandedBlocks(new Set());
  }, [collapseUnchanged]);

  const scheduleRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setRedrawTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    scheduleRedraw();
  }, [diffResult, activeHunkId, viewMode, wordWrap, collapseUnchanged, expandedBlocks, scheduleRedraw]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const markUserScrollOwner = useCallback((pane: "left" | "right") => {
    userScrollOwnerRef.current = { pane, until: performance.now() + 650 };
  }, []);

  const syncScrollFrom = useCallback(
    (source: "left" | "right") => {
      scheduleRedraw();
      if (!syncScroll || viewMode !== "side-by-side") return;

      const now = performance.now();
      const owner = userScrollOwnerRef.current;
      if (owner.pane && owner.until > now && owner.pane !== source) {
        return;
      }

      const srcPane = source === "left" ? leftPaneRef.current : rightPaneRef.current;
      const dstKey: "left" | "right" = source === "left" ? "right" : "left";
      const dstPane = dstKey === "left" ? leftPaneRef.current : rightPaneRef.current;
      const srcView = srcPane?.getView();
      const dstView = dstPane?.getView();
      if (!srcView || !dstView) return;

      const srcDom = srcView.scrollDOM;
      const dstDom = dstView.scrollDOM;

      const prog = programmaticScrollRef.current[source];
      if (
        prog.until > now &&
        (prog.top < 0 || Math.abs(srcDom.scrollTop - prog.top) <= 4) &&
        (prog.left < 0 || Math.abs(srcDom.scrollLeft - prog.left) <= 4)
      ) {
        return;
      }

      const srcCenterY = srcDom.scrollTop + srcDom.clientHeight * 0.5;
      const srcBlock = srcView.lineBlockAtHeight(Math.max(0, srcCenterY));
      const srcLineObj = srcView.state.doc.lineAt(srcBlock.from);
      const frac =
        srcBlock.height > 0
          ? Math.max(0, Math.min(1, (srcCenterY - srcBlock.top) / srcBlock.height))
          : 0;
      const srcLineFloat = srcLineObj.number - 1 + frac;

      const dstLineFloat = mapLineByAnchors(srcLineFloat, source, diffResult);
      const dstTotalLines = dstView.state.doc.lines;
      const dstIdx = Math.max(0, Math.min(Math.floor(dstLineFloat), dstTotalLines - 1));
      const dstFrac = dstLineFloat - Math.floor(dstLineFloat);
      const dstBlock = dstView.lineBlockAt(dstView.state.doc.line(dstIdx + 1).from);

      const desiredCenterY = dstBlock.top + dstFrac * dstBlock.height;
      const maxScroll = Math.max(0, dstDom.scrollHeight - dstDom.clientHeight);
      const nextTop = Math.max(
        0,
        Math.min(maxScroll, desiredCenterY - dstDom.clientHeight * 0.5)
      );

      const maxScrollLeft = Math.max(0, dstDom.scrollWidth - dstDom.clientWidth);
      const nextLeft = Math.max(0, Math.min(maxScrollLeft, srcDom.scrollLeft));

      const needTop = maxScroll > 0 && Math.abs(dstDom.scrollTop - nextTop) > 1.5;
      const needLeft = Math.abs(dstDom.scrollLeft - nextLeft) > 1.5;

      if (needTop || needLeft) {
        programmaticScrollRef.current[dstKey] = {
          top: needTop ? nextTop : dstDom.scrollTop,
          left: needLeft ? nextLeft : dstDom.scrollLeft,
          until: performance.now() + 200,
        };
        if (needTop) dstDom.scrollTop = nextTop;
        if (needLeft) dstDom.scrollLeft = nextLeft;
      }
      scheduleRedraw();
    },
    [syncScroll, viewMode, diffResult, scheduleRedraw]
  );

  const jumpToHunk = useCallback(
    (hunk: DiffHunk) => {
      onSelectHunk(hunk);
      if (viewMode === "side-by-side") {
        const until = performance.now() + 220;
        programmaticScrollRef.current.left = { top: -1, left: -1, until };
        programmaticScrollRef.current.right = { top: -1, left: -1, until };
        userScrollOwnerRef.current = { pane: null, until: 0 };
        leftPaneRef.current?.scrollToLine(hunk.leftStart, "center");
        rightPaneRef.current?.scrollToLine(hunk.rightStart, "center");
        requestAnimationFrame(() => scheduleRedraw());
      }
    },
    [onSelectHunk, viewMode, scheduleRedraw]
  );

  useEffect(() => {
    onRegisterJumpHandler(jumpToHunk);
  }, [jumpToHunk, onRegisterJumpHandler]);

  const handleExpandBlock = useCallback((key: string) => {
    setExpandedBlocks((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const noopSave = useCallback(() => {}, []);

  const triggerHistoryForPane = useCallback(
    (
      file: PaneFileState,
      startLine: number,
      endLine: number,
      selectedText = "",
      queryMode: "lines" | "file" | "search" = "lines"
    ) => {
      const targetPath = file.revealPath ?? file.path;
      if (!targetPath) return;
      onShowSelectionHistory({
        filePath: targetPath,
        repoRoot: file.repoRoot,
        relPath: file.displayPath,
        gitRef: file.gitRef,
        startLine,
        endLine,
        currentContent: file.content,
        selectedText,
        displayName: file.title,
        branchLabel: file.branchLabel,
        initialQueryMode: queryMode,
      });
    },
    [onShowSelectionHistory]
  );

  const openContextMenuForPane = useCallback(
    (file: PaneFileState, payload: EditorContextMenuPayload) => {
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
          triggerHistoryForPane(
            file,
            payload.startLine,
            payload.endLine,
            payload.selectedText,
            "lines"
          ),
        onShowFileHistory: () =>
          triggerHistoryForPane(
            file,
            payload.startLine,
            payload.endLine,
            payload.selectedText,
            "file"
          ),
        onSearchCodeHistory: () =>
          triggerHistoryForPane(
            file,
            payload.startLine,
            payload.endLine,
            payload.selectedText,
            "search"
          ),
        onReveal: () => {
          if (targetPath) void revealInFolder(targetPath);
        },
      });
    },
    [triggerHistoryForPane]
  );

  const leftLangMeta = useMemo(
    () => detectLanguageMeta(leftFile.path ?? leftFile.title),
    [leftFile.path, leftFile.title]
  );
  const rightLangMeta = useMemo(
    () => detectLanguageMeta(rightFile.path ?? rightFile.title),
    [rightFile.path, rightFile.title]
  );

  const [leftLangExt, setLeftLangExt] = useState<Extension | null>(null);
  const [rightLangExt, setRightLangExt] = useState<Extension | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLanguageExtension(leftLangMeta.key).then((ext) => {
      if (!cancelled) setLeftLangExt(ext);
    });
    return () => {
      cancelled = true;
    };
  }, [leftLangMeta.key]);

  useEffect(() => {
    let cancelled = false;
    loadLanguageExtension(rightLangMeta.key).then((ext) => {
      if (!cancelled) setRightLangExt(ext);
    });
    return () => {
      cancelled = true;
    };
  }, [rightLangMeta.key]);

  const maxLines = Math.max(
    1,
    diffResult.stats.leftLineCount,
    diffResult.stats.rightLineCount
  );

  return (
    <>
      {/* Pane Headers (Read-only Diff Display) */}
      <div className="pane-headers-row">
        <div className="pane-header">
          <div className="pane-title-group">
            {leftFile.readonly && (
              <span className="readonly-badge" title="Read-only diff view">
                <Lock size={10} />
              </span>
            )}
            {leftFile.branchLabel && (
              <span className="branch-pill" title={`Git ref: ${leftFile.branchLabel}`}>
                <GitBranch size={10} />
                {leftFile.branchLabel}
              </span>
            )}
            <PathHoverLabel
              filename={leftFile.title}
              displayPath={leftFile.displayPath ?? leftFile.path}
              fullPath={leftFile.revealPath ?? leftFile.path}
            />
          </div>
          <div className="pane-actions">
            {(leftFile.revealPath ?? leftFile.path) && (
              <button
                type="button"
                className="mini-btn"
                title="Reveal file in Finder / File Manager"
                onClick={() =>
                  void revealInFolder((leftFile.revealPath ?? leftFile.path)!)
                }
              >
                <FolderSearch size={12} />
              </button>
            )}
            <button
              type="button"
              className="mini-btn"
              title="Open file in Left pane"
              onClick={onPickLeftFile}
            >
              <FolderOpen size={12} />
            </button>
            <button
              type="button"
              className="mini-btn"
              title="Find in Left (Cmd/Ctrl+F)"
              onClick={() => leftPaneRef.current?.triggerSearch()}
            >
              <Search size={12} />
            </button>
          </div>
        </div>

        {viewMode === "side-by-side" && <div className="pane-header-spacer" />}

        <div className="pane-header">
          <div className="pane-title-group">
            {rightFile.readonly && (
              <span className="readonly-badge" title="Read-only diff view">
                <Lock size={10} />
              </span>
            )}
            {rightFile.branchLabel && (
              <span
                className="branch-pill right"
                title={`Git ref: ${rightFile.branchLabel}`}
              >
                <GitBranch size={10} />
                {rightFile.branchLabel}
              </span>
            )}
            <PathHoverLabel
              filename={rightFile.title}
              displayPath={rightFile.displayPath ?? rightFile.path}
              fullPath={rightFile.revealPath ?? rightFile.path}
            />
          </div>
          <div className="pane-actions">
            {(rightFile.revealPath ?? rightFile.path) && (
              <button
                type="button"
                className="mini-btn"
                title="Reveal file in Finder / File Manager"
                onClick={() =>
                  void revealInFolder((rightFile.revealPath ?? rightFile.path)!)
                }
              >
                <FolderSearch size={12} />
              </button>
            )}
            <button
              type="button"
              className="mini-btn"
              title="Open file in Right pane"
              onClick={onPickRightFile}
            >
              <FolderOpen size={12} />
            </button>
            <button
              type="button"
              className="mini-btn"
              title="Find in Right (Cmd/Ctrl+F)"
              onClick={() => rightPaneRef.current?.triggerSearch()}
            >
              <Search size={12} />
            </button>
          </div>
        </div>

        <div className="pane-header-ruler-spacer" />
      </div>

      {/* Main Editor Area */}
      <main className="workspace-body">
        {viewMode === "side-by-side" ? (
          <>
            <CodeEditorPane
              ref={leftPaneRef}
              side="left"
              content={leftFile.content}
              languageExtension={leftLangExt}
              theme={theme}
              readOnly={leftFile.readonly}
              wordWrap={wordWrap}
              hunks={diffResult.hunks}
              equalBlocks={diffResult.equalBlocks}
              activeHunkId={activeHunkId}
              highlightPolicy={highlightPolicy}
              collapseUnchanged={collapseUnchanged}
              expandedBlocks={expandedBlocks}
              onExpandBlock={handleExpandBlock}
              onChange={onLeftContentChange}
              onScroll={() => syncScrollFrom("left")}
              onLayoutChange={scheduleRedraw}
              onUserInteract={() => markUserScrollOwner("left")}
              onSaveShortcut={noopSave}
              onContextMenu={(p) => openContextMenuForPane(leftFile, p)}
              onHistoryShortcut={({ startLine, endLine, selectedText }) =>
                triggerHistoryForPane(leftFile, startLine, endLine, selectedText, "lines")
              }
            />

            <DiffConnectorGutter
              hunks={diffResult.hunks}
              activeHunkId={activeHunkId}
              leftPaneRef={leftPaneRef}
              rightPaneRef={rightPaneRef}
              redrawTick={redrawTick}
              onSelectHunk={jumpToHunk}
            />

            <CodeEditorPane
              ref={rightPaneRef}
              side="right"
              content={rightFile.content}
              languageExtension={rightLangExt}
              theme={theme}
              readOnly={rightFile.readonly}
              wordWrap={wordWrap}
              hunks={diffResult.hunks}
              equalBlocks={diffResult.equalBlocks}
              activeHunkId={activeHunkId}
              highlightPolicy={highlightPolicy}
              collapseUnchanged={collapseUnchanged}
              expandedBlocks={expandedBlocks}
              onExpandBlock={handleExpandBlock}
              onChange={onRightContentChange}
              onScroll={() => syncScrollFrom("right")}
              onLayoutChange={scheduleRedraw}
              onUserInteract={() => markUserScrollOwner("right")}
              onSaveShortcut={noopSave}
              onContextMenu={(p) => openContextMenuForPane(rightFile, p)}
              onHistoryShortcut={({ startLine, endLine, selectedText }) =>
                triggerHistoryForPane(rightFile, startLine, endLine, selectedText, "lines")
              }
            />
          </>
        ) : (
          <UnifiedDiffView
            leftContent={leftFile.content}
            rightContent={rightFile.content}
            diffResult={diffResult}
            activeHunkId={activeHunkId}
            highlightPolicy={highlightPolicy}
            collapseUnchanged={collapseUnchanged}
            expandedBlocks={expandedBlocks}
            onExpandBlock={handleExpandBlock}
            onSelectHunk={jumpToHunk}
          />
        )}

        <OverviewRuler
          hunks={diffResult.hunks}
          totalLines={maxLines}
          activeHunkId={activeHunkId}
          onSelectHunk={jumpToHunk}
        />
      </main>

      {/* Bottom Status Bar */}
      <footer className="status-bar">
        <div className="status-group">
          <span>
            Left: {leftLangMeta.label} · {leftFile.encoding} · {leftFile.lineEnding}
          </span>
          <span>
            Right: {rightLangMeta.label} · {rightFile.encoding} · {rightFile.lineEnding}
          </span>
        </div>

        <div className="status-group">
          {diffResult.stats.totalHunks === 0 ? (
            <span style={{ color: "var(--badge-success)", fontWeight: 500 }}>
              Contents are identical
            </span>
          ) : (
            <span className="stat-pill">
              <span>{diffResult.stats.totalHunks} differences</span>
              <span className="stat-ins">+{diffResult.stats.insertedLines}</span>
              <span className="stat-del">-{diffResult.stats.deletedLines}</span>
              <span className="stat-mod">~{diffResult.stats.modifiedHunks}</span>
            </span>
          )}
        </div>
      </footer>

      <EditorContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
      />
    </>
  );
}
