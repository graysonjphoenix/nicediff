import type { DiffHunk } from "../types/diff";

export interface OverviewRulerProps {
  hunks: DiffHunk[];
  totalLines: number;
  activeHunkId: number | null;
  onSelectHunk: (hunk: DiffHunk) => void;
}

export function OverviewRuler({
  hunks,
  totalLines,
  activeHunkId,
  onSelectHunk,
}: OverviewRulerProps) {
  const denom = Math.max(1, totalLines);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hunks.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const targetLine = ratio * denom;

    let closest = hunks[0];
    let bestDist = Infinity;
    for (const h of hunks) {
      const center = (h.rightStart + Math.max(h.rightEnd, h.rightStart + 1)) / 2;
      const dist = Math.abs(center - targetLine);
      if (dist < bestDist) {
        bestDist = dist;
        closest = h;
      }
    }
    onSelectHunk(closest);
  };

  return (
    <div
      className="overview-ruler"
      title="Diff overview (click to jump)"
      onClick={handleClick}
    >
      {hunks.map((hunk) => {
        const startLine = Math.max(hunk.rightStart, hunk.leftStart);
        const spanLines = Math.max(
          1,
          Math.max(hunk.rightEnd - hunk.rightStart, hunk.leftEnd - hunk.leftStart)
        );
        const topPct = Math.min(99, (startLine / denom) * 100);
        const heightPct = Math.max(0.6, (spanLines / denom) * 100);
        const isActive = hunk.id === activeHunkId;

        return (
          <div
            key={hunk.id}
            className={`overview-tick ${hunk.kind}${isActive ? " active" : ""}`}
            style={{
              top: `${topPct}%`,
              height: `${Math.min(100 - topPct, heightPct)}%`,
            }}
          />
        );
      })}
    </div>
  );
}
