import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  DiffOptions,
  DiffResult,
  FilePayload,
  LaunchContext,
  MergeResult,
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
