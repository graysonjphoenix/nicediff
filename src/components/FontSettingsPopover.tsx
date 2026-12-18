import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus, RotateCcw, Type } from "lucide-react";
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  FONT_PRESETS,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  clampFontSize,
  type FontSettings,
} from "../utils/prefs";

export interface FontSettingsPopoverProps {
  fontSettings: FontSettings;
  onChange: (patch: Partial<FontSettings>) => void;
}

export function FontSettingsPopover({
  fontSettings,
  onChange,
}: FontSettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const isPreset = FONT_PRESETS.some(
    (p) => p.id.toLowerCase() === fontSettings.fontFamily.toLowerCase()
  );

  useEffect(() => {
    if (!open) return;
    setCustomDraft(isPreset ? "" : fontSettings.fontFamily);

    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, isPreset, fontSettings.fontFamily]);

  const applyCustomFont = () => {
    const cleaned = customDraft.trim();
    if (!cleaned) return;
    onChange({ fontFamily: cleaned });
  };

  const handleReset = () => {
    setCustomDraft("");
    onChange({
      fontFamily: DEFAULT_FONT_FAMILY,
      fontSize: DEFAULT_FONT_SIZE,
      fontLigatures: true,
    });
  };

  return (
    <div ref={rootRef} className="font-popover-anchor">
      <button
        type="button"
        className={`tb-btn icon-only${open ? " active" : ""}`}
        title={`Editor Font: ${fontSettings.fontFamily} · ${fontSettings.fontSize}px`}
        onClick={() => setOpen((v) => !v)}
      >
        <Type size={15} />
      </button>

      {open && (
        <div className="font-popover" role="dialog" aria-label="Editor Font Settings">
          <div className="font-popover-header">
            <span>Editor Typography</span>
            <button
              type="button"
              className="font-reset-btn"
              title="Reset to JetBrains Mono 13px"
              onClick={handleReset}
            >
              <RotateCcw size={11} />
              Reset
            </button>
          </div>

          {/* Font Size */}
          <div className="font-popover-row">
            <span className="font-popover-label">Font Size</span>
            <div className="font-size-stepper">
              <button
                type="button"
                className="mini-btn icon-only"
                disabled={fontSettings.fontSize <= MIN_FONT_SIZE}
                onClick={() =>
                  onChange({ fontSize: clampFontSize(fontSettings.fontSize - 1) })
                }
                title="Decrease font size"
              >
                <Minus size={12} />
              </button>
              <span className="font-size-val">{fontSettings.fontSize}px</span>
              <button
                type="button"
                className="mini-btn icon-only"
                disabled={fontSettings.fontSize >= MAX_FONT_SIZE}
                onClick={() =>
                  onChange({ fontSize: clampFontSize(fontSettings.fontSize + 1) })
                }
                title="Increase font size"
              >
                <Plus size={12} />
              </button>
            </div>
          </div>

          {/* Ligatures */}
          <label className="font-popover-row font-toggle-row">
            <span className="font-popover-label">
              Ligatures <code>=&gt; != ===</code>
            </span>
            <input
              type="checkbox"
              checked={fontSettings.fontLigatures}
              onChange={(e) => onChange({ fontLigatures: e.target.checked })}
            />
          </label>

          {/* Font Presets */}
          <div className="font-popover-section">
            <span className="font-popover-label">Font Family</span>
            <div className="font-preset-list">
              {FONT_PRESETS.map((preset) => {
                const selected =
                  preset.id.toLowerCase() ===
                  fontSettings.fontFamily.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`font-preset-item${selected ? " selected" : ""}`}
                    onClick={() => {
                      setCustomDraft("");
                      onChange({ fontFamily: preset.id });
                    }}
                  >
                    <span className="font-preset-check">
                      {selected && <Check size={12} />}
                    </span>
                    <span
                      className="font-preset-name"
                      style={{ fontFamily: `"${preset.id}", monospace` }}
                    >
                      {preset.label}
                    </span>
                    <span className="font-preset-hint">{preset.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Installed Font Input */}
          <div className="font-popover-section">
            <span className="font-popover-label">Custom Local Font</span>
            <div className="font-custom-row">
              <input
                type="text"
                className="font-custom-input"
                placeholder="e.g. Berkeley Mono, Maple Mono"
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyCustomFont();
                  }
                }}
              />
              <button
                type="button"
                className="mini-btn"
                disabled={!customDraft.trim()}
                onClick={applyCustomFont}
              >
                Apply
              </button>
            </div>
          </div>

          {/* Live Preview */}
          <div className="font-preview-box">
            {`const ok = a !== b && x => y; // 字体预览`}
          </div>
        </div>
      )}
    </div>
  );
}
