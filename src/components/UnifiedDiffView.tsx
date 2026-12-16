import { useEffect, useMemo, useRef } from "react";
import type { DiffHunk, DiffResult, HighlightPolicy, InlineSpan } from "../types/diff";

export interface UnifiedDiffViewProps {
  leftContent: string;
  rightContent: string;
  diffResult: DiffResult;
  activeHunkId: number | null;
  highlightPolicy: HighlightPolicy;
  collapseUnchanged: boolean;
  expandedBlocks: Set<string>;
  onExpandBlock: (key: string) => void;
  onSelectHunk: (hunk: DiffHunk) => void;
}

type UnifiedEntry =
  | {
      type: "line";
      key: string;
      kind: "equal" | "delete" | "insert" | "modify-left" | "modify-right";
      leftNo: number | null;
      rightNo: number | null;
      text: string;
      spans?: InlineSpan[];
      hunk?: DiffHunk;
      isHunkStart?: boolean;
    }
  | {
      type: "fold";
      key: string;
      blockKey: string;
      count: number;
    };

function renderTextWithInlineSpans(
  text: string,
  spans: InlineSpan[] | undefined,
  highlightPolicy: HighlightPolicy
) {
  if (
    !spans ||
    spans.length === 0 ||
    (highlightPolicy !== "words" && highlightPolicy !== "chars")
  ) {
    return text || " ";
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    const from = Math.max(cursor, Math.min(s.fromCol, text.length));
    const to = Math.max(from, Math.min(s.toCol, text.length));
    if (from > cursor) {
      parts.push(text.slice(cursor, from));
    }
    if (to > from) {
      parts.push(
        <span key={i} className="diff-inline-modify">
          {text.slice(from, to)}
        </span>
      );
    }
    cursor = to;
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts.length > 0 ? parts : " ";
}

export function UnifiedDiffView({
  leftContent,
  rightContent,
  diffResult,
  activeHunkId,
  highlightPolicy,
  collapseUnchanged,
  expandedBlocks,
  onExpandBlock,
  onSelectHunk,
}: UnifiedDiffViewProps) {
  const hunkRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const rows = useMemo<UnifiedEntry[]>(() => {
    const leftLines = leftContent === "" ? [] : leftContent.split("\n");
    const rightLines = rightContent === "" ? [] : rightContent.split("\n");
    const entries: UnifiedEntry[] = [];

    const inlineLeftByLine = new Map<number, InlineSpan[]>();
    const inlineRightByLine = new Map<number, InlineSpan[]>();
    for (const h of diffResult.hunks) {
      for (const s of h.leftInline) {
        const list = inlineLeftByLine.get(s.line) ?? [];
        list.push(s);
        inlineLeftByLine.set(s.line, list);
      }
      for (const s of h.rightInline) {
        const list = inlineRightByLine.get(s.line) ?? [];
        list.push(s);
        inlineRightByLine.set(s.line, list);
      }
    }

    let lCur = 0;
    let rCur = 0;

    const pushEqualRange = (
      ls: number,
      le: number,
      rs: number,
      re: number,
      isFirst: boolean,
      isLast: boolean
    ) => {
      const len = Math.max(le - ls, re - rs);
      if (len <= 0) return;

      const blockKey = `${ls}-${le}-${rs}-${re}`;
      const context = 3;
      const shouldFold =
        collapseUnchanged &&
        diffResult.hunks.length > 0 &&
        !expandedBlocks.has(blockKey);

      const foldStartOffset = isFirst ? 0 : context;
      const foldEndOffset = isLast ? len : len - context;
      const hiddenCount = foldEndOffset - foldStartOffset;

      if (shouldFold && hiddenCount >= 6) {
        for (let k = 0; k < foldStartOffset; k++) {
          entries.push({
            type: "line",
            key: `eq-${ls + k}-${rs + k}`,
            kind: "equal",
            leftNo: ls + k + 1,
            rightNo: rs + k + 1,
            text: leftLines[ls + k] ?? rightLines[rs + k] ?? "",
          });
        }
        entries.push({
          type: "fold",
          key: `fold-${blockKey}`,
          blockKey,
          count: hiddenCount,
        });
        for (let k = foldEndOffset; k < len; k++) {
          entries.push({
            type: "line",
            key: `eq-${ls + k}-${rs + k}`,
            kind: "equal",
            leftNo: ls + k + 1,
            rightNo: rs + k + 1,
            text: leftLines[ls + k] ?? rightLines[rs + k] ?? "",
          });
        }
        return;
      }

      for (let k = 0; k < len; k++) {
        entries.push({
          type: "line",
          key: `eq-${ls + k}-${rs + k}`,
          kind: "equal",
          leftNo: ls + k < le ? ls + k + 1 : null,
          rightNo: rs + k < re ? rs + k + 1 : null,
          text:
            (ls + k < le ? leftLines[ls + k] : undefined) ??
            (rs + k < re ? rightLines[rs + k] : undefined) ??
            "",
        });
      }
    };

    for (let idx = 0; idx < diffResult.hunks.length; idx++) {
      const hunk = diffResult.hunks[idx];
      if (hunk.leftStart > lCur || hunk.rightStart > rCur) {
        pushEqualRange(
          lCur,
          hunk.leftStart,
          rCur,
          hunk.rightStart,
          idx === 0 && lCur === 0 && rCur === 0,
          false
        );
      }

      let markedStart = false;
      for (let l = hunk.leftStart; l < hunk.leftEnd; l++) {
        entries.push({
          type: "line",
          key: `h-${hunk.id}-l-${l}`,
          kind: hunk.kind === "modify" ? "modify-left" : "delete",
          leftNo: l + 1,
          rightNo: null,
          text: leftLines[l] ?? "",
          spans: inlineLeftByLine.get(l),
          hunk,
          isHunkStart: !markedStart,
        });
        markedStart = true;
      }
      for (let r = hunk.rightStart; r < hunk.rightEnd; r++) {
        entries.push({
          type: "line",
          key: `h-${hunk.id}-r-${r}`,
          kind: hunk.kind === "modify" ? "modify-right" : "insert",
          leftNo: null,
          rightNo: r + 1,
          text: rightLines[r] ?? "",
          spans: inlineRightByLine.get(r),
          hunk,
          isHunkStart: !markedStart,
        });
        markedStart = true;
      }

      lCur = hunk.leftEnd;
      rCur = hunk.rightEnd;
    }

    if (lCur < leftLines.length || rCur < rightLines.length) {
      pushEqualRange(
        lCur,
        leftLines.length,
        rCur,
        rightLines.length,
        diffResult.hunks.length === 0,
        true
      );
    }

    return entries;
  }, [leftContent, rightContent, diffResult, collapseUnchanged, expandedBlocks]);

  useEffect(() => {
    if (activeHunkId === null) return;
    const node = hunkRefs.current.get(activeHunkId);
    if (node) {
      node.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [activeHunkId]);

  return (
    <div className="unified-container">
      {rows.map((entry) => {
        if (entry.type === "fold") {
          return (
            <div
              key={entry.key}
              className="unified-fold-row"
              onClick={() => onExpandBlock(entry.blockKey)}
            >
              ⋯ {entry.count} unchanged lines hidden (click to expand) ⋯
            </div>
          );
        }

        const isActive =
          entry.hunk !== undefined && entry.hunk.id === activeHunkId;
        const sign =
          entry.kind === "delete" || entry.kind === "modify-left"
            ? "-"
            : entry.kind === "insert" || entry.kind === "modify-right"
            ? "+"
            : " ";

        return (
          <div
            key={entry.key}
            ref={
              entry.isHunkStart && entry.hunk
                ? (el) => {
                    if (el && entry.hunk) hunkRefs.current.set(entry.hunk.id, el);
                  }
                : undefined
            }
            className={`unified-row ${entry.kind}${isActive ? " active-hunk" : ""}`}
            onClick={() => entry.hunk && onSelectHunk(entry.hunk)}
          >
            <span className="unified-ln">{entry.leftNo ?? ""}</span>
            <span className="unified-ln">{entry.rightNo ?? ""}</span>
            <span className="unified-sign">{sign}</span>
            <span className="unified-code">
              {renderTextWithInlineSpans(entry.text, entry.spans, highlightPolicy)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
