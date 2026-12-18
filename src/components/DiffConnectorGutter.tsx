import { useEffect, useRef, useState } from "react";
import type { DiffHunk } from "../types/diff";
import type { EditorPaneHandle } from "./CodeEditorPane";

interface GutterHunkGeometry {
  hunk: DiffHunk;
  lTop: number;
  lBot: number;
  rTop: number;
  rBot: number;
}

export interface DiffConnectorGutterProps {
  hunks: DiffHunk[];
  activeHunkId: number | null;
  leftPaneRef: React.RefObject<EditorPaneHandle | null>;
  rightPaneRef: React.RefObject<EditorPaneHandle | null>;
  redrawTick: number;
  onSelectHunk: (hunk: DiffHunk) => void;
}

const GUTTER_WIDTH = 40;

function cssVarNamesForKind(kind: DiffHunk["kind"]): {
  fillVar: string;
  strokeVar: string;
} {
  switch (kind) {
    case "insert":
      return {
        fillVar: "--diff-insert-band",
        strokeVar: "--diff-insert-border",
      };
    case "delete":
      return {
        fillVar: "--diff-delete-band",
        strokeVar: "--diff-delete-border",
      };
    case "conflict":
      return {
        fillVar: "--diff-conflict-band",
        strokeVar: "--diff-conflict-border",
      };
    default:
      return {
        fillVar: "--diff-modify-band",
        strokeVar: "--diff-modify-border",
      };
  }
}

export function DiffConnectorGutter({
  hunks,
  activeHunkId,
  leftPaneRef,
  rightPaneRef,
  redrawTick,
  onSelectHunk,
}: DiffConnectorGutterProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const geomsRef = useRef<GutterHunkGeometry[]>([]);
  const [themeTick, setThemeTick] = useState(0);
  const [resizeTick, setResizeTick] = useState(0);

  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((t) => t + 1));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => obs.disconnect();
  }, []);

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
      return;
    }

    const height = container.clientHeight || 800;
    const margin = 120;
    const visible: GutterHunkGeometry[] = [];

    for (const hunk of hunks) {
      const l = leftPane.getLineRangeY(hunk.leftStart, hunk.leftEnd);
      const r = rightPane.getLineRangeY(hunk.rightStart, hunk.rightEnd);
      const minY = Math.min(l.top, r.top);
      const maxY = Math.max(l.bottom, r.bottom);
      if (maxY < -margin || minY > height + margin) continue;

      visible.push({
        hunk,
        lTop: l.top,
        lBot: l.bottom,
        rTop: r.top,
        rBot: r.bottom,
      });
    }

    geomsRef.current = visible;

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
    const cx = GUTTER_WIDTH * 0.5;

    for (const { hunk, lTop, lBot, rTop, rBot } of visible) {
      const isActive = hunk.id === activeHunkId;
      const { fillVar, strokeVar } = cssVarNamesForKind(hunk.kind);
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
      ctx.lineWidth = isActive ? 1.6 : 1;
      ctx.stroke();
    }
  }, [hunks, activeHunkId, leftPaneRef, rightPaneRef, redrawTick, themeTick, resizeTick]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickY = e.clientY - rect.top;
    const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / GUTTER_WIDTH));
    const ease = t * t * (3 - 2 * t);

    for (const g of geomsRef.current) {
      const topAtX = g.lTop + (g.rTop - g.lTop) * ease;
      const botAtX = g.lBot + (g.rBot - g.lBot) * ease;
      const minY = Math.min(topAtX, botAtX) - 4;
      const maxY = Math.max(topAtX, botAtX) + 4;
      if (clickY >= minY && clickY <= maxY) {
        onSelectHunk(g.hunk);
        return;
      }
    }
  };

  return (
    <div ref={containerRef} className="connector-gutter">
      <canvas
        ref={canvasRef}
        className="connector-svg"
        style={{ width: GUTTER_WIDTH, height: "100%", pointerEvents: "auto", cursor: "pointer" }}
        onClick={handleCanvasClick}
      />
    </div>
  );
}
