import { useEffect, useRef, useState } from "react";
import { ChevronsLeft, ChevronsRight, X } from "lucide-react";
import type { MergeChunk } from "../types/diff";
import type { EditorPaneHandle } from "./CodeEditorPane";

export interface LiveMergeChunk extends MergeChunk {
  resultStart: number;
  resultEnd: number;
  leftResolved: boolean;
  rightResolved: boolean;
  leftApplied: boolean;
  rightApplied: boolean;
}

interface GutterGeom {
  chunk: LiveMergeChunk;
  lTop: number;
  lBot: number;
  rTop: number;
  rBot: number;
}

export interface MergeConnectorGutterProps {
  /** "left" connects Local -> Result; "right" connects Result -> Remote */
  side: "left" | "right";
  chunks: LiveMergeChunk[];
  activeChunkId: number | null;
  leftPaneRef: React.RefObject<EditorPaneHandle | null>;
  rightPaneRef: React.RefObject<EditorPaneHandle | null>;
  redrawTick: number;
  onAccept: (chunk: LiveMergeChunk) => void;
  onIgnore: (chunk: LiveMergeChunk) => void;
  onSelectChunk: (chunk: LiveMergeChunk) => void;
}

const GUTTER_WIDTH = 54;

/** IDEA-style diagonal down-right double chevron (↘) indicating "Append Local below Remote" */
function DiagonalAppendRightIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 7.5H7.5V2.5" />
      <path d="M6.2 11.2H11.2V6.2" />
    </svg>
  );
}

/** IDEA-style diagonal down-left double chevron (↙) indicating "Append Remote below Local" */
function DiagonalAppendLeftIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11.5 7.5H6.5V2.5" />
      <path d="M7.8 11.2H2.8V6.2" />
    </svg>
  );
}

function colorsForChunk(
  chunk: LiveMergeChunk,
  side: "left" | "right"
): { fill: string; stroke: string } {
  if (chunk.kind === "conflict") {
    return {
      fill: "var(--diff-conflict-band)",
      stroke: "var(--diff-conflict-border)",
    };
  }
  if (side === "left") {
    const isInsert = chunk.baseEnd === chunk.baseStart && chunk.leftEnd > chunk.leftStart;
    const isDelete = chunk.leftEnd === chunk.leftStart && chunk.baseEnd > chunk.baseStart;
    if (isInsert) {
      return { fill: "var(--diff-insert-band)", stroke: "var(--diff-insert-border)" };
    }
    if (isDelete) {
      return { fill: "var(--diff-delete-band)", stroke: "var(--diff-delete-border)" };
    }
  } else {
    const isInsert = chunk.baseEnd === chunk.baseStart && chunk.rightEnd > chunk.rightStart;
    const isDelete = chunk.rightEnd === chunk.rightStart && chunk.baseEnd > chunk.baseStart;
    if (isInsert) {
      return { fill: "var(--diff-insert-band)", stroke: "var(--diff-insert-border)" };
    }
    if (isDelete) {
      return { fill: "var(--diff-delete-band)", stroke: "var(--diff-delete-border)" };
    }
  }
  return {
    fill: "var(--diff-modify-band)",
    stroke: "var(--diff-modify-border)",
  };
}

export function MergeConnectorGutter({
  side,
  chunks,
  activeChunkId,
  leftPaneRef,
  rightPaneRef,
  redrawTick,
  onAccept,
  onIgnore,
  onSelectChunk,
}: MergeConnectorGutterProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [geoms, setGeoms] = useState<GutterGeom[]>([]);

  useEffect(() => {
    const leftPane = leftPaneRef.current;
    const rightPane = rightPaneRef.current;
    const container = containerRef.current;
    if (!leftPane || !rightPane || !container) {
      setGeoms([]);
      return;
    }

    const height = container.clientHeight || 800;
    const margin = 80;
    const visible: GutterGeom[] = [];

    for (const chunk of chunks) {
      const resolvedOnThisSide =
        side === "left" ? chunk.leftResolved : chunk.rightResolved;
      if (resolvedOnThisSide) continue;

      const l =
        side === "left"
          ? leftPane.getLineRangeY(chunk.leftStart, chunk.leftEnd)
          : leftPane.getLineRangeY(chunk.resultStart, chunk.resultEnd);
      const r =
        side === "left"
          ? rightPane.getLineRangeY(chunk.resultStart, chunk.resultEnd)
          : rightPane.getLineRangeY(chunk.rightStart, chunk.rightEnd);

      const minY = Math.min(l.top, r.top);
      const maxY = Math.max(l.bottom, r.bottom);
      if (maxY < -margin || minY > height + margin) continue;

      visible.push({
        chunk,
        lTop: l.top,
        lBot: l.bottom,
        rTop: r.top,
        rBot: r.bottom,
      });
    }

    setGeoms(visible);
  }, [chunks, side, leftPaneRef, rightPaneRef, redrawTick]);

  const cx = GUTTER_WIDTH * 0.5;
  const height = containerRef.current?.clientHeight ?? 800;

  return (
    <div ref={containerRef} className="merge-gutter">
      <svg className="connector-svg" width={GUTTER_WIDTH} height="100%">
        {geoms.map(({ chunk, lTop, lBot, rTop, rBot }) => {
          const isActive = chunk.id === activeChunkId;
          const colors = colorsForChunk(chunk, side);
          const strokeColor = isActive ? "var(--diff-active-outline)" : colors.stroke;

          const lBotDraw = lBot === lTop ? lTop + 1.5 : lBot;
          const rBotDraw = rBot === rTop ? rTop + 1.5 : rBot;

          const fillPath = [
            `M 0 ${lTop}`,
            `C ${cx} ${lTop}, ${cx} ${rTop}, ${GUTTER_WIDTH} ${rTop}`,
            `L ${GUTTER_WIDTH} ${rBotDraw}`,
            `C ${cx} ${rBotDraw}, ${cx} ${lBotDraw}, 0 ${lBotDraw}`,
            "Z",
          ].join(" ");

          const topStroke = `M 0 ${lTop} C ${cx} ${lTop}, ${cx} ${rTop}, ${GUTTER_WIDTH} ${rTop}`;
          const botStroke = `M 0 ${lBotDraw} C ${cx} ${lBotDraw}, ${cx} ${rBotDraw}, ${GUTTER_WIDTH} ${rBotDraw}`;

          return (
            <g
              key={chunk.id}
              style={{ pointerEvents: "auto", cursor: "pointer" }}
              onClick={() => onSelectChunk(chunk)}
            >
              <path d={fillPath} fill={colors.fill} />
              <path
                d={topStroke}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isActive ? 1.8 : 1}
              />
              <path
                d={botStroke}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isActive ? 1.8 : 1}
              />
            </g>
          );
        })}
      </svg>

      {geoms.map(({ chunk, lTop, rTop }) => {
        const anchorY = Math.round((side === "left" ? lTop : rTop) + 2);
        if (anchorY < -14 || anchorY > height - 10) return null;

        const isAppend =
          side === "left" ? chunk.rightApplied : chunk.leftApplied;

        return (
          <div
            key={`merge-act-${chunk.id}`}
            className={`merge-action-group ${side === "left" ? "left-edge" : "right-edge"}`}
            style={{ top: `${Math.max(2, anchorY)}px` }}
          >
            {side === "left" ? (
              <>
                <button
                  type="button"
                  className={`merge-action-btn${isAppend ? " append-mode" : ""}`}
                  title={
                    isAppend
                      ? "Append Local below Remote (keep both)"
                      : "Accept Local (>>)"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onAccept(chunk);
                  }}
                >
                  {isAppend ? <DiagonalAppendRightIcon /> : <ChevronsRight size={12} />}
                </button>
                <button
                  type="button"
                  className="merge-action-btn danger"
                  title="Ignore Local change (×)"
                  onClick={(e) => {
                    e.stopPropagation();
                    onIgnore(chunk);
                  }}
                >
                  <X size={11} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="merge-action-btn danger"
                  title="Ignore Remote change (×)"
                  onClick={(e) => {
                    e.stopPropagation();
                    onIgnore(chunk);
                  }}
                >
                  <X size={11} />
                </button>
                <button
                  type="button"
                  className={`merge-action-btn${isAppend ? " append-mode" : ""}`}
                  title={
                    isAppend
                      ? "Append Remote below Local (keep both)"
                      : "Accept Remote (<<)"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onAccept(chunk);
                  }}
                >
                  {isAppend ? <DiagonalAppendLeftIcon /> : <ChevronsLeft size={12} />}
                </button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
