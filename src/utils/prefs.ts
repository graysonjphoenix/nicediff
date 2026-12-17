import type {
  DiffAlgorithm,
  HighlightPolicy,
  IgnorePolicy,
  ThemeMode,
  ViewMode,
} from "../types/diff";

export interface UserPrefs {
  theme: ThemeMode;
  viewMode: ViewMode;
  ignorePolicy: IgnorePolicy;
  highlightPolicy: HighlightPolicy;
  algorithm: DiffAlgorithm;
  syncScroll: boolean;
  collapseUnchanged: boolean;
  wordWrap: boolean;
}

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

export function loadUserPrefs(): UserPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    return {
      theme: parsed.theme && VALID_THEME.has(parsed.theme) ? parsed.theme : DEFAULT_PREFS.theme,
      viewMode: parsed.viewMode && VALID_VIEW.has(parsed.viewMode) ? parsed.viewMode : DEFAULT_PREFS.viewMode,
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
