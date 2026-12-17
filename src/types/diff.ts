export type IgnorePolicy =
  | "none"
  | "trim"
  | "ignore_whitespace"
  | "ignore_whitespace_and_empty";

export type HighlightPolicy = "words" | "chars" | "lines" | "none";

export type DiffAlgorithm = "myers" | "patience";

export type ViewMode = "side-by-side" | "unified";

export type ThemeMode = "dark" | "light";

export type LaunchMode = "empty" | "two_way" | "three_way";

export interface LaunchContext {
  mode: LaunchMode;
  leftPath: string | null;
  rightPath: string | null;
  basePath: string | null;
  outputPath: string | null;
  titleLeft: string | null;
  titleRight: string | null;
  leftBranch: string | null;
  rightBranch: string | null;
  leftDisplayPath: string | null;
  rightDisplayPath: string | null;
  leftRevealPath: string | null;
  rightRevealPath: string | null;
  invokedFromCli: boolean;
}

export interface FilePayload {
  path: string;
  name: string;
  content: string;
  encoding: string;
  lineEnding: string;
  isBinary: boolean;
  sizeBytes: number;
  readonly: boolean;
  exists: boolean;
  mtimeMs: number | null;
}

export interface DiffOptions {
  ignorePolicy: IgnorePolicy;
  highlightPolicy: HighlightPolicy;
  algorithm: DiffAlgorithm;
}

export type HunkKind = "insert" | "delete" | "modify" | "conflict";

export interface InlineSpan {
  line: number;
  fromCol: number;
  toCol: number;
}

export interface DiffHunk {
  id: number;
  kind: HunkKind;
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
  leftInline: InlineSpan[];
  rightInline: InlineSpan[];
}

export interface EqualBlock {
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
}

export interface DiffStats {
  totalHunks: number;
  insertedLines: number;
  deletedLines: number;
  modifiedHunks: number;
  leftLineCount: number;
  rightLineCount: number;
}

export interface DiffResult {
  hunks: DiffHunk[];
  equalBlocks: EqualBlock[];
  stats: DiffStats;
}

export type MergeConflictKind =
  | "left_only"
  | "right_only"
  | "both_same"
  | "conflict";

export interface MergeChunk {
  id: number;
  kind: MergeConflictKind;
  baseStart: number;
  baseEnd: number;
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
  leftInline: InlineSpan[];
  baseInline: InlineSpan[];
  rightInline: InlineSpan[];
}

export interface MergeStats {
  totalChunks: number;
  conflicts: number;
  leftOnly: number;
  rightOnly: number;
  bothSame: number;
}

export interface MergeResult {
  chunks: MergeChunk[];
  stats: MergeStats;
}

export interface PaneFileState {
  path: string | null;
  displayPath?: string | null;
  revealPath?: string | null;
  branchLabel?: string | null;
  title: string;
  content: string;
  savedContent: string;
  encoding: string;
  lineEnding: string;
  isBinary: boolean;
  readonly: boolean;
  mtimeMs: number | null;
}
