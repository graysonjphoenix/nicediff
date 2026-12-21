export type IgnorePolicy =
  | "none"
  | "trim"
  | "ignore_whitespace"
  | "ignore_whitespace_and_empty";

export type HighlightPolicy = "words" | "chars" | "lines" | "none";

export type DiffAlgorithm = "myers" | "patience";

export type ViewMode = "side-by-side" | "unified";

export type ThemeMode = "dark" | "light";

export type LaunchMode = "empty" | "two_way" | "three_way" | "history";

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
  repoRoot: string | null;
  leftGitRef: string | null;
  rightGitRef: string | null;
  historyStartLine: number | null;
  historyEndLine: number | null;
  historySearchQuery: string | null;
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
  repoRoot?: string | null;
  gitRef?: string | null;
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

export interface SelectionHistoryRequest {
  filePath: string;
  repoRoot?: string | null;
  relPath?: string | null;
  gitRef?: string | null;
  startLine: number;
  endLine: number;
  currentContent?: string | null;
  limit?: number;
}

export interface SelectionHistoryEntry {
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  relativeDate: string;
  subject: string;
  body: string;
  oldSnippet: string;
  newSnippet: string;
  rawPatch: string;
}

export interface SelectionHistoryResult {
  repoRoot: string;
  relPath: string;
  gitRef: string;
  startLine: number;
  endLine: number;
  mappedStartLine: number;
  mappedEndLine: number;
  lineMappingNote: string | null;
  entries: SelectionHistoryEntry[];
  hasMore: boolean;
}

export interface CodeHistorySearchRequest {
  filePath?: string | null;
  repoRoot?: string | null;
  relPath?: string | null;
  gitRef?: string | null;
  query: string;
  scope: "file" | "repo";
  limit?: number;
}

export interface CodeHistorySearchResult {
  repoRoot: string;
  relPath: string | null;
  gitRef: string;
  query: string;
  scope: "file" | "repo";
  entries: SelectionHistoryEntry[];
  hasMore: boolean;
}

export interface FileHistoryRequest {
  filePath: string;
  repoRoot?: string | null;
  relPath?: string | null;
  gitRef?: string | null;
  limit?: number;
}

export interface FileHistoryEntry {
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  relativeDate: string;
  subject: string;
  body: string;
  status: string;
  pathAtCommit: string;
  oldPath: string | null;
}

export interface FileHistoryResult {
  repoRoot: string;
  relPath: string;
  gitRef: string;
  entries: FileHistoryEntry[];
  hasMore: boolean;
}

export interface FileGitInfo {
  repoRoot: string;
  relPath: string;
  currentBranch: string | null;
  branches: string[];
}

export interface LineBlameInfo {
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  summary: string;
  mappedLine: number;
}

export interface CommitFileChange {
  status: string;
  path: string;
  oldPath: string | null;
  additions: number | null;
  deletions: number | null;
  isBinary: boolean;
}

export interface CommitDetails {
  hash: string;
  shortHash: string;
  author: string;
  authorEmail: string;
  dateIso: string;
  relativeDate: string;
  subject: string;
  body: string;
  parents: string[];
  files: CommitFileChange[];
}

export interface CommitFileDiff {
  path: string;
  oldPath: string | null;
  status: string;
  oldContent: string;
  newContent: string;
  rawPatch: string;
  isBinary: boolean;
}
