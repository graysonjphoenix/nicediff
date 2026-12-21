import type {
  DiffAlgorithm,
  HighlightPolicy,
  IgnorePolicy,
  ThemeMode,
  ViewMode,
} from "../types/diff";

export interface FontSettings {
  fontFamily: string;
  fontSize: number;
  fontLigatures: boolean;
}

export interface UserPrefs extends FontSettings {
  theme: ThemeMode;
  viewMode: ViewMode;
  ignorePolicy: IgnorePolicy;
  highlightPolicy: HighlightPolicy;
  algorithm: DiffAlgorithm;
  syncScroll: boolean;
  collapseUnchanged: boolean;
  wordWrap: boolean;
}

export interface FontPreset {
  id: string;
  label: string;
  hint: string;
}

export const FONT_PRESETS: FontPreset[] = [
  { id: "JetBrains Mono", label: "JetBrains Mono", hint: "Bundled · IDEA Default" },
  { id: "SF Mono", label: "SF Mono", hint: "macOS System" },
  { id: "Menlo", label: "Menlo", hint: "macOS Classic" },
  { id: "Fira Code", label: "Fira Code", hint: "System" },
  { id: "Cascadia Code", label: "Cascadia Code", hint: "System" },
  { id: "Consolas", label: "Consolas", hint: "Windows System" },
];

export const MIN_FONT_SIZE = 10;
export const MAX_FONT_SIZE = 22;
export const DEFAULT_FONT_SIZE = 13;
export const DEFAULT_FONT_FAMILY = "JetBrains Mono";

const STORAGE_KEY = "nice-diff:prefs:v1";

export const DEFAULT_PREFS: UserPrefs = {
  theme: "dark",
  viewMode: "side-by-side",
  ignorePolicy: "none",
  highlightPolicy: "chars",
  algorithm: "myers",
  syncScroll: true,
  collapseUnchanged: false,
  wordWrap: false,
  fontFamily: DEFAULT_FONT_FAMILY,
  fontSize: DEFAULT_FONT_SIZE,
  fontLigatures: true,
};

const VALID_THEME = new Set<ThemeMode>(["dark", "light"]);
const VALID_VIEW = new Set<ViewMode>(["side-by-side", "unified"]);
const VALID_IGNORE = new Set<IgnorePolicy>([
  "none",
  "trim",
  "ignore_whitespace",
  "ignore_whitespace_and_empty",
]);
const VALID_HIGHLIGHT = new Set<HighlightPolicy>([
  "chars",
  "words",
  "lines",
  "none",
]);
const VALID_ALG = new Set<DiffAlgorithm>(["myers", "patience"]);

export function clampFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_FONT_SIZE;
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size)));
}

function quoteFontName(name: string): string {
  const cleaned = name.replace(/["'\\;]/g, "").trim();
  if (!cleaned) return "";
  return /\s/.test(cleaned) ? `"${cleaned}"` : cleaned;
}

export function buildCodeFontStack(fontFamily: string): string {
  const trimmed = fontFamily.trim();
  const fallbacks = [
    '"JetBrains Mono"',
    '"SF Mono"',
    "Menlo",
    "Monaco",
    "Consolas",
    "monospace",
  ];
  if (!trimmed || trimmed.toLowerCase() === "jetbrains mono") {
    return fallbacks.join(", ");
  }
  const primary = quoteFontName(trimmed);
  if (!primary) return fallbacks.join(", ");
  const deduped = fallbacks.filter(
    (f) => f.replace(/"/g, "").toLowerCase() !== trimmed.toLowerCase()
  );
  return [primary, ...deduped].join(", ");
}

export function loadUserPrefs(): UserPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    return {
      theme:
        parsed.theme && VALID_THEME.has(parsed.theme)
          ? parsed.theme
          : DEFAULT_PREFS.theme,
      viewMode:
        parsed.viewMode && VALID_VIEW.has(parsed.viewMode)
          ? parsed.viewMode
          : DEFAULT_PREFS.viewMode,
      ignorePolicy:
        parsed.ignorePolicy && VALID_IGNORE.has(parsed.ignorePolicy)
          ? parsed.ignorePolicy
          : DEFAULT_PREFS.ignorePolicy,
      highlightPolicy:
        parsed.highlightPolicy && VALID_HIGHLIGHT.has(parsed.highlightPolicy)
          ? parsed.highlightPolicy
          : DEFAULT_PREFS.highlightPolicy,
      algorithm:
        parsed.algorithm && VALID_ALG.has(parsed.algorithm)
          ? parsed.algorithm
          : DEFAULT_PREFS.algorithm,
      syncScroll:
        typeof parsed.syncScroll === "boolean"
          ? parsed.syncScroll
          : DEFAULT_PREFS.syncScroll,
      collapseUnchanged:
        typeof parsed.collapseUnchanged === "boolean"
          ? parsed.collapseUnchanged
          : DEFAULT_PREFS.collapseUnchanged,
      wordWrap:
        typeof parsed.wordWrap === "boolean"
          ? parsed.wordWrap
          : DEFAULT_PREFS.wordWrap,
      fontFamily:
        typeof parsed.fontFamily === "string" && parsed.fontFamily.trim().length > 0
          ? parsed.fontFamily.trim()
          : DEFAULT_PREFS.fontFamily,
      fontSize:
        typeof parsed.fontSize === "number"
          ? clampFontSize(parsed.fontSize)
          : DEFAULT_PREFS.fontSize,
      fontLigatures:
        typeof parsed.fontLigatures === "boolean"
          ? parsed.fontLigatures
          : DEFAULT_PREFS.fontLigatures,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveUserPrefs(prefs: UserPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export interface HistoryLayoutPrefs {
  listRatio: number; // 0.14 .. 0.75 (fraction of .history-split height)
  filesWidth: number; // 160 .. 480 (px width of Changed Files sidebar in Full Commit)
}

const HISTORY_LAYOUT_KEY = "nice-diff:history-layout:v1";

export const DEFAULT_HISTORY_LAYOUT: HistoryLayoutPrefs = {
  listRatio: 0.36,
  filesWidth: 268,
};

export function clampHistoryListRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_HISTORY_LAYOUT.listRatio;
  return Math.max(0.14, Math.min(0.75, ratio));
}

export function clampHistoryFilesWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_HISTORY_LAYOUT.filesWidth;
  return Math.max(160, Math.min(480, Math.round(width)));
}

export function loadHistoryLayoutPrefs(): HistoryLayoutPrefs {
  try {
    const raw = window.localStorage.getItem(HISTORY_LAYOUT_KEY);
    if (!raw) return { ...DEFAULT_HISTORY_LAYOUT };
    const parsed = JSON.parse(raw) as Partial<HistoryLayoutPrefs>;
    return {
      listRatio:
        typeof parsed.listRatio === "number"
          ? clampHistoryListRatio(parsed.listRatio)
          : DEFAULT_HISTORY_LAYOUT.listRatio,
      filesWidth:
        typeof parsed.filesWidth === "number"
          ? clampHistoryFilesWidth(parsed.filesWidth)
          : DEFAULT_HISTORY_LAYOUT.filesWidth,
    };
  } catch {
    return { ...DEFAULT_HISTORY_LAYOUT };
  }
}

export function saveHistoryLayoutPrefs(prefs: HistoryLayoutPrefs): void {
  try {
    window.localStorage.setItem(HISTORY_LAYOUT_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
