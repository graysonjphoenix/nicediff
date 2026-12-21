import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  CodeHistorySearchRequest,
  CodeHistorySearchResult,
  CommitDetails,
  CommitFileDiff,
  DiffOptions,
  DiffResult,
  FileGitInfo,
  FileHistoryRequest,
  FileHistoryResult,
  FilePayload,
  LaunchContext,
  LineBlameInfo,
  MergeResult,
  SelectionHistoryRequest,
  SelectionHistoryResult,
} from "../types/diff";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export async function getLaunchContext(): Promise<LaunchContext> {
  if (!isTauriRuntime()) {
    return {
      mode: "empty",
      leftPath: null,
      rightPath: null,
      basePath: null,
      outputPath: null,
      titleLeft: null,
      titleRight: null,
      leftBranch: null,
      rightBranch: null,
      leftDisplayPath: null,
      rightDisplayPath: null,
      leftRevealPath: null,
      rightRevealPath: null,
      repoRoot: null,
      leftGitRef: null,
      rightGitRef: null,
      historyStartLine: null,
      historyEndLine: null,
      historySearchQuery: null,
      invokedFromCli: false,
    };
  }
  return invoke<LaunchContext>("get_launch_context");
}

export async function readFile(path: string): Promise<FilePayload> {
  if (!isTauriRuntime()) {
    throw new Error("File system access requires the Nice Diff desktop runtime.");
  }
  return invoke<FilePayload>("read_file", { path });
}

export async function saveFile(
  path: string,
  content: string,
  lineEnding: string,
  encoding: string
): Promise<number> {
  if (!isTauriRuntime()) {
    return Date.now();
  }
  return invoke<number>("save_file", {
    path,
    content,
    lineEnding,
    encoding,
  });
}

export async function computeDiff(
  left: string,
  right: string,
  options: DiffOptions
): Promise<DiffResult> {
  if (isTauriRuntime()) {
    return invoke<DiffResult>("compute_diff", { left, right, options });
  }
  return computeJsFallbackDiff(left, right, options);
}

export async function computeMerge(
  local: string,
  base: string,
  remote: string,
  options: DiffOptions
): Promise<MergeResult> {
  if (isTauriRuntime()) {
    return invoke<MergeResult>("compute_merge", {
      local,
      base,
      remote,
      options,
    });
  }
  return computeJsFallbackMerge(local, base, remote, options);
}

export async function exitApp(code: number, applied: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("exit_app", { code, applied });
}

export async function revealInFolder(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("reveal_in_folder", { path });
}

export async function getSelectionHistory(
  request: SelectionHistoryRequest
): Promise<SelectionHistoryResult> {
  if (!isTauriRuntime()) {
    return buildBrowserDemoSelectionHistory(request);
  }
  return invoke<SelectionHistoryResult>("get_selection_history", { request });
}

export async function getFileHistory(
  request: FileHistoryRequest
): Promise<FileHistoryResult> {
  if (!isTauriRuntime()) {
    const demo = buildBrowserDemoSelectionHistory({
      filePath: request.filePath,
      relPath: request.relPath,
      gitRef: request.gitRef,
      startLine: 1,
      endLine: 1,
    });
    return {
      repoRoot: demo.repoRoot,
      relPath: demo.relPath,
      gitRef: demo.gitRef,
      hasMore: false,
      entries: demo.entries.map((e, i) => ({
        hash: e.hash,
        shortHash: e.shortHash,
        author: e.author,
        dateIso: e.dateIso,
        relativeDate: e.relativeDate,
        subject: e.subject,
        body: e.body,
        status: i === demo.entries.length - 1 ? "A" : "M",
        pathAtCommit: demo.relPath,
        oldPath: null,
      })),
    };
  }
  return invoke<FileHistoryResult>("get_file_history", { request });
}

export async function getCommitDetails(
  repoRoot: string,
  commitHash: string
): Promise<CommitDetails> {
  if (!isTauriRuntime()) {
    return buildBrowserDemoCommitDetails(commitHash);
  }
  return invoke<CommitDetails>("get_commit_details", { repoRoot, commitHash });
}

export async function getCommitFileDiff(
  repoRoot: string,
  commitHash: string,
  path: string,
  oldPath: string | null,
  status: string
): Promise<CommitFileDiff> {
  if (!isTauriRuntime()) {
    return buildBrowserDemoCommitFileDiff(path, oldPath, status);
  }
  return invoke<CommitFileDiff>("get_commit_file_diff", {
    repoRoot,
    commitHash,
    path,
    oldPath,
    status,
  });
}

export async function searchCodeHistory(
  request: CodeHistorySearchRequest
): Promise<CodeHistorySearchResult> {
  if (!isTauriRuntime()) {
    const demo = buildBrowserDemoSelectionHistory({
      filePath: request.filePath ?? "/workspace/nicediff-demo/src/core/task_runner.ts",
      relPath: request.relPath ?? "src/core/task_runner.ts",
      gitRef: request.gitRef ?? "HEAD",
      startLine: 11,
      endLine: 18,
    });
    return {
      repoRoot: demo.repoRoot,
      relPath: demo.relPath,
      gitRef: demo.gitRef,
      query: request.query,
      scope: request.scope,
      entries: demo.entries,
      hasMore: false,
    };
  }
  return invoke<CodeHistorySearchResult>("search_code_history", { request });
}

export async function getFileGitInfo(filePath: string): Promise<FileGitInfo> {
  if (!isTauriRuntime()) {
    return {
      repoRoot: "/workspace/nicediff-demo",
      relPath: "src/core/task_runner.ts",
      currentBranch: "main",
      branches: ["main", "feature/sync-engine"],
    };
  }
  return invoke<FileGitInfo>("get_file_git_info", { filePath });
}

export async function getGitFileAtRef(
  repoRoot: string,
  gitRef: string,
  relPath: string
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("Git file lookup requires the Nice Diff desktop runtime.");
  }
  return invoke<string>("get_git_file_at_ref", { repoRoot, gitRef, relPath });
}

export async function getLineBlame(
  repoRoot: string,
  relPath: string,
  gitRef: string | null,
  line: number,
  currentContent?: string | null
): Promise<LineBlameInfo | null> {
  if (!isTauriRuntime()) {
    return {
      hash: "b7298edd4a9c210e5f83a11c7d42e09b1a5f6c31",
      shortHash: "b7298ed",
      author: "Grayson",
      dateIso: "2026-12-18 09:20",
      summary: "feat(sync): switch scheduler to exponential backoff and chars highlight",
      mappedLine: line,
    };
  }
  return invoke<LineBlameInfo | null>("get_line_blame", {
    repoRoot,
    relPath,
    gitRef,
    line,
    currentContent: currentContent ?? null,
  });
}

function buildBrowserDemoSelectionHistory(
  request: SelectionHistoryRequest
): SelectionHistoryResult {
  return {
    repoRoot: "/workspace/nicediff-demo",
    relPath: request.relPath || "src/core/task_runner.ts",
    gitRef: request.gitRef || "feature/sync-engine",
    startLine: request.startLine,
    endLine: request.endLine,
    mappedStartLine: request.startLine,
    mappedEndLine: request.endLine,
    lineMappingNote: null,
    hasMore: false,
    entries: [
      {
        hash: "b7298edd4a9c210e5f83a11c7d42e09b1a5f6c31",
        shortHash: "b7298ed",
        author: "Grayson",
        dateIso: "2026-12-18 09:20",
        relativeDate: "2 hours ago",
        subject: "feat(sync): switch scheduler to exponential backoff and chars highlight",
        body: "Improves cluster health polling stability under transient network spikes.",
        oldSnippet: [
          "export function createSyncConfig(): SyncTaskConfig {",
          "  return {",
          '    name: "同步节点监控状态",',
          "    retryIntervalMs: 3000,",
          "    maxRetries: 3,",
          '    highlightMode: "words",',
          "  };",
          "}",
        ].join("\n"),
        newSnippet: [
          "export function createSyncConfig(): SyncTaskConfig {",
          "  return {",
          '    name: "同步集群健康状态",',
          "    backoffIntervalMs: 5000,",
          "    maxRetries: 5,",
          '    highlightMode: "chars",',
          "  };",
          "}",
        ].join("\n"),
        rawPatch: [
          "diff --git a/src/core/task_runner.ts b/src/core/task_runner.ts",
          "--- a/src/core/task_runner.ts",
          "+++ b/src/core/task_runner.ts",
          "@@ -11,8 +11,8 @@",
          " export function createSyncConfig(): SyncTaskConfig {",
          "   return {",
          '-    name: "同步节点监控状态",',
          "-    retryIntervalMs: 3000,",
          "-    maxRetries: 3,",
          '-    highlightMode: "words",',
          '+    name: "同步集群健康状态",',
          "+    backoffIntervalMs: 5000,",
          "+    maxRetries: 5,",
          '+    highlightMode: "chars",',
          "   };",
          " }",
        ].join("\n"),
      },
      {
        hash: "c2881d6290ab4f71e32d18a9c0f4421b8e73a109",
        shortHash: "c2881d6",
        author: "Alice",
        dateIso: "2026-12-12 16:45",
        relativeDate: "6 days ago",
        subject: "refactor(sync): extract SyncTaskConfig factory helper",
        body: "",
        oldSnippet: [
          "export function createSyncConfig(): SyncTaskConfig {",
          "  return {",
          '    name: "node-sync",',
          "    retryIntervalMs: 1000,",
          "    maxRetries: 3,",
          '    highlightMode: "words",',
          "  };",
          "}",
        ].join("\n"),
        newSnippet: [
          "export function createSyncConfig(): SyncTaskConfig {",
          "  return {",
          '    name: "同步节点监控状态",',
          "    retryIntervalMs: 3000,",
          "    maxRetries: 3,",
          '    highlightMode: "words",',
          "  };",
          "}",
        ].join("\n"),
        rawPatch: [
          "@@ -11,8 +11,8 @@",
          " export function createSyncConfig(): SyncTaskConfig {",
          "   return {",
          '-    name: "node-sync",',
          "-    retryIntervalMs: 1000,",
          '+    name: "同步节点监控状态",',
          "+    retryIntervalMs: 3000,",
          "     maxRetries: 3,",
          '     highlightMode: "words",',
          "   };",
          " }",
        ].join("\n"),
      },
      {
        hash: "9a4f0218bc117e55d0934f6712a88c5e3109fe24",
        shortHash: "9a4f021",
        author: "Grayson",
        dateIso: "2026-12-01 11:10",
        relativeDate: "17 days ago",
        subject: "feat: initial DiffTaskRunner and scheduler wiring",
        body: "",
        oldSnippet: "",
        newSnippet: [
          "export function createSyncConfig(): SyncTaskConfig {",
          "  return {",
          '    name: "node-sync",',
          "    retryIntervalMs: 1000,",
          "    maxRetries: 3,",
          '    highlightMode: "words",',
          "  };",
          "}",
        ].join("\n"),
        rawPatch: [
          "@@ -0,0 +11,8 @@",
          "+export function createSyncConfig(): SyncTaskConfig {",
          "+  return {",
          '+    name: "node-sync",',
          "+    retryIntervalMs: 1000,",
          "+    maxRetries: 3,",
          '+    highlightMode: "words",',
          "+  };",
          "+}",
        ].join("\n"),
      },
    ],
  };
}

function buildBrowserDemoCommitDetails(commitHash: string): CommitDetails {
  return {
    hash: commitHash,
    shortHash: commitHash.slice(0, 7),
    author: "Grayson",
    authorEmail: "grayson@nicediff.dev",
    dateIso: "2026-12-18 09:20",
    relativeDate: "2 hours ago",
    subject: "feat(sync): switch scheduler to exponential backoff and chars highlight",
    body: "Improves cluster health polling stability under transient network spikes.",
    parents: ["c2881d6290ab4f71e32d18a9c0f4421b8e73a109"],
    files: [
      {
        status: "M",
        path: "src/core/task_runner.ts",
        oldPath: null,
        additions: 14,
        deletions: 9,
        isBinary: false,
      },
      {
        status: "A",
        path: "src/core/backoff_policy.ts",
        oldPath: null,
        additions: 24,
        deletions: 0,
        isBinary: false,
      },
      {
        status: "D",
        path: "src/core/legacy_cleanup.ts",
        oldPath: null,
        additions: 0,
        deletions: 18,
        isBinary: false,
      },
    ],
  };
}

function buildBrowserDemoCommitFileDiff(
  path: string,
  oldPath: string | null,
  status: string
): CommitFileDiff {
  const oldContent = [
    'import { Scheduler, TaskOptions } from "./scheduler";',
    'import { MetricsCollector } from "./metrics";',
    "",
    "export interface SyncTaskConfig {",
    "  name: string;",
    "  retryIntervalMs: number;",
    "  maxRetries: number;",
    '  highlightMode: "words" | "chars";',
    "}",
    "",
    "export function createSyncConfig(): SyncTaskConfig {",
    "  return {",
    '    name: "同步节点监控状态",',
    "    retryIntervalMs: 3000,",
    "    maxRetries: 3,",
    '    highlightMode: "words",',
    "  };",
    "}",
    "",
    "export class DiffTaskRunner {",
    "  constructor(config: SyncTaskConfig) {",
    '    this.scheduler = new Scheduler("myers", config.retryIntervalMs);',
    "    this.metrics = new MetricsCollector(config.name);",
    "  }",
    "}",
  ].join("\n");

  const newContent = [
    'import { Scheduler, TaskOptions } from "./scheduler";',
    'import { MetricsCollector } from "./metrics";',
    "",
    "export interface SyncTaskConfig {",
    "  name: string;",
    "  backoffIntervalMs: number;",
    "  maxRetries: number;",
    '  highlightMode: "chars" | "lines";',
    "}",
    "",
    "export function createSyncConfig(): SyncTaskConfig {",
    "  return {",
    '    name: "同步集群健康状态",',
    "    backoffIntervalMs: 5000,",
    "    maxRetries: 5,",
    '    highlightMode: "chars",',
    "  };",
    "}",
    "",
    "export class DiffTaskRunner {",
    "  constructor(config: SyncTaskConfig) {",
    '    this.scheduler = new Scheduler("patience", config.backoffIntervalMs);',
    "    this.metrics = new MetricsCollector(config.name);",
    "  }",
    "}",
  ].join("\n");

  return {
    path,
    oldPath,
    status,
    oldContent: status === "A" ? "" : oldContent,
    newContent: status === "D" ? "" : newContent,
    rawPatch: `--- a/${path}\n+++ b/${path}\n@@ -5,14 +5,14 @@\n-  retryIntervalMs: number;\n+  backoffIntervalMs: number;`,
    isBinary: false,
  };
}

export async function getExecutablePath(): Promise<string> {
  if (!isTauriRuntime()) {
    return "/usr/local/bin/nice-diff";
  }
  return invoke<string>("get_executable_path");
}

export async function pickFileDialog(title: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await open({
    title,
    multiple: false,
    directory: false,
  });
  if (typeof selected === "string") {
    return selected;
  }
  return null;
}

/**
 * Lightweight LCS fallback used only when previewing the web frontend
 * outside Tauri in a regular browser.
 */
function computeJsFallbackDiff(
  leftText: string,
  rightText: string,
  options: DiffOptions
): DiffResult {
  const leftLines = leftText === "" ? [] : leftText.split("\n");
  const rightLines = rightText === "" ? [] : rightText.split("\n");

  const norm = (s: string) => {
    if (options.ignorePolicy === "trim") return s.trim();
    if (
      options.ignorePolicy === "ignore_whitespace" ||
      options.ignorePolicy === "ignore_whitespace_and_empty"
    ) {
      return s.replace(/\s+/g, "");
    }
    return s;
  };

  const n = leftLines.length;
  const m = rightLines.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0)
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (norm(leftLines[i]) === norm(rightLines[j])) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const hunks: DiffResult["hunks"] = [];
  const equalBlocks: DiffResult["equalBlocks"] = [];
  let i = 0;
  let j = 0;
  let insertedLines = 0;
  let deletedLines = 0;
  let modifiedHunks = 0;

  while (i < n || j < m) {
    if (i < n && j < m && norm(leftLines[i]) === norm(rightLines[j])) {
      const ls = i;
      const rs = j;
      while (i < n && j < m && norm(leftLines[i]) === norm(rightLines[j])) {
        i++;
        j++;
      }
      equalBlocks.push({ leftStart: ls, leftEnd: i, rightStart: rs, rightEnd: j });
    } else {
      const ls = i;
      const rs = j;
      while (
        (i < n || j < m) &&
        !(i < n && j < m && norm(leftLines[i]) === norm(rightLines[j]))
      ) {
        if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) {
          i++;
        } else {
          j++;
        }
      }
      const lLen = i - ls;
      const rLen = j - rs;
      const kind =
        lLen === 0 ? "insert" : rLen === 0 ? "delete" : "modify";
      if (kind === "insert") insertedLines += rLen;
      else if (kind === "delete") deletedLines += lLen;
      else modifiedHunks += 1;

      const leftInline: DiffResult["hunks"][number]["leftInline"] = [];
      const rightInline: DiffResult["hunks"][number]["rightInline"] = [];
      if (
        kind === "modify" &&
        (options.highlightPolicy === "chars" || options.highlightPolicy === "words")
      ) {
        const pairCount = Math.min(lLen, rLen);
        for (let k = 0; k < pairCount; k++) {
          const a = leftLines[ls + k] ?? "";
          const b = rightLines[rs + k] ?? "";
          computeFallbackCharSpans(a, ls + k, b, rs + k, leftInline, rightInline);
        }
        for (let k = pairCount; k < lLen; k++) {
          const len = (leftLines[ls + k] ?? "").length;
          if (len > 0) leftInline.push({ line: ls + k, fromCol: 0, toCol: len });
        }
        for (let k = pairCount; k < rLen; k++) {
          const len = (rightLines[rs + k] ?? "").length;
          if (len > 0) rightInline.push({ line: rs + k, fromCol: 0, toCol: len });
        }
      }

      hunks.push({
        id: hunks.length,
        kind,
        leftStart: ls,
        leftEnd: i,
        rightStart: rs,
        rightEnd: j,
        leftInline,
        rightInline,
      });
    }
  }

  return {
    hunks,
    equalBlocks,
    stats: {
      totalHunks: hunks.length,
      insertedLines,
      deletedLines,
      modifiedHunks,
      leftLineCount: n,
      rightLineCount: m,
    },
  };
}

function computeFallbackCharSpans(
  a: string,
  lineA: number,
  b: string,
  lineB: number,
  leftOut: DiffResult["hunks"][number]["leftInline"],
  rightOut: DiffResult["hunks"][number]["rightInline"]
) {
  if (a === b || a.length > 300 || b.length > 300) return;
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0)
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pushSpan = (
    arr: DiffResult["hunks"][number]["leftInline"],
    line: number,
    col: number
  ) => {
    const last = arr[arr.length - 1];
    if (last && last.line === line && last.toCol === col) {
      last.toCol = col + 1;
    } else {
      arr.push({ line, fromCol: col, toCol: col + 1 });
    }
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) {
      pushSpan(leftOut, lineA, i);
      i++;
    } else {
      pushSpan(rightOut, lineB, j);
      j++;
    }
  }
}

function computeJsFallbackMerge(
  localText: string,
  baseText: string,
  remoteText: string,
  options: DiffOptions
): MergeResult {
  const leftDiff = computeJsFallbackDiff(baseText, localText, options);
  const rightDiff = computeJsFallbackDiff(baseText, remoteText, options);
  const baseLines = baseText === "" ? [] : baseText.split("\n");
  const localLines = localText === "" ? [] : localText.split("\n");
  const remoteLines = remoteText === "" ? [] : remoteText.split("\n");

  const intervals: Array<[number, number]> = [
    ...leftDiff.hunks.map((h): [number, number] => [h.leftStart, h.leftEnd]),
    ...rightDiff.hunks.map((h): [number, number] => [h.leftStart, h.leftEnd]),
  ].sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && (s < last[1] || (s === last[1] && (s === e || last[0] === last[1])))) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const mapRange = (bs: number, be: number, hunks: DiffResult["hunks"]): [number, number] => {
    let delta = 0;
    let ss: number | null = null;
    for (const h of hunks) {
      if (h.leftEnd < bs || (h.leftEnd === bs && h.leftStart < bs)) {
        delta += (h.rightEnd - h.rightStart) - (h.leftEnd - h.leftStart);
        continue;
      }
      if (h.leftStart === bs && h.leftEnd === bs) {
        if (ss === null) ss = h.rightStart;
        delta += h.rightEnd - h.rightStart;
        continue;
      }
      if (h.leftStart > be || (h.leftStart === be && h.leftEnd > be)) break;
      if (ss === null) ss = bs <= h.leftStart ? bs + delta : h.rightStart;
      delta += (h.rightEnd - h.rightStart) - (h.leftEnd - h.leftStart);
    }
    const start = ss ?? bs + delta;
    return [start, Math.max(start, be + delta)];
  };

  const chunks: MergeResult["chunks"] = [];
  let conflicts = 0;
  let leftOnly = 0;
  let rightOnly = 0;
  let bothSame = 0;

  for (const [bs, be] of merged) {
    const [ls, le] = mapRange(bs, be, leftDiff.hunks);
    const [rs, re] = mapRange(bs, be, rightDiff.hunks);
    const bSlice = baseLines.slice(bs, be).join("\n");
    const lSlice = localLines.slice(ls, le).join("\n");
    const rSlice = remoteLines.slice(rs, re).join("\n");
    const lCh = lSlice !== bSlice;
    const rCh = rSlice !== bSlice;
    if (!lCh && !rCh) continue;
    let kind: MergeResult["chunks"][number]["kind"];
    if (lCh && !rCh) {
      kind = "left_only";
      leftOnly++;
    } else if (!lCh && rCh) {
      kind = "right_only";
      rightOnly++;
    } else if (lSlice === rSlice) {
      kind = "both_same";
      bothSame++;
    } else {
      kind = "conflict";
      conflicts++;
    }
    const leftInline: DiffResult["hunks"][number]["leftInline"] = [];
    const baseInline: DiffResult["hunks"][number]["leftInline"] = [];
    const rightInline: DiffResult["hunks"][number]["rightInline"] = [];
    if (options.highlightPolicy === "chars" || options.highlightPolicy === "words") {
      const bLines = baseLines.slice(bs, be);
      const lLines = localLines.slice(ls, le);
      const rLines = remoteLines.slice(rs, re);
      if (bLines.length > 0 && lLines.length > 0 && lCh) {
        const cnt = Math.min(bLines.length, lLines.length);
        for (let k = 0; k < cnt; k++) {
          computeFallbackCharSpans(bLines[k], bs + k, lLines[k], ls + k, baseInline, leftInline);
        }
      }
      if (bLines.length > 0 && rLines.length > 0 && rCh) {
        const cnt = Math.min(bLines.length, rLines.length);
        for (let k = 0; k < cnt; k++) {
          computeFallbackCharSpans(bLines[k], bs + k, rLines[k], rs + k, baseInline, rightInline);
        }
      }
      if (bLines.length === 0 && lLines.length > 0 && rLines.length > 0) {
        const cnt = Math.min(lLines.length, rLines.length);
        for (let k = 0; k < cnt; k++) {
          computeFallbackCharSpans(lLines[k], ls + k, rLines[k], rs + k, leftInline, rightInline);
        }
      }
    }
    chunks.push({
      id: chunks.length,
      kind,
      baseStart: bs,
      baseEnd: be,
      leftStart: ls,
      leftEnd: le,
      rightStart: rs,
      rightEnd: re,
      leftInline,
      baseInline,
      rightInline,
    });
  }

  return {
    chunks,
    stats: {
      totalChunks: chunks.length,
      conflicts,
      leftOnly,
      rightOnly,
      bothSame,
    },
  };
}
