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

function colorVarsForKind(kind: DiffHunk["kind"]): { fill: string; stroke: string } {
  switch (kind) {
    case "insert":
      return {
        fill: "var(--diff-insert-band)",
        stroke: "var(--diff-insert-border)",
      };
    case "delete":
      return {
        fill: "var(--diff-delete-band)",
        stroke: "var(--diff-delete-border)",
      };
    default:
      return {
        fill: "var(--diff-modify-band)",
        stroke: "var(--diff-modify-border)",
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
  const [geoms, setGeoms] = useState<GutterHunkGeometry[]>([]);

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

    setGeoms(visible);
  }, [hunks, leftPaneRef, rightPaneRef, redrawTick]);

  const cx = GUTTER_WIDTH * 0.5;

  return (
    <div ref={containerRef} className="connector-gutter">
      <svg className="connector-svg" width={GUTTER_WIDTH} height="100%">
        {geoms.map(({ hunk, lTop, lBot, rTop, rBot }) => {
          const isActive = hunk.id === activeHunkId;
          const colors = colorVarsForKind(hunk.kind);
          const strokeColor = isActive ? "var(--diff-active-outline)" : colors.stroke;

          // Ensure zero-height side still renders a crisp pinched connector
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
              key={hunk.id}
              style={{ pointerEvents: "auto", cursor: "pointer" }}
              onClick={() => onSelectHunk(hunk)}
            >
              <path d={fillPath} fill={colors.fill} />
              <path
                d={topStroke}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isActive ? 1.6 : 1}
              />
              <path
                d={botStroke}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isActive ? 1.6 : 1}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
