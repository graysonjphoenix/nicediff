import { useRef, useState } from "react";

export interface PathHoverLabelProps {
  filename: string;
  displayPath?: string | null;
  fullPath?: string | null;
}

/**
 * Displays the filename and truncated path, showing a crisp floating full-path
 * tooltip immediately when hovering over either the filename or path.
 */
export function PathHoverLabel({
  filename,
  displayPath,
  fullPath,
}: PathHoverLabelProps) {
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(
    null
  );
  const timerRef = useRef<number>(0);

  const tooltipText = fullPath || displayPath || null;

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!tooltipText) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(8, Math.min(rect.left, window.innerWidth - 460));
    const y = rect.bottom + 6;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setTooltipPos({ x, y });
    }, 180);
  };

  const handleMouseLeave = () => {
    window.clearTimeout(timerRef.current);
    setTooltipPos(null);
  };

  return (
    <div
      className="pane-file-meta"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <span className="pane-filename">{filename}</span>
      {displayPath && <span className="pane-path">{displayPath}</span>}

      {tooltipPos && tooltipText && (
        <div
          className="path-hover-tooltip"
          style={{ left: `${tooltipPos.x}px`, top: `${tooltipPos.y}px` }}
        >
          {tooltipText}
        </div>
      )}
    </div>
  );
}
