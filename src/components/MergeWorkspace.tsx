import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extension } from "@codemirror/state";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  FolderSearch,
  GitBranch,
  Home,
  Link2,
  Lock,
  Moon,
  Redo2,
  Search,
  Sun,
  Terminal,
  Undo2,
  Wand2,
  WrapText,
  XCircle,
} from "lucide-react";
import { computeMerge, revealInFolder } from "../services/tauri";
import type {
  DiffHunk,
  HighlightPolicy,
  MergeChunk,
  PaneFileState,
  ThemeMode,
} from "../types/diff";
import { detectLanguageMeta, loadLanguageExtension } from "../utils/language";
import { buildLineRangeChange } from "../utils/applyHunk";
import type { FontSettings } from "../utils/prefs";
import { FontSettingsPopover } from "./FontSettingsPopover";
import {
  CodeEditorPane,
  type EditorContextMenuPayload,
  type EditorPaneHandle,
} from "./CodeEditorPane";
import {
  EditorContextMenu,
  type EditorContextMenuState,
} from "./EditorContextMenu";
import {
  MergeConnectorGutter,
  type LiveMergeChunk,
} from "./MergeConnectorGutter";
import { OverviewRuler } from "./OverviewRuler";
import { PathHoverLabel } from "./PathHoverLabel";
import type { SelectionHistoryModalProps } from "./SelectionHistoryModal";

export interface MergeWorkspaceProps {
  localFile: PaneFileState;
  remoteFile: PaneFileState;
  baseContent: string;
  outputPath: string | null;
  outputEncoding: string;
  outputLineEnding: string;
  initialChunks: MergeChunk[];
  invokedFromCli: boolean;
  highlightPolicy: HighlightPolicy;
  theme: ThemeMode;
  fontSettings: FontSettings;
  syncScroll: boolean;
  wordWrap: boolean;
  onHighlightPolicyChange: (policy: HighlightPolicy) => void;
  onFontSettingsChange: (patch: Partial<FontSettings>) => void;
  onToggleSyncScroll: () => void;
  onToggleWordWrap: () => void;
  onToggleTheme: () => void;
  onOpenGitModal: () => void;
  onReturnWelcome: () => void;
  onApplyMerge: (mergedContent: string) => Promise<void>;
  onAbortMerge: () => Promise<void>;
  onShowSelectionHistory: (req: SelectionHistoryModalProps["request"]) => void;
}

interface MergeSnapshot {
  content: string;
  chunks: LiveMergeChunk[];
  activeChunkId: number | null;
}

const MAX_HISTORY = 120;

function toLiveChunks(chunks: MergeChunk[]): LiveMergeChunk[] {
  return chunks.map((c) => ({
    ...c,
    resultStart: c.baseStart,
    resultEnd: c.baseEnd,
    leftResolved: c.kind === "right_only",
    rightResolved: c.kind === "left_only",
    leftApplied: false,
    rightApplied: false,
  }));
}

function cloneChunks(chunks: LiveMergeChunk[]): LiveMergeChunk[] {
  return chunks.map((c) => ({ ...c }));
}

function getLinesSlice(text: string, start: number, end: number): string[] {
  if (text === "" || end <= start) return [];
  return text.split("\n").slice(start, end);
}

function chunkKindToHunkKind(
  chunk: LiveMergeChunk,
  forSide: "left" | "center" | "right"
): DiffHunk["kind"] {
  if (chunk.kind === "conflict") return "conflict";
  if (forSide === "left") {
    if (chunk.baseEnd === chunk.baseStart && chunk.leftEnd > chunk.leftStart) {
      return "insert";
    }
    if (chunk.leftEnd === chunk.leftStart && chunk.baseEnd > chunk.baseStart) {
      return "delete";
    }
    return "modify";
  }
  if (forSide === "right") {
    if (chunk.baseEnd === chunk.baseStart && chunk.rightEnd > chunk.rightStart) {
      return "insert";
    }
    if (chunk.rightEnd === chunk.rightStart && chunk.baseEnd > chunk.baseStart) {
      return "delete";
    }
    return "modify";
  }
  return "modify";
}

export function MergeWorkspace({
  localFile,
  remoteFile,
  baseContent,
  outputPath,
  outputEncoding,
  outputLineEnding,
  initialChunks,
  invokedFromCli,
  highlightPolicy,
  theme,
  fontSettings,
  syncScroll,
  wordWrap,
  onHighlightPolicyChange,
  onFontSettingsChange,
  onToggleSyncScroll,
  onToggleWordWrap,
  onToggleTheme,
  onOpenGitModal,
  onReturnWelcome,
  onApplyMerge,
  onAbortMerge,
  onShowSelectionHistory,
}: MergeWorkspaceProps) {
  const localPaneRef = useRef<EditorPaneHandle | null>(null);
  const centerPaneRef = useRef<EditorPaneHandle | null>(null);
  const remotePaneRef = useRef<EditorPaneHandle | null>(null);

  const [resultContent, setResultContent] = useState(baseContent);
  const [chunks, setChunks] = useState<LiveMergeChunk[]>(() =>
    toLiveChunks(initialChunks)
  );
  const [activeChunkId, setActiveChunkId] = useState<number | null>(null);
  const [redrawTick, setRedrawTick] = useState(0);
  const [confirmUnresolved, setConfirmUnresolved] = useState(false);
  const [contextMenu, setContextMenu] = useState<EditorContextMenuState | null>(
    null
  );

  // Unified Undo / Redo history tracking BOTH center text and chunk resolution state
  const undoStackRef = useRef<MergeSnapshot[]>([]);
  const redoStackRef = useRef<MergeSnapshot[]>([]);
  const typingBurstOpenRef = useRef(false);
  const typingBurstTimerRef = useRef<number>(0);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });

  // Latest state refs so callbacks and shortcuts never read stale closures
  const latestContentRef = useRef(resultContent);
  const latestChunksRef = useRef(chunks);
  const latestActiveIdRef = useRef(activeChunkId);
  latestContentRef.current = resultContent;
  latestChunksRef.current = chunks;
  latestActiveIdRef.current = activeChunkId;

  const rafRef = useRef<number | null>(null);
  const internalChunkEditRef = useRef(false);
  const userScrollOwnerRef = useRef<{
    pane: "left" | "center" | "right" | null;
    until: number;
  }>({ pane: null, until: 0 });
  const programmaticScrollRef = useRef<
    Record<"left" | "center" | "right", { top: number; left: number; until: number }>
  >({
    left: { top: -1, left: -1, until: 0 },
    center: { top: -1, left: -1, until: 0 },
    right: { top: -1, left: -1, until: 0 },
  });
  const emptyExpandedSet = useMemo(() => new Set<string>(), []);

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  }, []);

  const closeTypingBurst = useCallback(() => {
    typingBurstOpenRef.current = false;
    window.clearTimeout(typingBurstTimerRef.current);
  }, []);

  const pushUndoSnapshot = useCallback(() => {
    closeTypingBurst();
    const snap: MergeSnapshot = {
      content: latestContentRef.current,
      chunks: cloneChunks(latestChunksRef.current),
      activeChunkId: latestActiveIdRef.current,
    };
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > MAX_HISTORY) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
    syncHistoryCounts();
  }, [closeTypingBurst, syncHistoryCounts]);

  // Re-initialize when a new merge session loads
  useEffect(() => {
    setResultContent(baseContent);
    const live = toLiveChunks(initialChunks);
    setChunks(live);
    undoStackRef.current = [];
    redoStackRef.current = [];
    typingBurstOpenRef.current = false;
    setHistoryCounts({ undo: 0, redo: 0 });

    const firstConflict = live.find((c) => c.kind === "conflict") ?? live[0] ?? null;
    setActiveChunkId(firstConflict ? firstConflict.id : null);

    if (firstConflict) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const until = performance.now() + 260;
          programmaticScrollRef.current.left = { top: -1, left: -1, until };
          programmaticScrollRef.current.center = { top: -1, left: -1, until };
          programmaticScrollRef.current.right = { top: -1, left: -1, until };
          localPaneRef.current?.scrollToLine(firstConflict.leftStart, "center");
          centerPaneRef.current?.scrollToLine(firstConflict.resultStart, "center");
          remotePaneRef.current?.scrollToLine(firstConflict.rightStart, "center");
          setRedrawTick((t) => t + 1);
        });
      });
    }
  }, [baseContent, initialChunks]);

  // Recompute inline spans when user switches Highlight Policy (chars / words / lines / none)
  // without discarding any already-resolved chunks or manual center edits!
  const handleHighlightPolicyChange = useCallback(
    async (nextPolicy: HighlightPolicy) => {
      onHighlightPolicyChange(nextPolicy);
      if (nextPolicy !== "chars" && nextPolicy !== "words") return;
      try {
        const res = await computeMerge(
          localFile.content,
          baseContent,
          remoteFile.content,
          {
            ignorePolicy: "none",
            highlightPolicy: nextPolicy,
            algorithm: "myers",
          }
        );
        const byId = new Map(res.chunks.map((c) => [c.id, c]));
        const updated = latestChunksRef.current.map((c) => {
          const fresh = byId.get(c.id);
          if (!fresh) return c;
          return {
            ...c,
            leftInline: fresh.leftInline,
            baseInline: fresh.baseInline,
            rightInline: fresh.rightInline,
          };
        });
        latestChunksRef.current = updated;
        setChunks(updated);
      } catch {
        // Ignore transient recompute errors
      }
    },
    [localFile.content, baseContent, remoteFile.content, onHighlightPolicyChange]
  );

  const scheduleRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setRedrawTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    scheduleRedraw();
  }, [chunks, activeChunkId, wordWrap, resultContent, highlightPolicy, scheduleRedraw]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.clearTimeout(typingBurstTimerRef.current);
    };
  }, []);

  // Unified Undo: atomically restores text + chunk resolution state + connector ribbons
  const handleUndo = useCallback(() => {
    closeTypingBurst();
    const prev = undoStackRef.current.pop();
    if (!prev) return;

    redoStackRef.current.push({
      content: latestContentRef.current,
      chunks: cloneChunks(latestChunksRef.current),
      activeChunkId: latestActiveIdRef.current,
    });

    const restoredChunks = cloneChunks(prev.chunks);
    latestContentRef.current = prev.content;
    latestChunksRef.current = restoredChunks;
    latestActiveIdRef.current = prev.activeChunkId;

    internalChunkEditRef.current = true;
    setResultContent(prev.content);
    setChunks(restoredChunks);
    setActiveChunkId(prev.activeChunkId);
    syncHistoryCounts();

    requestAnimationFrame(() => {
      internalChunkEditRef.current = false;
      scheduleRedraw();
    });
  }, [closeTypingBurst, syncHistoryCounts, scheduleRedraw]);

  // Unified Redo: atomically re-applies text + chunk resolution state
  const handleRedo = useCallback(() => {
    closeTypingBurst();
    const next = redoStackRef.current.pop();
    if (!next) return;

    undoStackRef.current.push({
      content: latestContentRef.current,
      chunks: cloneChunks(latestChunksRef.current),
      activeChunkId: latestActiveIdRef.current,
    });

    const restoredChunks = cloneChunks(next.chunks);
    latestContentRef.current = next.content;
    latestChunksRef.current = restoredChunks;
    latestActiveIdRef.current = next.activeChunkId;

    internalChunkEditRef.current = true;
    setResultContent(next.content);
    setChunks(restoredChunks);
    setActiveChunkId(next.activeChunkId);
    syncHistoryCounts();

    requestAnimationFrame(() => {
      internalChunkEditRef.current = false;
      scheduleRedraw();
    });
  }, [closeTypingBurst, syncHistoryCounts, scheduleRedraw]);

  // Lazy load syntax grammar from outputPath or localFile
  const langMeta = useMemo(
    () => detectLanguageMeta(outputPath ?? localFile.path ?? localFile.title),
    [outputPath, localFile.path, localFile.title]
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

  // Derived unresolved collections
  const unresolvedChunks = useMemo(
    () => chunks.filter((c) => !c.leftResolved || !c.rightResolved),
    [chunks]
  );
  const unresolvedConflicts = useMemo(
    () => unresolvedChunks.filter((c) => c.kind === "conflict"),
    [unresolvedChunks]
  );
  const simpleResolvableCount = useMemo(
    () => unresolvedChunks.filter((c) => c.kind !== "conflict").length,
    [unresolvedChunks]
  );

  // Build CodeMirror diff decorations (including char/word inline highlights!) for all 3 panes
  const localHunks = useMemo<DiffHunk[]>(
    () =>
      chunks
        .filter((c) => !c.leftResolved)
        .map((c) => ({
          id: c.id,
          kind: chunkKindToHunkKind(c, "left"),
          leftStart: c.leftStart,
          leftEnd: c.leftEnd,
          rightStart: c.resultStart,
          rightEnd: c.resultEnd,
          leftInline: c.leftInline ?? [],
          rightInline: [],
        })),
    [chunks]
  );

  const centerHunks = useMemo<DiffHunk[]>(
    () =>
      unresolvedChunks.map((c) => {
        const lineShift = c.resultStart - c.baseStart;
        // Only apply base inline spans before either side overwrites the center text
        const shiftedBaseInline =
          !c.leftApplied && !c.rightApplied
            ? (c.baseInline ?? []).map((sp) => ({
                line: sp.line + lineShift,
                fromCol: sp.fromCol,
                toCol: sp.toCol,
              }))
            : [];
        return {
          id: c.id,
          kind: chunkKindToHunkKind(c, "center"),
          leftStart: c.resultStart,
          leftEnd: c.resultEnd,
          rightStart: c.resultStart,
          rightEnd: c.resultEnd,
          leftInline: shiftedBaseInline,
          rightInline: [],
        };
      }),
    [unresolvedChunks]
  );

  const remoteHunks = useMemo<DiffHunk[]>(
    () =>
      chunks
        .filter((c) => !c.rightResolved)
        .map((c) => ({
          id: c.id,
          kind: chunkKindToHunkKind(c, "right"),
          leftStart: c.resultStart,
          leftEnd: c.resultEnd,
          rightStart: c.rightStart,
          rightEnd: c.rightEnd,
          leftInline: [],
          rightInline: c.rightInline ?? [],
        })),
    [chunks]
  );

  // Jump all 3 panes to a merge chunk
  const jumpToChunk = useCallback(
    (chunk: LiveMergeChunk) => {
      setActiveChunkId(chunk.id);
      const until = performance.now() + 260;
      programmaticScrollRef.current.left = { top: -1, left: -1, until };
      programmaticScrollRef.current.center = { top: -1, left: -1, until };
      programmaticScrollRef.current.right = { top: -1, left: -1, until };
      userScrollOwnerRef.current = { pane: null, until: 0 };
      localPaneRef.current?.scrollToLine(chunk.leftStart, "center");
      centerPaneRef.current?.scrollToLine(chunk.resultStart, "center");
      remotePaneRef.current?.scrollToLine(chunk.rightStart, "center");
      requestAnimationFrame(() => scheduleRedraw());
    },
    [scheduleRedraw]
  );

  // Navigation between unresolved chunks (disabled when <= 1)
  const navigateUnresolved = useCallback(
    (delta: 1 | -1) => {
      if (unresolvedChunks.length <= 1) return;
      const curIdx = unresolvedChunks.findIndex((c) => c.id === activeChunkId);
      const nextIdx =
        curIdx === -1
          ? delta > 0
            ? 0
            : unresolvedChunks.length - 1
          : (curIdx + delta + unresolvedChunks.length) % unresolvedChunks.length;
      jumpToChunk(unresolvedChunks[nextIdx]);
    },
    [unresolvedChunks, activeChunkId, jumpToChunk]
  );

  // Global keyboard shortcuts (F7/Shift+F7 + window-level Cmd/Ctrl+Z & Cmd/Ctrl+Shift+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F7" && !e.shiftKey) {
        e.preventDefault();
        navigateUnresolved(1);
        return;
      }
      if (e.key === "F7" && e.shiftKey) {
        e.preventDefault();
        navigateUnresolved(-1);
        return;
      }
      if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        navigateUnresolved(1);
        return;
      }
      if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        navigateUnresolved(-1);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      // Ignore native inputs (e.g., CodeMirror search box)
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((lower === "z" && e.shiftKey) || lower === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigateUnresolved, handleUndo, handleRedo]);

  const markUserScrollOwner = useCallback((pane: "left" | "center" | "right") => {
    userScrollOwnerRef.current = { pane, until: performance.now() + 650 };
  }, []);

  // Anchor-based 3-way synchronized scrolling with strict user-owner & programmatic-scroll guards
  const syncFromPane = useCallback(
    (source: "left" | "center" | "right") => {
      scheduleRedraw();
      if (!syncScroll) return;

      const now = performance.now();
      const owner = userScrollOwnerRef.current;
      if (owner.pane && owner.until > now && owner.pane !== source) {
        return;
      }

      const mapPane = {
        left: localPaneRef.current,
        center: centerPaneRef.current,
        right: remotePaneRef.current,
      };
      const srcView = mapPane[source]?.getView();
      if (!srcView) return;

      const srcDom = srcView.scrollDOM;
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

      const paneLines = {
        left: localPaneRef.current?.getView()?.state.doc.lines ?? 1,
        center: centerPaneRef.current?.getView()?.state.doc.lines ?? 1,
        right: remotePaneRef.current?.getView()?.state.doc.lines ?? 1,
      };

      const getChunkRange = (
        c: LiveMergeChunk,
        p: "left" | "center" | "right"
      ): [number, number] => {
        if (p === "left") return [c.leftStart, c.leftEnd];
        if (p === "center") return [c.resultStart, c.resultEnd];
        return [c.rightStart, c.rightEnd];
      };

      const mapLineToTarget = (target: "left" | "center" | "right"): number => {
        const anchors: Array<[number, number]> = [[0, 0]];
        for (const c of chunks) {
          const [s0, s1] = getChunkRange(c, source);
          const [t0, t1] = getChunkRange(c, target);
          anchors.push([s0, t0], [s1, t1]);
        }
        anchors.push([Math.max(1, paneLines[source]), Math.max(1, paneLines[target])]);

        for (let i = 0; i < anchors.length - 1; i++) {
          const [a0, b0] = anchors[i];
          const [a1, b1] = anchors[i + 1];
          if (srcLineFloat >= a0 && srcLineFloat <= a1) {
            if (a1 === a0) return b0;
            const t = (srcLineFloat - a0) / (a1 - a0);
            return b0 + t * (b1 - b0);
          }
        }
        return srcLineFloat;
      };

      for (const key of ["left", "center", "right"] as const) {
        if (key === source) continue;
        const dstView = mapPane[key]?.getView();
        if (!dstView) continue;
        const dstDom = dstView.scrollDOM;
        const dstMax = Math.max(0, dstDom.scrollHeight - dstDom.clientHeight);
        const dstMaxLeft = Math.max(0, dstDom.scrollWidth - dstDom.clientWidth);

        let nextTop = dstDom.scrollTop;
        let needTop = false;
        if (dstMax > 0) {
          const dstLineFloat = mapLineToTarget(key);
          const dstTotal = dstView.state.doc.lines;
          const dstIdx = Math.max(0, Math.min(Math.floor(dstLineFloat), dstTotal - 1));
          const dstFrac = dstLineFloat - Math.floor(dstLineFloat);
          const dstBlock = dstView.lineBlockAt(dstView.state.doc.line(dstIdx + 1).from);

          const desiredCenterY = dstBlock.top + dstFrac * dstBlock.height;
          nextTop = Math.max(
            0,
            Math.min(dstMax, desiredCenterY - dstDom.clientHeight * 0.5)
          );
          needTop = Math.abs(dstDom.scrollTop - nextTop) > 1.5;
        }

        const nextLeft = Math.max(0, Math.min(dstMaxLeft, srcDom.scrollLeft));
        const needLeft = Math.abs(dstDom.scrollLeft - nextLeft) > 1.5;

        if (needTop || needLeft) {
          programmaticScrollRef.current[key] = {
            top: needTop ? nextTop : dstDom.scrollTop,
            left: needLeft ? nextLeft : dstDom.scrollLeft,
            until: performance.now() + 220,
          };
          if (needTop) dstDom.scrollTop = nextTop;
          if (needLeft) dstDom.scrollLeft = nextLeft;
        }
      }
      scheduleRedraw();
    },
    [syncScroll, chunks, scheduleRedraw]
  );

  // Manual edits in Center Result pane: push coalesced snapshot before first keystroke of a burst
  const handleCenterTextChange = useCallback(
    (nextContent: string) => {
      if (!internalChunkEditRef.current && nextContent !== latestContentRef.current) {
        if (!typingBurstOpenRef.current) {
          const snap: MergeSnapshot = {
            content: latestContentRef.current,
            chunks: cloneChunks(latestChunksRef.current),
            activeChunkId: latestActiveIdRef.current,
          };
          undoStackRef.current.push(snap);
          if (undoStackRef.current.length > MAX_HISTORY) {
            undoStackRef.current.shift();
          }
          redoStackRef.current = [];
          typingBurstOpenRef.current = true;
          syncHistoryCounts();
        }
        window.clearTimeout(typingBurstTimerRef.current);
        typingBurstTimerRef.current = window.setTimeout(() => {
          typingBurstOpenRef.current = false;
        }, 450);
      }
      latestContentRef.current = nextContent;
      setResultContent(nextContent);
    },
    [syncHistoryCounts]
  );

  // Track manual line additions/deletions inside Center Result pane
  const handleCenterLineDelta = useCallback(
    ({ fromLine, toLine, lineDelta }: { fromLine: number; toLine: number; lineDelta: number }) => {
      if (internalChunkEditRef.current || lineDelta === 0) return;
      setChunks((prev) =>
        prev.map((c) => {
          if (toLine < c.resultStart) {
            return {
              ...c,
              resultStart: Math.max(0, c.resultStart + lineDelta),
              resultEnd: Math.max(0, c.resultEnd + lineDelta),
            };
          }
          if (fromLine <= c.resultEnd && toLine >= c.resultStart) {
            return {
              ...c,
              resultEnd: Math.max(c.resultStart, c.resultEnd + lineDelta),
            };
          }
          return c;
        })
      );
    },
    []
  );

  // Accept Left (>>) or Accept Right (<<) on a chunk
  const handleAcceptSide = useCallback(
    (side: "left" | "right", targetChunk: LiveMergeChunk) => {
      const centerView = centerPaneRef.current?.getView();
      if (!centerView) return;

      pushUndoSnapshot();

      const sourceLines =
        side === "left"
          ? getLinesSlice(localFile.content, targetChunk.leftStart, targetChunk.leftEnd)
          : getLinesSlice(remoteFile.content, targetChunk.rightStart, targetChunk.rightEnd);

      const otherAlreadyApplied =
        side === "left" ? targetChunk.rightApplied : targetChunk.leftApplied;

      const replaceStart = otherAlreadyApplied
        ? targetChunk.resultEnd
        : targetChunk.resultStart;
      const replaceEnd = targetChunk.resultEnd;

      const changeSpec = buildLineRangeChange(
        centerView.state.doc,
        replaceStart,
        replaceEnd,
        sourceLines
      );

      internalChunkEditRef.current = true;
      centerPaneRef.current?.applyChanges(changeSpec);
      internalChunkEditRef.current = false;
      latestContentRef.current = centerView.state.doc.toString();

      const oldSpan = replaceEnd - replaceStart;
      const delta = sourceLines.length - oldSpan;

      const nextChunks = latestChunksRef.current.map((c) => {
        if (c.id === targetChunk.id) {
          const newEnd = otherAlreadyApplied
            ? c.resultEnd + sourceLines.length
            : c.resultStart + sourceLines.length;
          // In IDEA, when one side of a conflict is empty (deletion, 0 lines),
          // accepting either side resolves the entire conflict immediately
          // because appending 0 lines from the empty side is a no-op.
          const leftIsEmpty = c.leftStart === c.leftEnd;
          const rightIsEmpty = c.rightStart === c.rightEnd;
          const markBoth = c.kind === "both_same" || leftIsEmpty || rightIsEmpty;
          return {
            ...c,
            resultEnd: newEnd,
            leftResolved: side === "left" || markBoth ? true : c.leftResolved,
            rightResolved: side === "right" || markBoth ? true : c.rightResolved,
            leftApplied: side === "left" ? true : c.leftApplied,
            rightApplied: side === "right" ? true : c.rightApplied,
          };
        }
        if (c.id > targetChunk.id) {
          return {
            ...c,
            resultStart: Math.max(0, c.resultStart + delta),
            resultEnd: Math.max(0, c.resultEnd + delta),
          };
        }
        return c;
      });
      latestChunksRef.current = nextChunks;
      setChunks(nextChunks);

      // Reveal newly expanded chunk bottom if it grew past the viewport, then force fresh ribbon redraw
      const updatedTarget = nextChunks.find((c) => c.id === targetChunk.id);
      if (updatedTarget) {
        programmaticScrollRef.current.center = {
          top: -1,
          left: -1,
          until: performance.now() + 240,
        };
        centerPaneRef.current?.ensureRangeVisible(
          updatedTarget.resultStart,
          updatedTarget.resultEnd
        );
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => scheduleRedraw());
      });
    },
    [localFile.content, remoteFile.content, pushUndoSnapshot, scheduleRedraw]
  );

  // Ignore Left or Right change (×) — now 100% Undoable & Redoable!
  const handleIgnoreSide = useCallback(
    (side: "left" | "right", targetChunk: LiveMergeChunk) => {
      pushUndoSnapshot();
      const nextChunks = latestChunksRef.current.map((c) => {
        if (c.id !== targetChunk.id) return c;
        const markBoth = c.kind === "both_same";
        return {
          ...c,
          leftResolved: side === "left" || markBoth ? true : c.leftResolved,
          rightResolved: side === "right" || markBoth ? true : c.rightResolved,
        };
      });
      latestChunksRef.current = nextChunks;
      setChunks(nextChunks);
    },
    [pushUndoSnapshot]
  );

  // IDEA Magic Wand: Resolve all non-conflicting changes in one atomic undoable step
  const handleResolveSimpleConflicts = useCallback(() => {
    const centerView = centerPaneRef.current?.getView();
    if (!centerView) return;

    const curChunks = latestChunksRef.current;
    const toResolve = curChunks.filter(
      (c) => c.kind !== "conflict" && (!c.leftResolved || !c.rightResolved)
    );
    if (toResolve.length === 0) return;

    pushUndoSnapshot();

    const sortedDesc = [...toResolve].sort((a, b) => b.resultStart - a.resultStart);
    const changeSpecs = sortedDesc.map((c) => {
      const replacement =
        c.kind === "right_only"
          ? getLinesSlice(remoteFile.content, c.rightStart, c.rightEnd)
          : getLinesSlice(localFile.content, c.leftStart, c.leftEnd);
      return buildLineRangeChange(
        centerView.state.doc,
        c.resultStart,
        c.resultEnd,
        replacement
      );
    });

    internalChunkEditRef.current = true;
    centerPaneRef.current?.applyChanges(changeSpecs);
    internalChunkEditRef.current = false;
    latestContentRef.current = centerView.state.doc.toString();

    let cumulativeDelta = 0;
    const nextChunks: LiveMergeChunk[] = curChunks.map((c) => {
      const shiftedStart = Math.max(0, c.resultStart + cumulativeDelta);
      const shiftedEnd = Math.max(shiftedStart, c.resultEnd + cumulativeDelta);

      if (c.kind !== "conflict" && (!c.leftResolved || !c.rightResolved)) {
        const replacementLen =
          c.kind === "right_only"
            ? c.rightEnd - c.rightStart
            : c.leftEnd - c.leftStart;
        const delta = replacementLen - (c.resultEnd - c.resultStart);
        cumulativeDelta += delta;
        return {
          ...c,
          resultStart: shiftedStart,
          resultEnd: shiftedStart + replacementLen,
          leftResolved: true,
          rightResolved: true,
          leftApplied: c.kind !== "right_only",
          rightApplied: c.kind === "right_only",
        };
      }

      return {
        ...c,
        resultStart: shiftedStart,
        resultEnd: shiftedEnd,
      };
    });

    latestChunksRef.current = nextChunks;
    setChunks(nextChunks);

    const nextConflict = nextChunks.find(
      (c) => !c.leftResolved || !c.rightResolved
    );
    if (nextConflict) {
      requestAnimationFrame(() => jumpToChunk(nextConflict));
    }
  }, [localFile.content, remoteFile.content, jumpToChunk, pushUndoSnapshot]);

  const handleApplyClick = useCallback(() => {
    if (unresolvedConflicts.length > 0) {
      setConfirmUnresolved(true);
      return;
    }
    void onApplyMerge(resultContent);
  }, [unresolvedConflicts.length, onApplyMerge, resultContent]);

  const triggerMergeHistory = useCallback(
    (
      pane: "local" | "center" | "remote",
      startLine: number,
      endLine: number,
      selectedText = "",
      queryMode: "lines" | "file" | "search" = "lines"
    ) => {
      const file = pane === "remote" ? remoteFile : localFile;
      const targetPath = file.revealPath ?? outputPath ?? file.path;
      if (!targetPath) return;
      const currentContent =
        pane === "center"
          ? latestContentRef.current
          : pane === "remote"
            ? remoteFile.content
            : localFile.content;
      onShowSelectionHistory({
        filePath: targetPath,
        repoRoot: file.repoRoot,
        relPath: file.displayPath,
        gitRef: file.gitRef ?? (pane === "remote" ? "MERGE_HEAD" : "HEAD"),
        startLine,
        endLine,
        currentContent,
        selectedText,
        displayName: file.title,
        branchLabel:
          pane === "center"
            ? localFile.branchLabel ?? "HEAD"
            : file.branchLabel,
        initialQueryMode: queryMode,
      });
    },
    [localFile, remoteFile, outputPath, onShowSelectionHistory]
  );

  const openMergeContextMenu = useCallback(
    (
      pane: "local" | "center" | "remote",
      payload: EditorContextMenuPayload
    ) => {
      const file = pane === "remote" ? remoteFile : localFile;
      const targetPath = file.revealPath ?? outputPath ?? file.path;
      setContextMenu({
        x: payload.clientX,
        y: payload.clientY,
        startLine: payload.startLine,
        endLine: payload.endLine,
        selectedText: payload.selectedText,
        canShowHistory: Boolean(targetPath),
        revealPath: targetPath,
        onShowHistory: () =>
          triggerMergeHistory(
            pane,
            payload.startLine,
            payload.endLine,
            payload.selectedText,
            "lines"
          ),
        onShowFileHistory: () =>
          triggerMergeHistory(
            pane,
            payload.startLine,
            payload.endLine,
            payload.selectedText,
            "file"
          ),
        onSearchCodeHistory: () =>
          triggerMergeHistory(
            pane,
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
    [localFile, remoteFile, outputPath, triggerMergeHistory]
  );

  const activeUnresolvedIdx = unresolvedChunks.findIndex(
    (c) => c.id === activeChunkId
  );

  const maxLines = Math.max(
    1,
    localFile.content.split("\n").length,
    resultContent.split("\n").length,
    remoteFile.content.split("\n").length
  );

  return (
    <>
      {/* IDEA-Style 3-Way Merge Toolbar */}
      <header className="toolbar">
        <div className="toolbar-group">
          {!invokedFromCli && (
            <>
              <button
                type="button"
                className="tb-btn icon-only"
                title="Welcome / Home"
                onClick={onReturnWelcome}
              >
                <Home size={15} />
              </button>
              <div className="toolbar-divider" />
            </>
          )}

          <button
            type="button"
            className="tb-btn icon-only"
            title={
              unresolvedChunks.length <= 1
                ? "Previous Change (unavailable: fewer than 2 remaining)"
                : "Previous Unresolved Change (Shift+F7 / Alt+Up)"
            }
            disabled={unresolvedChunks.length <= 1}
            onClick={() => navigateUnresolved(-1)}
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            className="tb-btn icon-only"
            title={
              unresolvedChunks.length <= 1
                ? "Next Change (unavailable: fewer than 2 remaining)"
                : "Next Unresolved Change (F7 / Alt+Down)"
            }
            disabled={unresolvedChunks.length <= 1}
            onClick={() => navigateUnresolved(1)}
          >
            <ArrowDown size={15} />
          </button>

          <span className="hunk-counter">
            {unresolvedChunks.length === 0
              ? "Done"
              : `${activeUnresolvedIdx >= 0 ? activeUnresolvedIdx + 1 : 1} / ${unresolvedChunks.length}`}
          </span>

          <div className="toolbar-divider" />

          {unresolvedConflicts.length > 0 ? (
            <span className="conflict-pill">
              <AlertTriangle size={12} />
              {unresolvedConflicts.length}{" "}
              {unresolvedConflicts.length === 1 ? "conflict" : "conflicts"}
            </span>
          ) : unresolvedChunks.length === 0 ? (
            <span className="resolved-pill">
              <CheckCircle2 size={12} />
              All resolved
            </span>
          ) : (
            <span className="resolved-pill">
              0 conflicts · {unresolvedChunks.length} auto-resolvable
            </span>
          )}

          <div className="toolbar-divider" />

          <button
            type="button"
            className="tb-btn magic-btn"
            disabled={simpleResolvableCount === 0}
            title="Automatically apply all non-conflicting changes (IDEA Magic Wand)"
            onClick={handleResolveSimpleConflicts}
          >
            <Wand2 size={14} />
            Resolve Non-Conflicting ({simpleResolvableCount})
          </button>

          <select
            className="tb-select"
            title="Highlighting level"
            value={highlightPolicy}
            onChange={(e) =>
              void handleHighlightPolicyChange(e.target.value as HighlightPolicy)
            }
          >
            <option value="chars">Highlight chars (IDEA)</option>
            <option value="words">Highlight words</option>
            <option value="lines">Highlight lines</option>
            <option value="none">Do not highlight</option>
          </select>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className={`tb-btn icon-only${syncScroll ? " active" : ""}`}
            title="Synchronize Scrolling"
            onClick={onToggleSyncScroll}
          >
            <Link2 size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn icon-only${wordWrap ? " active" : ""}`}
            title="Toggle Soft Wraps"
            onClick={onToggleWordWrap}
          >
            <WrapText size={15} />
          </button>
          <button
            type="button"
            className="tb-btn"
            title="Configure CLI, git difftool & git mergetool"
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

          <div className="toolbar-divider" />

          <button
            type="button"
            className="tb-btn"
            title="Abort merge without saving (exit code 1 for git mergetool)"
            onClick={() => void onAbortMerge()}
          >
            <XCircle size={14} />
            Abort
          </button>

          <button
            type="button"
            className="tb-btn apply-primary"
            title={
              outputPath
                ? `Save merged result to ${outputPath} and finish`
                : "Finish merge"
            }
            onClick={handleApplyClick}
          >
            <Check size={14} />
            Apply &amp; Finish
          </button>
        </div>
      </header>

      {/* 3-Column Pane Headers */}
      <div className="pane-headers-row">
        <div className="pane-header">
          <div className="pane-title-group">
            <span className="readonly-badge" title="Read-only Local (Yours)">
              <Lock size={10} />
            </span>
            {localFile.branchLabel && (
              <span className="branch-pill">
                <GitBranch size={10} />
                {localFile.branchLabel}
              </span>
            )}
            <PathHoverLabel
              filename={localFile.title}
              fullPath={localFile.revealPath ?? outputPath ?? localFile.path}
            />
          </div>
          <div className="pane-actions">
            <button
              type="button"
              className="mini-btn"
              title="Find in Local"
              onClick={() => localPaneRef.current?.triggerSearch()}
            >
              <Search size={12} />
            </button>
          </div>
        </div>

        <div className="pane-header-merge-spacer" />

        <div className="pane-header">
          <div className="pane-title-group">
            <PathHoverLabel
              filename="Result (Merged)"
              displayPath={localFile.displayPath ?? outputPath}
              fullPath={localFile.revealPath ?? outputPath}
            />
          </div>
          <div className="pane-actions">
            {(localFile.revealPath ?? outputPath) && (
              <button
                type="button"
                className="mini-btn"
                title="Reveal file in Finder / File Manager"
                onClick={() =>
                  void revealInFolder((localFile.revealPath ?? outputPath)!)
                }
              >
                <FolderSearch size={12} />
              </button>
            )}
            <button
              type="button"
              className="mini-btn"
              title="Find in Result"
              onClick={() => centerPaneRef.current?.triggerSearch()}
            >
              <Search size={12} />
            </button>
            <button
              type="button"
              className="mini-btn"
              title="Undo Merge Action (Cmd/Ctrl+Z)"
              disabled={historyCounts.undo === 0}
              onClick={handleUndo}
            >
              <Undo2 size={12} />
            </button>
            <button
              type="button"
              className="mini-btn"
              title="Redo Merge Action (Cmd/Ctrl+Shift+Z)"
              disabled={historyCounts.redo === 0}
              onClick={handleRedo}
            >
              <Redo2 size={12} />
            </button>
          </div>
        </div>

        <div className="pane-header-merge-spacer" />

        <div className="pane-header">
          <div className="pane-title-group">
            <span className="readonly-badge" title="Read-only Remote (Theirs)">
              <Lock size={10} />
            </span>
            {remoteFile.branchLabel && (
              <span className="branch-pill right">
                <GitBranch size={10} />
                {remoteFile.branchLabel}
              </span>
            )}
            <PathHoverLabel
              filename={remoteFile.title}
              fullPath={remoteFile.revealPath ?? outputPath ?? remoteFile.path}
            />
          </div>
          <div className="pane-actions">
            <button
              type="button"
              className="mini-btn"
              title="Find in Remote"
              onClick={() => remotePaneRef.current?.triggerSearch()}
            >
              <Search size={12} />
            </button>
          </div>
        </div>

        <div className="pane-header-ruler-spacer" />
      </div>

      {/* 3-Pane Merge Canvas */}
      <main className="workspace-body">
        <CodeEditorPane
          ref={localPaneRef}
          side="left"
          content={localFile.content}
          languageExtension={langExt}
          theme={theme}
          readOnly={true}
          wordWrap={wordWrap}
          hunks={localHunks}
          equalBlocks={[]}
          activeHunkId={activeChunkId}
          highlightPolicy={highlightPolicy}
          collapseUnchanged={false}
          expandedBlocks={emptyExpandedSet}
          onExpandBlock={() => {}}
          onChange={() => {}}
          onScroll={() => syncFromPane("left")}
          onLayoutChange={scheduleRedraw}
          onUserInteract={() => markUserScrollOwner("left")}
          onSaveShortcut={() => {}}
          onContextMenu={(p) => openMergeContextMenu("local", p)}
          onHistoryShortcut={({ startLine, endLine, selectedText }) =>
            triggerMergeHistory("local", startLine, endLine, selectedText, "lines")
          }
        />

        <MergeConnectorGutter
          side="left"
          chunks={chunks}
          activeChunkId={activeChunkId}
          leftPaneRef={localPaneRef}
          rightPaneRef={centerPaneRef}
          redrawTick={redrawTick}
          onAccept={(c) => handleAcceptSide("left", c)}
          onIgnore={(c) => handleIgnoreSide("left", c)}
          onSelectChunk={jumpToChunk}
        />

        <CodeEditorPane
          ref={centerPaneRef}
          side="left"
          content={resultContent}
          languageExtension={langExt}
          theme={theme}
          readOnly={false}
          wordWrap={wordWrap}
          hunks={centerHunks}
          equalBlocks={[]}
          activeHunkId={activeChunkId}
          highlightPolicy={highlightPolicy}
          collapseUnchanged={false}
          expandedBlocks={emptyExpandedSet}
          onExpandBlock={() => {}}
          onChange={handleCenterTextChange}
          onUserLineDelta={handleCenterLineDelta}
          onScroll={() => syncFromPane("center")}
          onLayoutChange={scheduleRedraw}
          onUserInteract={() => markUserScrollOwner("center")}
          onSaveShortcut={handleApplyClick}
          onUndoShortcut={handleUndo}
          onRedoShortcut={handleRedo}
          onContextMenu={(p) => openMergeContextMenu("center", p)}
          onHistoryShortcut={({ startLine, endLine, selectedText }) =>
            triggerMergeHistory("center", startLine, endLine, selectedText, "lines")
          }
        />

        <MergeConnectorGutter
          side="right"
          chunks={chunks}
          activeChunkId={activeChunkId}
          leftPaneRef={centerPaneRef}
          rightPaneRef={remotePaneRef}
          redrawTick={redrawTick}
          onAccept={(c) => handleAcceptSide("right", c)}
          onIgnore={(c) => handleIgnoreSide("right", c)}
          onSelectChunk={jumpToChunk}
        />

        <CodeEditorPane
          ref={remotePaneRef}
          side="right"
          content={remoteFile.content}
          languageExtension={langExt}
          theme={theme}
          readOnly={true}
          wordWrap={wordWrap}
          hunks={remoteHunks}
          equalBlocks={[]}
          activeHunkId={activeChunkId}
          highlightPolicy={highlightPolicy}
          collapseUnchanged={false}
          expandedBlocks={emptyExpandedSet}
          onExpandBlock={() => {}}
          onChange={() => {}}
          onScroll={() => syncFromPane("right")}
          onLayoutChange={scheduleRedraw}
          onUserInteract={() => markUserScrollOwner("right")}
          onSaveShortcut={() => {}}
          onContextMenu={(p) => openMergeContextMenu("remote", p)}
          onHistoryShortcut={({ startLine, endLine, selectedText }) =>
            triggerMergeHistory("remote", startLine, endLine, selectedText, "lines")
          }
        />

        <OverviewRuler
          hunks={centerHunks}
          totalLines={maxLines}
          activeHunkId={activeChunkId}
          onSelectHunk={(h) => {
            const target = chunks.find((c) => c.id === h.id);
            if (target) jumpToChunk(target);
          }}
        />
      </main>

      {/* Bottom Status Bar */}
      <footer className="status-bar">
        <div className="status-group">
          <span>
            3-Way Merge · {langMeta.label} · {outputEncoding} · {outputLineEnding}
          </span>
        </div>
        <div className="status-group">
          <span>
            {unresolvedChunks.length === 0
              ? "All changes resolved — click Apply & Finish to save"
              : `${unresolvedConflicts.length} conflicts · ${simpleResolvableCount} non-conflicting remaining`}
          </span>
        </div>
      </footer>

      {/* Confirmation dialog if unresolved conflicts remain */}
      {confirmUnresolved && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmUnresolved(false)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Unresolved Conflicts Remaining</h3>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                There {unresolvedConflicts.length === 1 ? "is" : "are"} still{" "}
                <strong>{unresolvedConflicts.length}</strong> unresolved{" "}
                {unresolvedConflicts.length === 1 ? "conflict" : "conflicts"}.
                Save the current Result pane anyway?
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setConfirmUnresolved(false)}
                >
                  Continue Resolving
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setConfirmUnresolved(false);
                    void onApplyMerge(resultContent);
                  }}
                >
                  Save &amp; Apply Anyway
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <EditorContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
      />
    </>
  );
}
