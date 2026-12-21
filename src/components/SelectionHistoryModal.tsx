import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Columns2,
  Copy,
  FileClock,
  FileCode2,
  Files,
  FoldVertical,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  History,
  Info,
  Loader2,
  Rows2,
  Search,
  SearchCode,
  X,
} from "lucide-react";
import {
  computeDiff,
  getCommitDetails,
  getCommitFileDiff,
  getFileHistory,
  getSelectionHistory,
  searchCodeHistory,
} from "../services/tauri";
import type {
  CommitDetails,
  CommitFileChange,
  CommitFileDiff,
  DiffResult,
  InlineSpan,
  SelectionHistoryEntry,
  SelectionHistoryRequest,
} from "../types/diff";
import {
  DEFAULT_HISTORY_LAYOUT,
  clampHistoryFilesWidth,
  clampHistoryListRatio,
  loadHistoryLayoutPrefs,
  saveHistoryLayoutPrefs,
} from "../utils/prefs";

export interface CompareCommitPayload {
  repoRoot: string;
  commitHash: string;
  shortHash: string;
  relPath: string;
}

export interface SelectionHistoryModalProps {
  request: SelectionHistoryRequest & {
    displayName: string;
    branchLabel?: string | null;
    selectedText?: string;
    initialQueryMode?: "lines" | "file" | "search";
    initialSearchQuery?: string;
    initialScopeMode?: "selection" | "commit";
  };
  /** When true, renders full-bleed inside FileHistoryWorkspace without a modal backdrop or duplicate header */
  embedded?: boolean;
  onQueryModeChange?: (mode: "file" | "lines" | "search") => void;
  onCompareCommitWithCurrent?: (payload: CompareCommitPayload) => void;
  onClose?: () => void;
}

function extractBestSearchSnippet(selectedText?: string): string {
  if (!selectedText) return "";
  const lines = selectedText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && !/^[{}\[\]();,]+$/.test(l));
  if (lines.length === 0) return selectedText.trim().slice(0, 80);
  // Prefer the longest meaningful line (capped to 100 chars for exact -S match)
  lines.sort((a, b) => b.length - a.length);
  return lines[0].slice(0, 100);
}

function renderInlineHighlightedLine(
  text: string,
  spans: InlineSpan[] | undefined
) {
  if (!spans || spans.length === 0) return text || " ";
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    const from = Math.max(cursor, Math.min(s.fromCol, text.length));
    const to = Math.max(from, Math.min(s.toCol, text.length));
    if (from > cursor) parts.push(text.slice(cursor, from));
    if (to > from) {
      parts.push(
        <span key={i} className="diff-inline-modify">
          {text.slice(from, to)}
        </span>
      );
    }
    cursor = to;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length > 0 ? parts : " ";
}

function parsePatchStartLines(rawPatch: string): {
  leftStart: number;
  rightStart: number;
} {
  const m = rawPatch.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/m);
  if (!m) return { leftStart: 1, rightStart: 1 };
  return {
    leftStart: Math.max(1, Number(m[1]) || 1),
    rightStart: Math.max(1, Number(m[2]) || 1),
  };
}

interface PaneLineItem {
  isFold?: boolean;
  foldKey?: string;
  hiddenCount?: number;
  lineNum: number | null;
  text: string;
  kind: "equal" | "modify" | "insert" | "delete";
  spans?: InlineSpan[];
  anchorLineTop?: "insert" | "delete";
  anchorLineBottom?: "insert" | "delete";
}

interface RibbonHunk {
  id: number;
  kind: "modify" | "insert" | "delete";
  leftRowStart: number;
  leftRowEnd: number;
  rightRowStart: number;
  rightRowEnd: number;
}

interface CompactSideModel {
  leftItems: PaneLineItem[];
  rightItems: PaneLineItem[];
  hunks: RibbonHunk[];
  anchors: Array<[number, number]>;
}

const EMPTY_COMPACT_MODEL: CompactSideModel = {
  leftItems: [],
  rightItems: [],
  hunks: [],
  anchors: [],
};

const HISTORY_GUTTER_W = 36;

function buildCompactSideModel(
  oldText: string,
  newText: string,
  diff: DiffResult,
  leftLineBase = 1,
  rightLineBase = 1,
  foldUnchanged = false,
  expandedFolds: Set<string> = new Set(),
  contextLines = 3
): CompactSideModel {
  const leftLines = oldText === "" ? [] : oldText.split("\n");
  const rightLines = newText === "" ? [] : newText.split("\n");

  const leftSpanMap = new Map<number, InlineSpan[]>();
  const rightSpanMap = new Map<number, InlineSpan[]>();
  for (const h of diff.hunks) {
    for (const sp of h.leftInline) {
      const list = leftSpanMap.get(sp.line) ?? [];
      list.push(sp);
      leftSpanMap.set(sp.line, list);
    }
    for (const sp of h.rightInline) {
      const list = rightSpanMap.get(sp.line) ?? [];
      list.push(sp);
      rightSpanMap.set(sp.line, list);
    }
  }

  const leftItems: PaneLineItem[] = [];
  const rightItems: PaneLineItem[] = [];
  const hunks: RibbonHunk[] = [];
  const anchors: Array<[number, number]> = [[0, 0]];

  const shouldFold =
    foldUnchanged &&
    diff.hunks.length > 0 &&
    Math.max(leftLines.length, rightLines.length) > 16;

  const pushEqualSegment = (
    lStart: number,
    rStart: number,
    count: number,
    isLeading: boolean,
    isTrailing: boolean
  ) => {
    if (count <= 0) return;
    const headKeep = isLeading ? 0 : contextLines;
    const tailKeep = isTrailing ? 0 : contextLines;
    const hiddenStart = headKeep;
    const hiddenEnd = count - tailKeep;
    const hiddenCount = hiddenEnd - hiddenStart;
    const foldKey = `fold-${lStart}-${rStart}-${count}`;

    if (shouldFold && hiddenCount >= 6 && !expandedFolds.has(foldKey)) {
      for (let k = 0; k < hiddenStart; k++) {
        leftItems.push({
          lineNum: leftLineBase + lStart + k,
          text: leftLines[lStart + k] ?? "",
          kind: "equal",
        });
        rightItems.push({
          lineNum: rightLineBase + rStart + k,
          text: rightLines[rStart + k] ?? "",
          kind: "equal",
        });
      }
      anchors.push([leftItems.length, rightItems.length]);
      leftItems.push({
        isFold: true,
        foldKey,
        hiddenCount,
        lineNum: null,
        text: "",
        kind: "equal",
      });
      rightItems.push({
        isFold: true,
        foldKey,
        hiddenCount,
        lineNum: null,
        text: "",
        kind: "equal",
      });
      anchors.push([leftItems.length, rightItems.length]);
      for (let k = hiddenEnd; k < count; k++) {
        leftItems.push({
          lineNum: leftLineBase + lStart + k,
          text: leftLines[lStart + k] ?? "",
          kind: "equal",
        });
        rightItems.push({
          lineNum: rightLineBase + rStart + k,
          text: rightLines[rStart + k] ?? "",
          kind: "equal",
        });
      }
    } else {
      for (let k = 0; k < count; k++) {
        leftItems.push({
          lineNum: leftLineBase + lStart + k,
          text: leftLines[lStart + k] ?? "",
          kind: "equal",
        });
        rightItems.push({
          lineNum: rightLineBase + rStart + k,
          text: rightLines[rStart + k] ?? "",
          kind: "equal",
        });
      }
    }
  };

  let lCur = 0;
  let rCur = 0;

  for (let hi = 0; hi < diff.hunks.length; hi++) {
    const h = diff.hunks[hi];
    const eqCount = Math.min(h.leftStart - lCur, h.rightStart - rCur);
    pushEqualSegment(lCur, rCur, eqCount, hi === 0, false);

    const leftRowStart = leftItems.length;
    const rightRowStart = rightItems.length;
    anchors.push([leftRowStart, rightRowStart]);

    const ribbonKind: "modify" | "insert" | "delete" =
      h.kind === "insert"
        ? "insert"
        : h.kind === "delete"
          ? "delete"
          : "modify";

    for (let li = h.leftStart; li < h.leftEnd; li++) {
      leftItems.push({
        lineNum: leftLineBase + li,
        text: leftLines[li] ?? "",
        kind: ribbonKind === "delete" ? "delete" : "modify",
        spans: leftSpanMap.get(li),
      });
    }
    for (let ri = h.rightStart; ri < h.rightEnd; ri++) {
      rightItems.push({
        lineNum: rightLineBase + ri,
        text: rightLines[ri] ?? "",
        kind: ribbonKind === "insert" ? "insert" : "modify",
        spans: rightSpanMap.get(ri),
      });
    }

    const leftRowEnd = leftItems.length;
    const rightRowEnd = rightItems.length;
    anchors.push([leftRowEnd, rightRowEnd]);

    hunks.push({
      id: hi,
      kind: ribbonKind,
      leftRowStart,
      leftRowEnd,
      rightRowStart,
      rightRowEnd,
    });

    lCur = h.leftEnd;
    rCur = h.rightEnd;
  }

  const tailCount = Math.min(leftLines.length - lCur, rightLines.length - rCur);
  pushEqualSegment(lCur, rCur, tailCount, diff.hunks.length === 0, true);
  lCur += tailCount;
  rCur += tailCount;
  while (lCur < leftLines.length) {
    leftItems.push({
      lineNum: leftLineBase + lCur,
      text: leftLines[lCur] ?? "",
      kind: "equal",
    });
    lCur++;
  }
  while (rCur < rightLines.length) {
    rightItems.push({
      lineNum: rightLineBase + rCur,
      text: rightLines[rCur] ?? "",
      kind: "equal",
    });
    rCur++;
  }

  // Attach crisp IDEA-style hairline markers on 0-height insert/delete anchor positions
  for (const rh of hunks) {
    if (rh.leftRowStart === rh.leftRowEnd && leftItems.length > 0) {
      if (rh.leftRowStart < leftItems.length) {
        leftItems[rh.leftRowStart].anchorLineTop = "insert";
      } else {
        leftItems[leftItems.length - 1].anchorLineBottom = "insert";
      }
    }
    if (rh.rightRowStart === rh.rightRowEnd && rightItems.length > 0) {
      if (rh.rightRowStart < rightItems.length) {
        rightItems[rh.rightRowStart].anchorLineTop = "delete";
      } else {
        rightItems[rightItems.length - 1].anchorLineBottom = "delete";
      }
    }
  }

  anchors.push([Math.max(1, leftItems.length), Math.max(1, rightItems.length)]);

  return { leftItems, rightItems, hunks, anchors };
}

function mapAnchorRow(
  srcRow: number,
  anchors: Array<[number, number]>,
  fromSide: "left" | "right"
): number {
  if (anchors.length === 0) return srcRow;
  const sIdx = fromSide === "left" ? 0 : 1;
  const dIdx = fromSide === "left" ? 1 : 0;

  let prev = anchors[0];
  if (srcRow <= prev[sIdx]) return prev[dIdx];
  for (let i = 1; i < anchors.length; i++) {
    const curr = anchors[i];
    if (srcRow <= curr[sIdx]) {
      const span = curr[sIdx] - prev[sIdx];
      if (span <= 0) return curr[dIdx];
      const t = (srcRow - prev[sIdx]) / span;
      return prev[dIdx] + t * (curr[dIdx] - prev[dIdx]);
    }
    prev = curr;
  }
  return prev[dIdx];
}

interface SyncedSideBySideProps {
  leftHeader: string;
  rightHeader: string;
  model: CompactSideModel;
  activeHunkIdx?: number;
  scrollToHunk?: { hunkIdx: number; seq: number } | null;
  onSelectHunk?: (hunkIdx: number) => void;
  onExpandFold?: (foldKey: string) => void;
}

function SyncedSideBySideView({
  leftHeader,
  rightHeader,
  model,
  activeHunkIdx = 0,
  scrollToHunk,
  onSelectHunk,
  onExpandFold,
}: SyncedSideBySideProps) {
  const leftBodyRef = useRef<HTMLDivElement | null>(null);
  const rightBodyRef = useRef<HTMLDivElement | null>(null);
  const leftRowElsRef = useRef<HTMLElement[]>([]);
  const rightRowElsRef = useRef<HTMLElement[]>([]);
  const gutterBodyRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ribbonGeomsRef = useRef<
    Array<{ id: number; lTop: number; lBot: number; rTop: number; rBot: number }>
  >([]);
  const drawRafRef = useRef<number>(0);

  const programmaticRef = useRef<{
    left: { top: number; left: number; until: number };
    right: { top: number; left: number; until: number };
  }>({
    left: { top: -1, left: -1, until: 0 },
    right: { top: -1, left: -1, until: 0 },
  });

  const drawRibbons = useCallback(() => {
    const left = leftBodyRef.current;
    const right = rightBodyRef.current;
    const gutter = gutterBodyRef.current;
    const canvas = canvasRef.current;
    if (!left || !right || !gutter || !canvas) return;

    const height = gutter.clientHeight;
    if (height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(HISTORY_GUTTER_W * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, HISTORY_GUTTER_W, height);

    const leftRect = left.getBoundingClientRect();
    const rightRect = right.getBoundingClientRect();
    const leftEls = leftRowElsRef.current;
    const rightEls = rightRowElsRef.current;

    const rangeY = (
      paneRect: DOMRect,
      els: HTMLElement[],
      startIdx: number,
      endIdx: number
    ) => {
      if (els.length === 0) return { top: 0, bottom: 0 };
      if (endIdx <= startIdx) {
        if (startIdx < els.length) {
          const y = els[startIdx].getBoundingClientRect().top - paneRect.top;
          return { top: y, bottom: y };
        }
        const y = els[els.length - 1].getBoundingClientRect().bottom - paneRect.top;
        return { top: y, bottom: y };
      }
      const s = Math.max(0, Math.min(startIdx, els.length - 1));
      const e = Math.max(s, Math.min(endIdx - 1, els.length - 1));
      const top = els[s].getBoundingClientRect().top - paneRect.top;
      const bottom = els[e].getBoundingClientRect().bottom - paneRect.top;
      return { top, bottom };
    };

    const style = getComputedStyle(gutter);
    const activeOutline =
      style.getPropertyValue("--diff-active-outline").trim() || "#6fa8ff";
    const fillColors = {
      insert:
        style.getPropertyValue("--diff-insert-band").trim() ||
        "rgba(80, 120, 180, 0.34)",
      delete:
        style.getPropertyValue("--diff-delete-band").trim() ||
        "rgba(80, 120, 180, 0.34)",
      modify:
        style.getPropertyValue("--diff-modify-band").trim() ||
        "rgba(80, 120, 180, 0.34)",
    };
    const strokeColors = {
      insert: style.getPropertyValue("--diff-insert-border").trim() || "#4e88cc",
      delete: style.getPropertyValue("--diff-delete-border").trim() || "#4e88cc",
      modify: style.getPropertyValue("--diff-modify-border").trim() || "#4e88cc",
    };
    const cx = HISTORY_GUTTER_W * 0.5;
    const margin = 80;
    const drawn: Array<{
      id: number;
      lTop: number;
      lBot: number;
      rTop: number;
      rBot: number;
    }> = [];

    for (const h of model.hunks) {
      const l = rangeY(leftRect, leftEls, h.leftRowStart, h.leftRowEnd);
      const r = rangeY(rightRect, rightEls, h.rightRowStart, h.rightRowEnd);
      if (
        Math.max(l.bottom, r.bottom) < -margin ||
        Math.min(l.top, r.top) > height + margin
      ) {
        continue;
      }

      drawn.push({ id: h.id, lTop: l.top, lBot: l.bottom, rTop: r.top, rBot: r.bottom });

      const isActive = h.id === activeHunkIdx && model.hunks.length > 1;
      const fillColor = fillColors[h.kind];
      const strokeColor = isActive ? activeOutline : strokeColors[h.kind];

      const lBotDraw = Math.max(l.bottom, l.top + 1.5);
      const rBotDraw = Math.max(r.bottom, r.top + 1.5);

      ctx.beginPath();
      ctx.moveTo(0, l.top);
      ctx.bezierCurveTo(cx, l.top, cx, r.top, HISTORY_GUTTER_W, r.top);
      ctx.lineTo(HISTORY_GUTTER_W, rBotDraw);
      ctx.bezierCurveTo(cx, rBotDraw, cx, lBotDraw, 0, lBotDraw);
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, l.top);
      ctx.bezierCurveTo(cx, l.top, cx, r.top, HISTORY_GUTTER_W, r.top);
      ctx.moveTo(0, lBotDraw);
      ctx.bezierCurveTo(cx, lBotDraw, cx, rBotDraw, HISTORY_GUTTER_W, rBotDraw);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isActive ? 1.6 : 1;
      ctx.stroke();
    }

    ribbonGeomsRef.current = drawn;
  }, [model.hunks, activeHunkIdx]);

  const scheduleDraw = useCallback(() => {
    cancelAnimationFrame(drawRafRef.current);
    drawRafRef.current = requestAnimationFrame(() => drawRibbons());
  }, [drawRibbons]);

  // Cache row DOM elements whenever the rendered diff model changes so 60fps scroll
  // avoids repeated querySelectorAll scans (especially noticeable in Windows WebView2)
  useEffect(() => {
    const left = leftBodyRef.current;
    const right = rightBodyRef.current;
    leftRowElsRef.current = left
      ? Array.from(left.querySelectorAll<HTMLElement>(".history-sbs-row-item"))
      : [];
    rightRowElsRef.current = right
      ? Array.from(right.querySelectorAll<HTMLElement>(".history-sbs-row-item"))
      : [];
  }, [model]);

  useEffect(() => {
    scheduleDraw();
    return () => cancelAnimationFrame(drawRafRef.current);
  }, [model, activeHunkIdx, scheduleDraw]);

  // Redraw ribbons on resize, theme toggle, or font change
  useEffect(() => {
    const el = gutterBodyRef.current;
    const ro =
      el && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => scheduleDraw())
        : null;
    if (ro && el) ro.observe(el);

    const mo = new MutationObserver(() => scheduleDraw());
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    window.addEventListener("nice-diff:font-changed", scheduleDraw);
    return () => {
      ro?.disconnect();
      mo.disconnect();
      window.removeEventListener("nice-diff:font-changed", scheduleDraw);
    };
  }, [scheduleDraw]);

  const handlePaneScroll = useCallback(
    (source: "left" | "right") => {
      scheduleDraw();
      const src = source === "left" ? leftBodyRef.current : rightBodyRef.current;
      const dst = source === "left" ? rightBodyRef.current : leftBodyRef.current;
      if (!src || !dst) return;

      const now = performance.now();
      const guard = programmaticRef.current[source];
      if (now < guard.until) {
        const sameTop = guard.top < 0 || Math.abs(src.scrollTop - guard.top) <= 2;
        const sameLeft =
          guard.left < 0 || Math.abs(src.scrollLeft - guard.left) <= 2;
        if (sameTop && sameLeft) {
          return;
        }
      }

      const dstKey = source === "left" ? "right" : "left";
      const srcEls =
        source === "left" ? leftRowElsRef.current : rightRowElsRef.current;
      const dstEls =
        source === "left" ? rightRowElsRef.current : leftRowElsRef.current;

      // Anchor-mapped vertical scroll sync (smooth even when left/right hunk lengths differ!)
      let nextTop = src.scrollTop;
      if (srcEls.length > 0 && dstEls.length > 0 && model.anchors.length > 0) {
        const srcRect = src.getBoundingClientRect();
        const centerClientY = srcRect.top + src.clientHeight * 0.4;
        // Binary search row containing centerClientY
        let lo = 0;
        let hi = srcEls.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (srcEls[mid].getBoundingClientRect().bottom < centerClientY) {
            lo = mid + 1;
          } else {
            hi = mid;
          }
        }
        const rRect = srcEls[lo].getBoundingClientRect();
        const frac =
          rRect.height > 0
            ? Math.max(0, Math.min(1, (centerClientY - rRect.top) / rRect.height))
            : 0;
        const mappedDstRow = mapAnchorRow(lo + frac, model.anchors, source);
        const dstIdx = Math.max(
          0,
          Math.min(dstEls.length - 1, Math.floor(mappedDstRow))
        );
        const dstFrac = mappedDstRow - Math.floor(mappedDstRow);
        const dstRect = dst.getBoundingClientRect();
        const dstElRect = dstEls[dstIdx].getBoundingClientRect();
        const dstRowTop = dstElRect.top - dstRect.top + dst.scrollTop;
        const desired = dstRowTop + dstFrac * dstElRect.height - dst.clientHeight * 0.4;
        const maxDstTop = Math.max(0, dst.scrollHeight - dst.clientHeight);
        nextTop = Math.max(0, Math.min(maxDstTop, desired));
      } else {
        const maxDstTop = Math.max(0, dst.scrollHeight - dst.clientHeight);
        nextTop = Math.min(src.scrollTop, maxDstTop);
      }

      const maxDstLeft = Math.max(0, dst.scrollWidth - dst.clientWidth);
      const nextLeft = Math.min(src.scrollLeft, maxDstLeft);

      const needTop = Math.abs(dst.scrollTop - nextTop) > 1;
      const needLeft = Math.abs(dst.scrollLeft - nextLeft) > 0.5;
      if (!needTop && !needLeft) return;

      programmaticRef.current[dstKey] = {
        top: needTop ? nextTop : dst.scrollTop,
        left: needLeft ? nextLeft : dst.scrollLeft,
        until: now + 180,
      };
      if (needTop) dst.scrollTop = nextTop;
      if (needLeft) dst.scrollLeft = nextLeft;
      scheduleDraw();
    },
    [model.anchors, scheduleDraw]
  );

  // Scroll both panes smoothly to the target hunk
  useEffect(() => {
    if (!scrollToHunk) return;
    const frame = requestAnimationFrame(() => {
      const left = leftBodyRef.current;
      const right = rightBodyRef.current;
      if (!left || !right) return;
      const hunk = model.hunks[scrollToHunk.hunkIdx];
      const leftEls = leftRowElsRef.current;
      const rightEls = rightRowElsRef.current;

      const computeTargetTop = (
        pane: HTMLDivElement,
        els: HTMLElement[],
        rowIdx: number
      ) => {
        if (!hunk || els.length === 0) return 0;
        const clamped = Math.max(0, Math.min(rowIdx, els.length - 1));
        const paneRect = pane.getBoundingClientRect();
        const elRect = els[clamped].getBoundingClientRect();
        const rowTop = elRect.top - paneRect.top + pane.scrollTop;
        if (rowTop < Math.floor(pane.clientHeight * 0.45)) return 0;
        return Math.max(0, rowTop - Math.floor(pane.clientHeight * 0.25));
      };

      const lTarget = hunk ? computeTargetTop(left, leftEls, hunk.leftRowStart) : 0;
      const rTarget = hunk ? computeTargetTop(right, rightEls, hunk.rightRowStart) : 0;

      const until = performance.now() + 200;
      programmaticRef.current.left = { top: lTarget, left: 0, until };
      programmaticRef.current.right = { top: rTarget, left: 0, until };
      left.scrollTop = lTarget;
      right.scrollTop = rTarget;
      left.scrollLeft = 0;
      right.scrollLeft = 0;
      scheduleDraw();
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToHunk, model.hunks, scheduleDraw]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectHunk) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / HISTORY_GUTTER_W));
    const ease = t * t * (3 - 2 * t);
    for (const g of ribbonGeomsRef.current) {
      const topAtX = g.lTop + (g.rTop - g.lTop) * ease;
      const botAtX = g.lBot + (g.rBot - g.lBot) * ease;
      if (y >= Math.min(topAtX, botAtX) - 4 && y <= Math.max(topAtX, botAtX) + 4) {
        onSelectHunk(g.id);
        return;
      }
    }
  };

  const renderPaneItems = (items: PaneLineItem[]) =>
    items.map((item, i) =>
      item.isFold ? (
        <button
          key={item.foldKey ?? i}
          type="button"
          className="history-sbs-row-item history-sbs-fold-row"
          onClick={() => item.foldKey && onExpandFold?.(item.foldKey)}
        >
          ⋯ {item.hiddenCount} unchanged lines (click to expand) ⋯
        </button>
      ) : (
        <div
          key={i}
          className={`history-sbs-row-item history-sbs-line ${item.kind}${
            item.anchorLineTop ? ` anchor-top-${item.anchorLineTop}` : ""
          }${
            item.anchorLineBottom ? ` anchor-bottom-${item.anchorLineBottom}` : ""
          }`}
        >
          <span className="history-sbs-ln">{item.lineNum ?? ""}</span>
          <span className="history-sbs-code">
            {renderInlineHighlightedLine(item.text, item.spans)}
          </span>
        </div>
      )
    );

  return (
    <div className="history-sbs-split">
      {/* Left Pane */}
      <div className="history-sbs-pane left">
        <div className="history-sbs-pane-header" title={leftHeader}>
          {leftHeader}
        </div>
        <div
          ref={leftBodyRef}
          className="history-sbs-pane-body"
          onScroll={() => handlePaneScroll("left")}
        >
          <div className="history-sbs-lines">{renderPaneItems(model.leftItems)}</div>
        </div>
      </div>

      {/* Center Retina Bezier Ribbon Connector Gutter */}
      <div className="history-sbs-gutter">
        <div className="history-sbs-gutter-header" />
        <div ref={gutterBodyRef} className="history-sbs-gutter-body">
          <canvas
            ref={canvasRef}
            className="connector-svg"
            style={{
              width: HISTORY_GUTTER_W,
              height: "100%",
              pointerEvents: "auto",
              cursor: onSelectHunk ? "pointer" : "default",
            }}
            onClick={handleCanvasClick}
          />
        </div>
      </div>

      {/* Right Pane */}
      <div className="history-sbs-pane right">
        <div className="history-sbs-pane-header" title={rightHeader}>
          {rightHeader}
        </div>
        <div
          ref={rightBodyRef}
          className="history-sbs-pane-body"
          onScroll={() => handlePaneScroll("right")}
        >
          <div className="history-sbs-lines">{renderPaneItems(model.rightItems)}</div>
        </div>
      </div>
    </div>
  );
}

function UnifiedPatchView({ rawPatch }: { rawPatch: string }) {
  return (
    <div className="history-unified-scroll">
      <div className="history-unified-code">
        {rawPatch.split("\n").map((line, i) => {
          let cls = "equal";
          if (line.startsWith("@@")) cls = "hunk-meta";
          else if (
            line.startsWith("diff ") ||
            line.startsWith("index ") ||
            line.startsWith("---") ||
            line.startsWith("+++")
          ) {
            cls = "file-meta";
          } else if (line.startsWith("+")) cls = "insert";
          else if (line.startsWith("-")) cls = "delete";
          return (
            <div key={i} className={`history-patch-line ${cls}`}>
              {line || " "}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function splitFilePath(fullPath: string): { name: string; dir: string } {
  const idx = fullPath.lastIndexOf("/");
  if (idx < 0) return { name: fullPath, dir: "" };
  return {
    name: fullPath.slice(idx + 1),
    dir: fullPath.slice(0, idx),
  };
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
    case "C":
      return "renamed";
    default:
      return "modified";
  }
}

interface UnifiedHistoryEntry extends SelectionHistoryEntry {
  fileStatus?: string;
  pathAtCommit?: string;
  oldPath?: string | null;
}

interface UnifiedHistoryState {
  repoRoot: string;
  relPath: string | null;
  gitRef: string;
  entries: UnifiedHistoryEntry[];
  hasMore: boolean;
  lineMappingNote: string | null;
}

export function SelectionHistoryModal({
  request,
  embedded = false,
  onQueryModeChange,
  onCompareCommitWithCurrent,
  onClose,
}: SelectionHistoryModalProps) {
  const defaultSnippet = useMemo(
    () =>
      request.initialSearchQuery?.trim() ||
      extractBestSearchSnippet(request.selectedText),
    [request.initialSearchQuery, request.selectedText]
  );

  const [queryMode, setQueryMode] = useState<"lines" | "file" | "search">(
    request.initialQueryMode ??
      (request.initialSearchQuery ? "search" : "lines")
  );
  const [searchDraft, setSearchDraft] = useState(defaultSnippet);
  const [committedQuery, setCommittedQuery] = useState(defaultSnippet);
  const [searchScope, setSearchScope] = useState<"file" | "repo">("file");

  const [limit, setLimit] = useState(request.limit ?? 30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UnifiedHistoryState | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [scopeMode, setScopeMode] = useState<"selection" | "commit">(
    request.initialScopeMode ?? "selection"
  );

  // Keep embedded mode in sync when parent workspace switches tabs, file, ref, or selection
  useEffect(() => {
    if (!embedded) return;
    if (request.initialQueryMode) {
      setQueryMode(request.initialQueryMode);
      setSelectedIdx(0);
    }
  }, [embedded, request.initialQueryMode, request.filePath, request.gitRef, request.startLine, request.endLine]);

  useEffect(() => {
    if (!embedded) return;
    if (request.initialScopeMode) {
      setScopeMode(request.initialScopeMode);
    }
  }, [embedded, request.initialScopeMode]);

  useEffect(() => {
    if (!embedded) return;
    const nextQ = (request.initialSearchQuery ?? defaultSnippet).trim();
    if (nextQ) {
      setSearchDraft(nextQ);
      setCommittedQuery(nextQ);
    }
  }, [embedded, request.initialSearchQuery, defaultSnippet]);
  const [diffMode, setDiffMode] = useState<"side-by-side" | "unified">("side-by-side");
  const [commitDiff, setCommitDiff] = useState<DiffResult | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  // Persisted draggable split proportions (Commit Table height ratio & Full Commit files width)
  const initialLayout = useRef(loadHistoryLayoutPrefs()).current;
  const [listRatio, setListRatio] = useState<number>(initialLayout.listRatio);
  const [filesWidth, setFilesWidth] = useState<number>(initialLayout.filesWidth);
  const [draggingAxis, setDraggingAxis] = useState<"h" | "v" | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const fullCommitSplitRef = useRef<HTMLDivElement | null>(null);
  const layoutRef = useRef({ listRatio, filesWidth });
  layoutRef.current = { listRatio, filesWidth };

  const startVerticalResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    setDraggingAxis("h");
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "row-resize";

    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const nextRatio = clampHistoryListRatio(
        (ev.clientY - rect.top) / rect.height
      );
      layoutRef.current.listRatio = nextRatio;
      setListRatio(nextRatio);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      setDraggingAxis(null);
      saveHistoryLayoutPrefs(layoutRef.current);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  const resetListRatio = useCallback(() => {
    const next = DEFAULT_HISTORY_LAYOUT.listRatio;
    layoutRef.current.listRatio = next;
    setListRatio(next);
    saveHistoryLayoutPrefs(layoutRef.current);
  }, []);

  const startFilesResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const container = fullCommitSplitRef.current;
    if (!container) return;
    setDraggingAxis("v");
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      const nextWidth = clampHistoryFilesWidth(ev.clientX - rect.left);
      layoutRef.current.filesWidth = nextWidth;
      setFilesWidth(nextWidth);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      setDraggingAxis(null);
      saveHistoryLayoutPrefs(layoutRef.current);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  const resetFilesWidth = useCallback(() => {
    const next = DEFAULT_HISTORY_LAYOUT.filesWidth;
    layoutRef.current.filesWidth = next;
    setFilesWidth(next);
    saveHistoryLayoutPrefs(layoutRef.current);
  }, []);

  // Full Commit & File History diff state (cached atomically with DiffResult)
  const commitDetailsCacheRef = useRef<Map<string, CommitDetails>>(new Map());
  const fileDiffCacheRef = useRef<
    Map<string, { fileDiff: CommitFileDiff; diffResult: DiffResult | null }>
  >(new Map());

  const [commitDetails, setCommitDetails] = useState<CommitDetails | null>(null);
  const [commitDetailsLoading, setCommitDetailsLoading] = useState(false);
  const [commitDetailsError, setCommitDetailsError] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [activeFileDiff, setActiveFileDiff] = useState<CommitFileDiff | null>(null);
  const [activeFileDiffResult, setActiveFileDiffResult] =
    useState<DiffResult | null>(null);
  const [fileDiffLoading, setFileDiffLoading] = useState(false);
  const [foldUnchanged, setFoldUnchanged] = useState(true);
  const [expandedFolds, setExpandedFolds] = useState<Set<string>>(() => new Set());
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);
  const [scrollTarget, setScrollTarget] = useState<{
    hunkIdx: number;
    seq: number;
  } | null>(null);
  const scrollSeqRef = useRef(0);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (queryMode === "lines") {
        const res = await getSelectionHistory({
          filePath: request.filePath,
          repoRoot: request.repoRoot,
          relPath: request.relPath,
          gitRef: request.gitRef,
          startLine: request.startLine,
          endLine: request.endLine,
          currentContent: request.currentContent,
          limit,
        });
        setResult({
          repoRoot: res.repoRoot,
          relPath: res.relPath,
          gitRef: res.gitRef,
          entries: res.entries,
          hasMore: res.hasMore,
          lineMappingNote: res.lineMappingNote,
        });
        setSelectedIdx((prev) =>
          res.entries.length === 0 ? 0 : Math.min(prev, res.entries.length - 1)
        );
      } else if (queryMode === "file") {
        const res = await getFileHistory({
          filePath: request.filePath,
          repoRoot: request.repoRoot,
          relPath: request.relPath,
          gitRef: request.gitRef,
          limit,
        });
        setResult({
          repoRoot: res.repoRoot,
          relPath: res.relPath,
          gitRef: res.gitRef,
          entries: res.entries.map((e) => ({
            hash: e.hash,
            shortHash: e.shortHash,
            author: e.author,
            dateIso: e.dateIso,
            relativeDate: e.relativeDate,
            subject: e.subject,
            body: e.body,
            oldSnippet: "",
            newSnippet: "",
            rawPatch: "",
            fileStatus: e.status,
            pathAtCommit: e.pathAtCommit,
            oldPath: e.oldPath,
          })),
          hasMore: res.hasMore,
          lineMappingNote: null,
        });
        setSelectedIdx((prev) =>
          res.entries.length === 0 ? 0 : Math.min(prev, res.entries.length - 1)
        );
      } else {
        const q = committedQuery.trim();
        if (!q) {
          setResult(null);
          setError(null);
          setLoading(false);
          return;
        }
        const res = await searchCodeHistory({
          filePath: request.filePath,
          repoRoot: request.repoRoot,
          relPath: request.relPath,
          gitRef: request.gitRef,
          query: q,
          scope: searchScope,
          limit,
        });
        setResult({
          repoRoot: res.repoRoot,
          relPath: res.relPath,
          gitRef: res.gitRef,
          entries: res.entries,
          hasMore: res.hasMore,
          lineMappingNote: null,
        });
        setSelectedIdx((prev) =>
          res.entries.length === 0 ? 0 : Math.min(prev, res.entries.length - 1)
        );
      }
    } catch (err) {
      setError(String(err));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [
    queryMode,
    committedQuery,
    searchScope,
    limit,
    request.filePath,
    request.repoRoot,
    request.relPath,
    request.gitRef,
    request.startLine,
    request.endLine,
    request.currentContent,
  ]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const activeEntry: UnifiedHistoryEntry | null =
    result && result.entries.length > 0
      ? (result.entries[selectedIdx] ?? result.entries[0])
      : null;

  const repoRoot = result?.repoRoot ?? request.repoRoot ?? null;
  const resolvedRelPath = result?.relPath ?? request.relPath ?? null;

  // Compute live char-level diff for selection/search snippet
  useEffect(() => {
    if (!activeEntry || scopeMode !== "selection" || queryMode === "file") {
      return;
    }
    let cancelled = false;
    computeDiff(activeEntry.oldSnippet, activeEntry.newSnippet, {
      ignorePolicy: "none",
      highlightPolicy: "chars",
      algorithm: "myers",
    })
      .then((res) => {
        if (!cancelled) setCommitDiff(res);
      })
      .catch(() => {
        if (!cancelled) setCommitDiff(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeEntry, scopeMode]);

  // Load full commit details when switching to Full Commit mode or changing commit
  useEffect(() => {
    if (scopeMode !== "commit" || !activeEntry || !repoRoot) {
      return;
    }
    let cancelled = false;
    const hash = activeEntry.hash;
    const cached = commitDetailsCacheRef.current.get(hash);

    const applyDetails = (details: CommitDetails) => {
      setCommitDetails(details);
      setCommitDetailsError(null);
      const match =
        (resolvedRelPath && details.files.find((f) => f.path === resolvedRelPath)) ||
        details.files[0] ||
        null;
      setSelectedFilePath(match ? match.path : null);
    };

    if (cached) {
      applyDetails(cached);
      setCommitDetailsLoading(false);
      return;
    }

    setCommitDetailsLoading(true);
    setCommitDetailsError(null);
    getCommitDetails(repoRoot, hash)
      .then((details) => {
        if (cancelled) return;
        commitDetailsCacheRef.current.set(hash, details);
        applyDetails(details);
      })
      .catch((err) => {
        if (!cancelled) {
          setCommitDetails(null);
          setCommitDetailsError(String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setCommitDetailsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [scopeMode, activeEntry, repoRoot, resolvedRelPath]);

  const selectedCommitFile: CommitFileChange | null = useMemo(() => {
    if (!commitDetails || !selectedFilePath) return null;
    return commitDetails.files.find((f) => f.path === selectedFilePath) ?? null;
  }, [commitDetails, selectedFilePath]);

  const targetFullDiffFile = useMemo(() => {
    if (scopeMode === "commit") {
      return selectedCommitFile
        ? {
            path: selectedCommitFile.path,
            oldPath: selectedCommitFile.oldPath,
            status: selectedCommitFile.status,
          }
        : null;
    }
    if (queryMode === "file" && activeEntry) {
      const p = activeEntry.pathAtCommit ?? resolvedRelPath;
      if (!p) return null;
      return {
        path: p,
        oldPath: activeEntry.oldPath ?? null,
        status: activeEntry.fileStatus ?? "M",
      };
    }
    return null;
  }, [scopeMode, selectedCommitFile, queryMode, activeEntry, resolvedRelPath]);

  // Load full file diff when in Full Commit mode OR Whole-File History mode
  useEffect(() => {
    if (!activeEntry || !repoRoot || !targetFullDiffFile) {
      setActiveFileDiff(null);
      setActiveFileDiffResult(null);
      return;
    }
    let cancelled = false;
    const cacheKey = `${activeEntry.hash}:${targetFullDiffFile.path}`;
    setExpandedFolds(new Set());

    const cached = fileDiffCacheRef.current.get(cacheKey);
    if (cached) {
      setActiveFileDiff(cached.fileDiff);
      setActiveFileDiffResult(cached.diffResult);
      setFileDiffLoading(false);
      return;
    }

    setFileDiffLoading(true);
    getCommitFileDiff(
      repoRoot,
      activeEntry.hash,
      targetFullDiffFile.path,
      targetFullDiffFile.oldPath,
      targetFullDiffFile.status
    )
      .then(async (fileDiff) => {
        if (cancelled) return;
        let diffRes: DiffResult | null = null;
        if (!fileDiff.isBinary) {
          diffRes = await computeDiff(fileDiff.oldContent, fileDiff.newContent, {
            ignorePolicy: "none",
            highlightPolicy: "chars",
            algorithm: "myers",
          });
        }
        if (cancelled) return;
        fileDiffCacheRef.current.set(cacheKey, { fileDiff, diffResult: diffRes });
        setActiveFileDiff(fileDiff);
        setActiveFileDiffResult(diffRes);
      })
      .catch(() => {
        if (!cancelled) {
          setActiveFileDiff(null);
          setActiveFileDiffResult(null);
        }
      })
      .finally(() => {
        if (!cancelled) setFileDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeEntry, repoRoot, targetFullDiffFile]);

  // Keyboard navigation: Esc closes modal (non-embedded), Up/Down selects commit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (e.key === "Escape" && !embedded && onClose) {
        e.preventDefault();
        onClose();
      } else if (!inInput && e.key === "ArrowDown" && result && result.entries.length > 0) {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(result.entries.length - 1, i + 1));
      } else if (!inInput && e.key === "ArrowUp" && result && result.entries.length > 0) {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [embedded, onClose, result]);

  const selectionSideModel = useMemo<CompactSideModel>(() => {
    if (!activeEntry || !commitDiff) return EMPTY_COMPACT_MODEL;
    const { leftStart, rightStart } = parsePatchStartLines(activeEntry.rawPatch);
    return buildCompactSideModel(
      activeEntry.oldSnippet,
      activeEntry.newSnippet,
      commitDiff,
      leftStart,
      rightStart,
      false
    );
  }, [activeEntry, commitDiff]);

  const fullFileSideModel = useMemo<CompactSideModel>(() => {
    if (!activeFileDiff || !activeFileDiffResult || activeFileDiff.isBinary) {
      return EMPTY_COMPACT_MODEL;
    }
    return buildCompactSideModel(
      activeFileDiff.oldContent,
      activeFileDiff.newContent,
      activeFileDiffResult,
      1,
      1,
      foldUnchanged,
      expandedFolds,
      3
    );
  }, [activeFileDiff, activeFileDiffResult, foldUnchanged, expandedFolds]);

  const handleExpandFold = useCallback((foldKey: string) => {
    setExpandedFolds((prev) => {
      const next = new Set(prev);
      next.add(foldKey);
      return next;
    });
  }, []);

  // Auto-jump to the first changed hunk AFTER loading finishes and rows are ready
  useEffect(() => {
    if (fileDiffLoading) return;
    if (scopeMode !== "commit" && queryMode !== "file") return;
    setActiveHunkIdx(0);
    scrollSeqRef.current += 1;
    setScrollTarget({ hunkIdx: 0, seq: scrollSeqRef.current });
  }, [
    fileDiffLoading,
    scopeMode,
    queryMode,
    activeEntry?.hash,
    activeFileDiff?.path,
    fullFileSideModel.hunks.length,
  ]);

  const selectCommitHunk = useCallback((idx: number) => {
    setActiveHunkIdx(idx);
    scrollSeqRef.current += 1;
    setScrollTarget({ hunkIdx: idx, seq: scrollSeqRef.current });
  }, []);

  const jumpCommitHunk = useCallback(
    (delta: number) => {
      const count = fullFileSideModel.hunks.length;
      if (count === 0) return;
      const nextIdx = (activeHunkIdx + delta + count) % count;
      selectCommitHunk(nextIdx);
    },
    [activeHunkIdx, fullFileSideModel.hunks.length, selectCommitHunk]
  );

  const lineLabel =
    request.startLine === request.endLine
      ? `L${request.startLine}`
      : `L${request.startLine}–L${request.endLine}`;

  const copyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1500);
    } catch {
      // ignore
    }
  };

  const switchToContentSearch = (prefill?: string) => {
    const q = (prefill ?? searchDraft ?? defaultSnippet).trim();
    setSearchDraft(q);
    setCommittedQuery(q);
    setLimit(30);
    setSelectedIdx(0);
    setQueryMode("search");
    onQueryModeChange?.("search");
  };

  const cachedFileCount = activeEntry
    ? commitDetailsCacheRef.current.get(activeEntry.hash)?.files.length
    : undefined;

  const modalContent = (
    <>
      {/* Header (only rendered in modal overlay; embedded workspace uses its own top toolbar) */}
      {!embedded && (
        <div className="history-modal-header">
          <div className="history-title-group">
            {queryMode === "lines" ? (
              <History size={16} color="var(--text-accent)" />
            ) : queryMode === "file" ? (
              <FileClock size={16} color="var(--text-accent)" />
            ) : (
              <SearchCode size={16} color="var(--text-accent)" />
            )}
            <h3>
              {queryMode === "lines"
                ? "History for Selection"
                : queryMode === "file"
                  ? "File History"
                  : "Code History Search"}
            </h3>
            <span className="history-meta-pill">
              {request.displayName}
              {queryMode === "lines" ? ` · ${lineLabel}` : ""}
            </span>
            {(request.branchLabel || result?.gitRef) && (
              <span className="branch-pill">
                <GitBranch size={10} />
                {request.branchLabel || result?.gitRef}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="segmented" role="group" aria-label="History query mode">
              <button
                type="button"
                className={queryMode === "file" ? "active" : ""}
                title="Show all commits that modified this file (git log --follow)"
                onClick={() => {
                  setLimit(50);
                  setSelectedIdx(0);
                  setQueryMode("file");
                  onQueryModeChange?.("file");
                }}
              >
                <FileClock size={12} />
                File History
              </button>
              <button
                type="button"
                className={queryMode === "lines" ? "active" : ""}
                title="Trace selected lines via git log -L (with auto line mapping)"
                onClick={() => {
                  setLimit(30);
                  setSelectedIdx(0);
                  setQueryMode("lines");
                  onQueryModeChange?.("lines");
                }}
              >
                <History size={12} />
                Selection (-L)
              </button>
              <button
                type="button"
                className={queryMode === "search" ? "active" : ""}
                title="Search commits adding, modifying, or deleting a code snippet via git log -S"
                onClick={() => switchToContentSearch()}
              >
                <SearchCode size={12} />
                Code Search (-S)
              </button>
            </div>

            {onClose && (
              <button
                type="button"
                className="tb-btn icon-only"
                title="Close (Esc)"
                onClick={onClose}
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      )}

        {/* Auto Line-Mapping Banner (when working-tree lines were shifted vs Git ref) */}
        {queryMode === "lines" && result?.lineMappingNote && (
          <div className="history-info-banner">
            <Info size={13} />
            <span>{result.lineMappingNote}</span>
          </div>
        )}

        {/* Code Content Search Bar (-S Pickaxe) */}
        {queryMode === "search" && (
          <form
            className="history-search-bar"
            onSubmit={(e) => {
              e.preventDefault();
              setLimit(30);
              setSelectedIdx(0);
              setCommittedQuery(searchDraft.trim());
            }}
          >
            <Search size={14} className="history-search-icon" />
            <input
              type="text"
              className="history-search-input"
              placeholder="Enter code snippet, symbol, or string to trace via git log -S..."
              value={searchDraft}
              autoFocus
              onChange={(e) => setSearchDraft(e.target.value)}
            />
            <div className="segmented">
              <button
                type="button"
                className={searchScope === "file" ? "active" : ""}
                onClick={() => {
                  setLimit(30);
                  setSearchScope("file");
                }}
              >
                This File
              </button>
              <button
                type="button"
                className={searchScope === "repo" ? "active" : ""}
                onClick={() => {
                  setLimit(30);
                  setSearchScope("repo");
                }}
              >
                Whole Repo
              </button>
            </div>
            <button
              type="submit"
              className="primary-btn history-search-submit"
              disabled={!searchDraft.trim() || loading}
            >
              Search
            </button>
          </form>
        )}

        {/* Body */}
        {loading && !result ? (
          <div className="history-empty-state">
            <Loader2 size={20} className="spin" />
            <span>
              {queryMode === "lines"
                ? `Loading Git history for ${lineLabel}...`
                : queryMode === "file"
                  ? `Loading full file history for ${request.displayName}...`
                  : `Searching Git history for "${committedQuery}"...`}
            </span>
          </div>
        ) : error ? (
          <div className="history-empty-state">
            <p className="history-error-msg">{error}</p>
            {queryMode === "lines" && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => switchToContentSearch(defaultSnippet)}
              >
                <SearchCode size={14} />
                Search by Code Content (git log -S)
              </button>
            )}
          </div>
        ) : queryMode === "search" && !committedQuery.trim() ? (
          <div className="history-empty-state">
            <span>
              Type a code snippet or identifier above and press Enter to find every
              commit that introduced, changed, or deleted it.
            </span>
          </div>
        ) : !result || result.entries.length === 0 ? (
          <div className="history-empty-state">
            <span>
              {queryMode === "lines"
                ? `No commits found for ${lineLabel}.`
                : queryMode === "file"
                  ? `No Git commits found for ${request.displayName}.`
                  : `No commits matched "${committedQuery}" in ${
                      searchScope === "file" ? "this file" : "this repository"
                    }.`}
            </span>
            {queryMode === "lines" ? (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => switchToContentSearch(defaultSnippet)}
              >
                <SearchCode size={14} />
                Try Code Content Search (-S)
              </button>
            ) : (
              searchScope === "file" && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setSearchScope("repo")}
                >
                  Search Across Whole Repository
                </button>
              )
            )}
          </div>
        ) : (
          <div ref={splitContainerRef} className="history-split">
            {/* Top: Commit Table */}
            <div
              className="history-list-pane"
              style={{ height: `${Math.round(listRatio * 1000) / 10}%` }}
            >
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Commit Message</th>
                    <th style={{ width: 150 }}>Author</th>
                    <th style={{ width: 140 }}>Date</th>
                    <th style={{ width: 88 }}>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {result.entries.map((entry, idx) => (
                    <tr
                      key={entry.hash}
                      className={idx === selectedIdx ? "selected" : ""}
                      onClick={() => setSelectedIdx(idx)}
                      onDoubleClick={() => {
                        setSelectedIdx(idx);
                        setScopeMode("commit");
                      }}
                      title="Click to inspect · Double-click to view full commit"
                    >
                      <td className="history-subject-cell" title={entry.subject}>
                        {entry.fileStatus ? (
                          <span
                            className={`history-status-badge ${statusBadgeClass(
                              entry.fileStatus
                            )}`}
                          >
                            {entry.fileStatus}
                          </span>
                        ) : (
                          <GitCommitHorizontal
                            size={13}
                            style={{ flexShrink: 0, opacity: 0.65 }}
                          />
                        )}
                        <span>{entry.subject}</span>
                      </td>
                      <td className="history-muted-cell">{entry.author}</td>
                      <td
                        className="history-muted-cell"
                        title={entry.relativeDate}
                      >
                        {entry.dateIso}
                      </td>
                      <td className="history-hash-cell">{entry.shortHash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {result.hasMore && (
                <div className="history-load-more">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={loading}
                    onClick={() => setLimit((n) => n + 30)}
                  >
                    {loading ? "Loading..." : "Load More Commits"}
                  </button>
                </div>
              )}
            </div>

            {/* Draggable Horizontal Splitter */}
            {activeEntry && (
              <div
                className={`history-resizer-h${draggingAxis === "h" ? " dragging" : ""}`}
                role="separator"
                aria-orientation="horizontal"
                title="Drag to resize commit list & diff pane · Double-click to reset"
                onMouseDown={startVerticalResize}
                onDoubleClick={resetListRatio}
              />
            )}

            {/* Bottom: Commit Details + Selection / Full Commit Diff Viewer */}
            {activeEntry && (
              <div className="history-diff-pane">
                <div className="history-commit-bar">
                  <div className="history-commit-summary">
                    <strong>{activeEntry.subject}</strong>
                    <span className="history-commit-sub">
                      {activeEntry.author}
                      {scopeMode === "commit" && commitDetails?.authorEmail
                        ? ` <${commitDetails.authorEmail}>`
                        : ""}{" "}
                      · {activeEntry.dateIso} ({activeEntry.relativeDate})
                    </span>
                  </div>

                  <div className="history-commit-controls">
                    <button
                      type="button"
                      className="mini-btn"
                      title={`Copy full hash: ${activeEntry.hash}`}
                      onClick={() => void copyHash(activeEntry.hash)}
                    >
                      {copiedHash ? <Check size={12} /> : <Copy size={12} />}
                      {copiedHash ? "Copied" : activeEntry.shortHash}
                    </button>

                    {onCompareCommitWithCurrent && repoRoot && resolvedRelPath && (
                      <button
                        type="button"
                        className="mini-btn"
                        title={`Open 2-Way Diff: ${activeEntry.shortHash} vs Current File`}
                        onClick={() => {
                          onCompareCommitWithCurrent({
                            repoRoot,
                            commitHash: activeEntry.hash,
                            shortHash: activeEntry.shortHash,
                            relPath:
                              scopeMode === "commit" && selectedCommitFile
                                ? selectedCommitFile.path
                                : resolvedRelPath,
                          });
                        }}
                      >
                        <GitCompareArrows size={12} />
                        Compare w/ Current
                      </button>
                    )}

                    {/* Selection vs Full Commit switcher */}
                    <div className="segmented">
                      <button
                        type="button"
                        className={scopeMode === "selection" ? "active" : ""}
                        title="Show changes matching this selection/file/query"
                        onClick={() => setScopeMode("selection")}
                      >
                        <FileCode2 size={12} />
                        {queryMode === "lines"
                          ? "Selection"
                          : queryMode === "file"
                            ? "File Diff"
                            : "Match"}
                      </button>
                      <button
                        type="button"
                        className={scopeMode === "commit" ? "active" : ""}
                        title="Inspect all changed files in this commit"
                        onClick={() => setScopeMode("commit")}
                      >
                        <Files size={12} />
                        Full Commit
                        {typeof cachedFileCount === "number"
                          ? ` (${cachedFileCount})`
                          : ""}
                      </button>
                    </div>

                    {/* Side-by-Side vs Unified switcher */}
                    <div className="segmented">
                      <button
                        type="button"
                        className={diffMode === "side-by-side" ? "active" : ""}
                        onClick={() => setDiffMode("side-by-side")}
                      >
                        <Columns2 size={12} />
                        Side-by-Side
                      </button>
                      <button
                        type="button"
                        className={diffMode === "unified" ? "active" : ""}
                        onClick={() => setDiffMode("unified")}
                      >
                        <Rows2 size={12} />
                        Unified
                      </button>
                    </div>
                  </div>
                </div>

                {activeEntry.body && (
                  <div className="history-commit-body">{activeEntry.body}</div>
                )}

                {scopeMode === "selection" ? (
                  queryMode === "file" ? (
                    <div className="history-commit-file-pane">
                      {targetFullDiffFile && (
                        <div className="history-file-toolbar">
                          <span
                            className="history-file-toolbar-path"
                            title={targetFullDiffFile.path}
                          >
                            {targetFullDiffFile.oldPath
                              ? `${targetFullDiffFile.oldPath} → ${targetFullDiffFile.path}`
                              : targetFullDiffFile.path}
                          </span>
                          {diffMode === "side-by-side" && (
                            <div className="history-hunk-nav">
                              <button
                                type="button"
                                className={`mini-btn${foldUnchanged ? " active" : ""}`}
                                title="Collapse unchanged context lines to focus on changed hunks"
                                onClick={() => setFoldUnchanged((v) => !v)}
                              >
                                <FoldVertical size={12} />
                                {foldUnchanged ? "Changes Only" : "Full File"}
                              </button>
                              {fullFileSideModel.hunks.length > 0 && (
                                <>
                                  <span className="history-hunk-counter">
                                    {Math.min(
                                      activeHunkIdx + 1,
                                      fullFileSideModel.hunks.length
                                    )}{" "}
                                    / {fullFileSideModel.hunks.length}
                                  </span>
                                  <button
                                    type="button"
                                    className="mini-btn icon-only"
                                    title="Previous Change"
                                    disabled={
                                      fullFileSideModel.hunks.length <= 1
                                    }
                                    onClick={() => jumpCommitHunk(-1)}
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className="mini-btn icon-only"
                                    title="Next Change"
                                    disabled={
                                      fullFileSideModel.hunks.length <= 1
                                    }
                                    onClick={() => jumpCommitHunk(1)}
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="history-diff-body">
                        {fileDiffLoading ? (
                          <div className="history-empty-state">
                            <Loader2 size={18} className="spin" />
                            <span>Loading file diff...</span>
                          </div>
                        ) : !activeFileDiff ? (
                          <div className="history-empty-state">
                            <span>Unable to load diff for this commit.</span>
                          </div>
                        ) : activeFileDiff.isBinary ? (
                          <div className="history-empty-state">
                            <span>{activeFileDiff.rawPatch}</span>
                          </div>
                        ) : diffMode === "side-by-side" ? (
                          <SyncedSideBySideView
                            leftHeader={
                              activeFileDiff.status === "A"
                                ? "Before Commit (New File)"
                                : `Before Commit (${activeEntry.shortHash}^)`
                            }
                            rightHeader={
                              activeFileDiff.status === "D"
                                ? `After Commit (Deleted in ${activeEntry.shortHash})`
                                : `After Commit (${activeEntry.shortHash})`
                            }
                            model={fullFileSideModel}
                            activeHunkIdx={activeHunkIdx}
                            scrollToHunk={scrollTarget}
                            onSelectHunk={selectCommitHunk}
                            onExpandFold={handleExpandFold}
                          />
                        ) : (
                          <UnifiedPatchView rawPatch={activeFileDiff.rawPatch} />
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="history-diff-body">
                      {diffMode === "side-by-side" ? (
                        <SyncedSideBySideView
                          leftHeader="Before Commit"
                          rightHeader={`After Commit (${activeEntry.shortHash})`}
                          model={selectionSideModel}
                        />
                      ) : (
                        <UnifiedPatchView rawPatch={activeEntry.rawPatch} />
                      )}
                    </div>
                  )
                ) : (
                  <div ref={fullCommitSplitRef} className="history-full-commit-split">
                    {/* Left: Affected Files List */}
                    <div
                      className="history-files-sidebar"
                      style={{ width: `${filesWidth}px` }}
                    >
                      <div className="history-files-header">
                        <span>
                          Changed Files
                          {commitDetails ? ` (${commitDetails.files.length})` : ""}
                        </span>
                      </div>
                      {commitDetailsLoading ? (
                        <div className="history-sidebar-empty">
                          <Loader2 size={15} className="spin" />
                          <span>Loading commit files...</span>
                        </div>
                      ) : commitDetailsError ? (
                        <div className="history-sidebar-empty">
                          <span className="history-error-msg">
                            {commitDetailsError}
                          </span>
                        </div>
                      ) : !commitDetails || commitDetails.files.length === 0 ? (
                        <div className="history-sidebar-empty">
                          <span>No file changes in this commit.</span>
                        </div>
                      ) : (
                        <div className="history-files-list">
                          {commitDetails.files.map((file) => {
                            const { name, dir } = splitFilePath(file.path);
                            const isSelected = file.path === selectedFilePath;
                            const isCurrent = file.path === resolvedRelPath;
                            return (
                              <button
                                key={file.path}
                                type="button"
                                className={`history-file-item ${
                                  isSelected ? "selected" : ""
                                }`}
                                title={
                                  file.oldPath
                                    ? `${file.oldPath} → ${file.path}`
                                    : file.path
                                }
                                onClick={() => setSelectedFilePath(file.path)}
                              >
                                <span
                                  className={`history-status-badge ${statusBadgeClass(
                                    file.status
                                  )}`}
                                >
                                  {file.status}
                                </span>
                                <span className="history-file-meta">
                                  <span className="history-file-name">
                                    {name}
                                    {isCurrent && (
                                      <span className="history-current-tag">
                                        current
                                      </span>
                                    )}
                                  </span>
                                  {dir && (
                                    <span className="history-file-dir">
                                      {dir}
                                    </span>
                                  )}
                                </span>
                                <span className="history-file-stats">
                                  {file.isBinary ? (
                                    <span className="stat-bin">BIN</span>
                                  ) : (
                                    <>
                                      {file.additions !== null &&
                                        file.additions > 0 && (
                                          <span className="stat-add">
                                            +{file.additions}
                                          </span>
                                        )}
                                      {file.deletions !== null &&
                                        file.deletions > 0 && (
                                          <span className="stat-del">
                                            -{file.deletions}
                                          </span>
                                        )}
                                    </>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Draggable Vertical Splitter for Changed Files sidebar */}
                    <div
                      className={`history-resizer-v${draggingAxis === "v" ? " dragging" : ""}`}
                      role="separator"
                      aria-orientation="vertical"
                      title="Drag to resize Changed Files sidebar · Double-click to reset"
                      onMouseDown={startFilesResize}
                      onDoubleClick={resetFilesWidth}
                    />

                    {/* Right: Selected File Full Diff */}
                    <div className="history-commit-file-pane">
                      {selectedCommitFile && (
                        <div className="history-file-toolbar">
                          <span
                            className="history-file-toolbar-path"
                            title={selectedCommitFile.path}
                          >
                            {selectedCommitFile.oldPath
                              ? `${selectedCommitFile.oldPath} → ${selectedCommitFile.path}`
                              : selectedCommitFile.path}
                          </span>
                          {diffMode === "side-by-side" && (
                            <div className="history-hunk-nav">
                              <button
                                type="button"
                                className={`mini-btn${foldUnchanged ? " active" : ""}`}
                                title="Collapse unchanged context lines to focus on changed hunks"
                                onClick={() => setFoldUnchanged((v) => !v)}
                              >
                                <FoldVertical size={12} />
                                {foldUnchanged ? "Changes Only" : "Full File"}
                              </button>
                              {fullFileSideModel.hunks.length > 0 && (
                                <>
                                  <span className="history-hunk-counter">
                                    {Math.min(
                                      activeHunkIdx + 1,
                                      fullFileSideModel.hunks.length
                                    )}{" "}
                                    / {fullFileSideModel.hunks.length}
                                  </span>
                                  <button
                                    type="button"
                                    className="mini-btn icon-only"
                                    title="Previous Change"
                                    disabled={
                                      fullFileSideModel.hunks.length <= 1
                                    }
                                    onClick={() => jumpCommitHunk(-1)}
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className="mini-btn icon-only"
                                    title="Next Change"
                                    disabled={
                                      fullFileSideModel.hunks.length <= 1
                                    }
                                    onClick={() => jumpCommitHunk(1)}
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="history-diff-body">
                        {fileDiffLoading ? (
                          <div className="history-empty-state">
                            <Loader2 size={18} className="spin" />
                            <span>Loading file diff...</span>
                          </div>
                        ) : !activeFileDiff ? (
                          <div className="history-empty-state">
                            <span>Select a file on the left to inspect its diff.</span>
                          </div>
                        ) : activeFileDiff.isBinary ? (
                          <div className="history-empty-state">
                            <span>{activeFileDiff.rawPatch}</span>
                          </div>
                        ) : diffMode === "side-by-side" ? (
                          <SyncedSideBySideView
                            leftHeader={
                              activeFileDiff.status === "A"
                                ? "Before Commit (New File)"
                                : `Before Commit (${activeEntry.shortHash}^)`
                            }
                            rightHeader={
                              activeFileDiff.status === "D"
                                ? `After Commit (Deleted in ${activeEntry.shortHash})`
                                : `After Commit (${activeEntry.shortHash})`
                            }
                            model={fullFileSideModel}
                            activeHunkIdx={activeHunkIdx}
                            scrollToHunk={scrollTarget}
                            onSelectHunk={selectCommitHunk}
                            onExpandFold={handleExpandFold}
                          />
                        ) : (
                          <UnifiedPatchView rawPatch={activeFileDiff.rawPatch} />
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
    </>
  );

  if (embedded) {
    return <div className="history-embedded-root">{modalContent}</div>;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`history-modal ${scopeMode === "commit" ? "full-commit" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        {modalContent}
      </div>
    </div>
  );
}
