import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extension } from "@codemirror/state";
import { FolderOpen, Lock, Search } from "lucide-react";
import type {
  DiffHunk,
  DiffResult,
  HighlightPolicy,
  PaneFileState,
  ThemeMode,
  ViewMode,
} from "../types/diff";
import { detectLanguageMeta, loadLanguageExtension } from "../utils/language";
import { CodeEditorPane, type EditorPaneHandle } from "./CodeEditorPane";
import { DiffConnectorGutter } from "./DiffConnectorGutter";
import { OverviewRuler } from "./OverviewRuler";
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
}: DiffWorkspaceProps) {
  const leftPaneRef = useRef<EditorPaneHandle | null>(null);
  const rightPaneRef = useRef<EditorPaneHandle | null>(null);

  const [redrawTick, setRedrawTick] = useState(0);
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(() => new Set());
  const rafRef = useRef<number | null>(null);
  const syncLockRef = useRef<{ source: "left" | "right" | null; timer: number }>({
    source: null,
    timer: 0,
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
      if (syncLockRef.current.timer) window.clearTimeout(syncLockRef.current.timer);
    };
  }, []);

  const syncScrollFrom = useCallback(
    (source: "left" | "right") => {
      scheduleRedraw();
      if (!syncScroll || viewMode !== "side-by-side") return;
      if (syncLockRef.current.source && syncLockRef.current.source !== source) {
        return;
      }

      const srcPane = source === "left" ? leftPaneRef.current : rightPaneRef.current;
      const dstPane = source === "left" ? rightPaneRef.current : leftPaneRef.current;
      const srcView = srcPane?.getView();
      const dstView = dstPane?.getView();
      if (!srcView || !dstView) return;

      const srcDom = srcView.scrollDOM;
      const dstDom = dstView.scrollDOM;

      syncLockRef.current.source = source;
      window.clearTimeout(syncLockRef.current.timer);
      syncLockRef.current.timer = window.setTimeout(() => {
        syncLockRef.current.source = null;
      }, 65);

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

      if (Math.abs(dstDom.scrollTop - nextTop) > 0.5) {
        dstDom.scrollTop = nextTop;
      }
      scheduleRedraw();
    },
    [syncScroll, viewMode, diffResult, scheduleRedraw]
  );

  const jumpToHunk = useCallback(
    (hunk: DiffHunk) => {
      onSelectHunk(hunk);
      if (viewMode === "side-by-side") {
        syncLockRef.current.source = "left";
        window.clearTimeout(syncLockRef.current.timer);
        leftPaneRef.current?.scrollToLine(hunk.leftStart, "center");
        rightPaneRef.current?.scrollToLine(hunk.rightStart, "center");
        syncLockRef.current.timer = window.setTimeout(() => {
          syncLockRef.current.source = null;
          scheduleRedraw();
        }, 90);
        scheduleRedraw();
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
            <span className="pane-filename">{leftFile.title}</span>
            {leftFile.path && (
              <span className="pane-path" title={leftFile.path}>
                {leftFile.path}
              </span>
            )}
          </div>
          <div className="pane-actions">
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
            <span className="pane-filename">{rightFile.title}</span>
            {rightFile.path && (
              <span className="pane-path" title={rightFile.path}>
                {rightFile.path}
              </span>
            )}
          </div>
          <div className="pane-actions">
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
              onSaveShortcut={noopSave}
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
              onSaveShortcut={noopSave}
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
    </>
  );
}
