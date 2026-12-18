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

function cssVarNamesForChunk(
  chunk: LiveMergeChunk,
  side: "left" | "right"
): { fillVar: string; strokeVar: string } {
  if (chunk.kind === "conflict") {
    return {
      fillVar: "--diff-conflict-band",
      strokeVar: "--diff-conflict-border",
    };
  }
  if (side === "left") {
    const isInsert = chunk.baseEnd === chunk.baseStart && chunk.leftEnd > chunk.leftStart;
    const isDelete = chunk.leftEnd === chunk.leftStart && chunk.baseEnd > chunk.baseStart;
    if (isInsert) {
      return { fillVar: "--diff-insert-band", strokeVar: "--diff-insert-border" };
    }
    if (isDelete) {
      return { fillVar: "--diff-delete-band", strokeVar: "--diff-delete-border" };
    }
  } else {
    const isInsert = chunk.baseEnd === chunk.baseStart && chunk.rightEnd > chunk.rightStart;
    const isDelete = chunk.rightEnd === chunk.rightStart && chunk.baseEnd > chunk.baseStart;
    if (isInsert) {
      return { fillVar: "--diff-insert-band", strokeVar: "--diff-insert-border" };
    }
    if (isDelete) {
      return { fillVar: "--diff-delete-band", strokeVar: "--diff-delete-border" };
    }
  }
  return {
    fillVar: "--diff-modify-band",
    strokeVar: "--diff-modify-border",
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const geomsRef = useRef<GutterGeom[]>([]);
  const [geoms, setGeoms] = useState<GutterGeom[]>([]);
  const [themeTick, setThemeTick] = useState(0);
  const [resizeTick, setResizeTick] = useState(0);

  // Re-paint canvas automatically whenever data-theme toggles between dark & light
  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((t) => t + 1));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => obs.disconnect();
  }, []);

  // Re-paint canvas whenever gutter height changes (initial flex layout or window resize)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setResizeTick((t) => t + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const leftPane = leftPaneRef.current;
    const rightPane = rightPaneRef.current;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!leftPane || !rightPane || !container || !canvas) {
      geomsRef.current = [];
      setGeoms([]);
      return;
    }

    const height = container.clientHeight || 800;
    const margin = 120;
    const visible: GutterGeom[] = [];
    const resolvedGuides: Array<{ lY: number; rY: number }> = [];

    for (const chunk of chunks) {
      const resolvedOnThisSide =
        side === "left" ? chunk.leftResolved : chunk.rightResolved;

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

      if (resolvedOnThisSide) {
        // Show IDEA-style subtle dotted guide line for resolved chunks (e.g. empty/deleted side)
        const otherEmpty =
          side === "left"
            ? chunk.leftStart === chunk.leftEnd
            : chunk.rightStart === chunk.rightEnd;
        if (otherEmpty || chunk.kind === "conflict") {
          resolvedGuides.push({ lY: l.bottom, rY: r.bottom });
        }
        continue;
      }

      visible.push({
        chunk,
        lTop: l.top,
        lBot: l.bottom,
        rTop: r.top,
        rBot: r.bottom,
      });
    }

    geomsRef.current = visible;
    setGeoms(visible);

    // Draw ribbons on a full-buffer Retina Canvas to avoid macOS WKWebView SVG tile tearing
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(GUTTER_WIDTH * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, GUTTER_WIDTH, height);

    const style = getComputedStyle(container);
    const activeStroke =
      style.getPropertyValue("--diff-active-outline").trim() || "#6fa8ff";
    const mutedStroke =
      style.getPropertyValue("--text-muted").trim() || "#6f737a";
    const cx = GUTTER_WIDTH * 0.5;

    // Draw subtle IDEA-style dotted guide lines for resolved conflict/deleted sides
    if (resolvedGuides.length > 0) {
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = mutedStroke;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      for (const { lY, rY } of resolvedGuides) {
        ctx.beginPath();
        ctx.moveTo(0, lY);
        ctx.bezierCurveTo(cx, lY, cx, rY, GUTTER_WIDTH, rY);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const { chunk, lTop, lBot, rTop, rBot } of visible) {
      const isActive = chunk.id === activeChunkId;
      const { fillVar, strokeVar } = cssVarNamesForChunk(chunk, side);
      const fillColor = style.getPropertyValue(fillVar).trim() || "rgba(80,120,180,0.35)";
      const strokeColor = isActive
        ? activeStroke
        : style.getPropertyValue(strokeVar).trim() || "#4e88cc";

      const lBotDraw = lBot === lTop ? lTop + 1.5 : lBot;
      const rBotDraw = rBot === rTop ? rTop + 1.5 : rBot;

      ctx.beginPath();
      ctx.moveTo(0, lTop);
      ctx.bezierCurveTo(cx, lTop, cx, rTop, GUTTER_WIDTH, rTop);
      ctx.lineTo(GUTTER_WIDTH, rBotDraw);
      ctx.bezierCurveTo(cx, rBotDraw, cx, lBotDraw, 0, lBotDraw);
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, lTop);
      ctx.bezierCurveTo(cx, lTop, cx, rTop, GUTTER_WIDTH, rTop);
      ctx.moveTo(0, lBotDraw);
      ctx.bezierCurveTo(cx, lBotDraw, cx, rBotDraw, GUTTER_WIDTH, rBotDraw);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isActive ? 1.8 : 1;
      ctx.stroke();
    }
  }, [chunks, side, activeChunkId, leftPaneRef, rightPaneRef, redrawTick, themeTick, resizeTick]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickY = e.clientY - rect.top;
    const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / GUTTER_WIDTH));
    // Smoothstep approximation of horizontal cubic Bezier progress
    const ease = t * t * (3 - 2 * t);

    for (const g of geomsRef.current) {
      const topAtX = g.lTop + (g.rTop - g.lTop) * ease;
      const botAtX = g.lBot + (g.rBot - g.lBot) * ease;
      const minY = Math.min(topAtX, botAtX) - 4;
      const maxY = Math.max(topAtX, botAtX) + 4;
      if (clickY >= minY && clickY <= maxY) {
        onSelectChunk(g.chunk);
        return;
      }
    }
  };

  const height = containerRef.current?.clientHeight ?? 800;

  return (
    <div ref={containerRef} className="merge-gutter">
      <canvas
        ref={canvasRef}
        className="connector-svg"
        style={{ width: GUTTER_WIDTH, height: "100%", pointerEvents: "auto", cursor: "pointer" }}
        onClick={handleCanvasClick}
      />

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
