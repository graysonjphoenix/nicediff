import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Columns2,
  Copy,
  FileCode2,
  Files,
  GitBranch,
  GitCommitHorizontal,
  History,
  Loader2,
  Rows2,
  X,
} from "lucide-react";
import {
  computeDiff,
  getCommitDetails,
  getCommitFileDiff,
  getSelectionHistory,
} from "../services/tauri";
import type {
  CommitDetails,
  CommitFileChange,
  CommitFileDiff,
  DiffResult,
  InlineSpan,
  SelectionHistoryEntry,
  SelectionHistoryRequest,
  SelectionHistoryResult,
} from "../types/diff";

export interface SelectionHistoryModalProps {
  request: SelectionHistoryRequest & {
    displayName: string;
    branchLabel?: string | null;
    initialScopeMode?: "selection" | "commit";
  };
  onClose: () => void;
}

function renderInlineHighlightedLine(
  text: string,
  spans: InlineSpan[] | undefined
) {
  if (!spans || spans.length === 0) return text || " ";
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    const from = Math.max(cursor, Math.min(s.fromCol, text.length));
    const to = Math.max(from, Math.min(s.toCol, text.length));
    if (from > cursor) parts.push(text.slice(cursor, from));
    if (to > from) {
      parts.push(
        <span key={i} className="diff-inline-modify">
          {text.slice(from, to)}
        </span>
      );
    }
    cursor = to;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length > 0 ? parts : " ";
}

function parsePatchStartLines(rawPatch: string): {
  leftStart: number;
  rightStart: number;
} {
  const m = rawPatch.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/m);
  if (!m) return { leftStart: 1, rightStart: 1 };
  return {
    leftStart: Math.max(1, Number(m[1]) || 1),
    rightStart: Math.max(1, Number(m[2]) || 1),
  };
}

interface SideRow {
  leftLineNum: number | null;
  rightLineNum: number | null;
  leftText: string | null;
  rightText: string | null;
  leftKind: "equal" | "modify" | "delete" | "empty";
  rightKind: "equal" | "modify" | "insert" | "empty";
  leftSpans?: InlineSpan[];
  rightSpans?: InlineSpan[];
}

interface BuiltSideModel {
  rows: SideRow[];
  hunkRowStarts: number[];
}

function buildSideRows(
  oldText: string,
  newText: string,
  diff: DiffResult,
  leftLineBase = 1,
  rightLineBase = 1
): BuiltSideModel {
  const leftLines = oldText === "" ? [] : oldText.split("\n");
  const rightLines = newText === "" ? [] : newText.split("\n");

  const leftSpanMap = new Map<number, InlineSpan[]>();
  const rightSpanMap = new Map<number, InlineSpan[]>();
  for (const h of diff.hunks) {
    for (const sp of h.leftInline) {
      const list = leftSpanMap.get(sp.line) ?? [];
      list.push(sp);
      leftSpanMap.set(sp.line, list);
    }
    for (const sp of h.rightInline) {
      const list = rightSpanMap.get(sp.line) ?? [];
      list.push(sp);
      rightSpanMap.set(sp.line, list);
    }
  }

  const rows: SideRow[] = [];
  const hunkRowStarts: number[] = [];
  let lCur = 0;
  let rCur = 0;

  for (const h of diff.hunks) {
    while (lCur < h.leftStart && rCur < h.rightStart) {
      rows.push({
        leftLineNum: leftLineBase + lCur,
        rightLineNum: rightLineBase + rCur,
        leftText: leftLines[lCur] ?? "",
        rightText: rightLines[rCur] ?? "",
        leftKind: "equal",
        rightKind: "equal",
      });
      lCur++;
      rCur++;
    }

    hunkRowStarts.push(rows.length);

    const lCount = h.leftEnd - h.leftStart;
    const rCount = h.rightEnd - h.rightStart;
    const maxCount = Math.max(lCount, rCount);
    for (let k = 0; k < maxCount; k++) {
      const hasL = k < lCount;
      const hasR = k < rCount;
      const li = h.leftStart + k;
      const ri = h.rightStart + k;
      rows.push({
        leftLineNum: hasL ? leftLineBase + li : null,
        rightLineNum: hasR ? rightLineBase + ri : null,
        leftText: hasL ? (leftLines[li] ?? "") : null,
        rightText: hasR ? (rightLines[ri] ?? "") : null,
        leftKind: !hasL ? "empty" : h.kind === "delete" ? "delete" : "modify",
        rightKind: !hasR ? "empty" : h.kind === "insert" ? "insert" : "modify",
        leftSpans: hasL ? leftSpanMap.get(li) : undefined,
        rightSpans: hasR ? rightSpanMap.get(ri) : undefined,
      });
    }

    lCur = h.leftEnd;
    rCur = h.rightEnd;
  }

  while (lCur < leftLines.length || rCur < rightLines.length) {
    const hasL = lCur < leftLines.length;
    const hasR = rCur < rightLines.length;
    rows.push({
      leftLineNum: hasL ? leftLineBase + lCur : null,
      rightLineNum: hasR ? rightLineBase + rCur : null,
      leftText: hasL ? leftLines[lCur] : null,
      rightText: hasR ? rightLines[rCur] : null,
      leftKind: hasL ? "equal" : "empty",
      rightKind: hasR ? "equal" : "empty",
    });
    lCur++;
    rCur++;
  }

  return { rows, hunkRowStarts };
}

interface SyncedSideBySideProps {
  leftHeader: string;
  rightHeader: string;
  rows: SideRow[];
  scrollToRow?: { row: number; seq: number } | null;
}

function SyncedSideBySideView({
  leftHeader,
  rightHeader,
  rows,
  scrollToRow,
}: SyncedSideBySideProps) {
  const leftBodyRef = useRef<HTMLDivElement | null>(null);
  const rightBodyRef = useRef<HTMLDivElement | null>(null);
  const programmaticRef = useRef<{
    left: { top: number; left: number; until: number };
    right: { top: number; left: number; until: number };
  }>({
    left: { top: -1, left: -1, until: 0 },
    right: { top: -1, left: -1, until: 0 },
  });

  const handlePaneScroll = useCallback((source: "left" | "right") => {
    const src = source === "left" ? leftBodyRef.current : rightBodyRef.current;
    const dst = source === "left" ? rightBodyRef.current : leftBodyRef.current;
    if (!src || !dst) return;

    const now = performance.now();
    const guard = programmaticRef.current[source];
    if (now < guard.until) {
      const sameTop = guard.top < 0 || Math.abs(src.scrollTop - guard.top) <= 1.5;
      const sameLeft =
        guard.left < 0 || Math.abs(src.scrollLeft - guard.left) <= 1.5;
      if (sameTop && sameLeft) {
        return;
      }
    }

    const dstKey = source === "left" ? "right" : "left";
    const maxDstTop = Math.max(0, dst.scrollHeight - dst.clientHeight);
    const maxDstLeft = Math.max(0, dst.scrollWidth - dst.clientWidth);
    const nextTop = Math.min(src.scrollTop, maxDstTop);
    const nextLeft = Math.min(src.scrollLeft, maxDstLeft);

    const needTop = Math.abs(dst.scrollTop - nextTop) > 0.5;
    const needLeft = Math.abs(dst.scrollLeft - nextLeft) > 0.5;
    if (!needTop && !needLeft) return;

    programmaticRef.current[dstKey] = {
      top: needTop ? nextTop : dst.scrollTop,
      left: needLeft ? nextLeft : dst.scrollLeft,
      until: now + 180,
    };
    if (needTop) dst.scrollTop = nextTop;
    if (needLeft) dst.scrollLeft = nextLeft;
  }, []);

  // Scroll both panes to target row (e.g., auto-jump to first change or Prev/Next)
  useEffect(() => {
    if (!scrollToRow) return;
    const left = leftBodyRef.current;
    const right = rightBodyRef.current;
    if (!left || !right) return;
    const lineEls = left.querySelectorAll<HTMLElement>(".history-sbs-line");
    const targetEl = lineEls[scrollToRow.row];
    const rowTop = targetEl ? targetEl.offsetTop : scrollToRow.row * 20;
    const targetTop =
      rowTop < Math.floor(left.clientHeight * 0.5)
        ? 0
        : Math.max(0, rowTop - Math.floor(left.clientHeight * 0.28));
    const until = performance.now() + 200;
    programmaticRef.current.left = { top: targetTop, left: 0, until };
    programmaticRef.current.right = { top: targetTop, left: 0, until };
    left.scrollTop = targetTop;
    right.scrollTop = targetTop;
    left.scrollLeft = 0;
    right.scrollLeft = 0;
  }, [scrollToRow]);

  return (
    <div className="history-sbs-split">
      {/* Left Pane */}
      <div className="history-sbs-pane left">
        <div className="history-sbs-pane-header" title={leftHeader}>
          {leftHeader}
        </div>
        <div
          ref={leftBodyRef}
          className="history-sbs-pane-body"
          onScroll={() => handlePaneScroll("left")}
        >
          <div className="history-sbs-lines">
            {rows.map((row, i) => (
              <div key={i} className={`history-sbs-line ${row.leftKind}`}>
                <span className="history-sbs-ln">
                  {row.leftLineNum ?? ""}
                </span>
                <span className="history-sbs-code">
                  {row.leftText !== null
                    ? renderInlineHighlightedLine(row.leftText, row.leftSpans)
                    : " "}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Pane */}
      <div className="history-sbs-pane right">
        <div className="history-sbs-pane-header" title={rightHeader}>
          {rightHeader}
        </div>
        <div
          ref={rightBodyRef}
          className="history-sbs-pane-body"
          onScroll={() => handlePaneScroll("right")}
        >
          <div className="history-sbs-lines">
            {rows.map((row, i) => (
              <div key={i} className={`history-sbs-line ${row.rightKind}`}>
                <span className="history-sbs-ln">
                  {row.rightLineNum ?? ""}
                </span>
                <span className="history-sbs-code">
                  {row.rightText !== null
                    ? renderInlineHighlightedLine(row.rightText, row.rightSpans)
                    : " "}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function UnifiedPatchView({ rawPatch }: { rawPatch: string }) {
  return (
    <div className="history-unified-scroll">
      <div className="history-unified-code">
        {rawPatch.split("\n").map((line, i) => {
          let cls = "equal";
          if (line.startsWith("@@")) cls = "hunk-meta";
          else if (
            line.startsWith("diff ") ||
            line.startsWith("index ") ||
            line.startsWith("---") ||
            line.startsWith("+++")
          ) {
            cls = "file-meta";
          } else if (line.startsWith("+")) cls = "insert";
          else if (line.startsWith("-")) cls = "delete";
          return (
            <div key={i} className={`history-patch-line ${cls}`}>
              {line || " "}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function splitFilePath(fullPath: string): { name: string; dir: string } {
  const idx = fullPath.lastIndexOf("/");
  if (idx < 0) return { name: fullPath, dir: "" };
  return {
    name: fullPath.slice(idx + 1),
    dir: fullPath.slice(0, idx),
  };
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
    case "C":
      return "renamed";
    default:
      return "modified";
  }
}

export function SelectionHistoryModal({
  request,
  onClose,
}: SelectionHistoryModalProps) {
  const [limit, setLimit] = useState(request.limit ?? 30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SelectionHistoryResult | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [scopeMode, setScopeMode] = useState<"selection" | "commit">(
    request.initialScopeMode ?? "selection"
  );
  const [diffMode, setDiffMode] = useState<"side-by-side" | "unified">("side-by-side");
  const [commitDiff, setCommitDiff] = useState<DiffResult | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  // Full Commit inspection state
  const commitDetailsCacheRef = useRef<Map<string, CommitDetails>>(new Map());
  const fileDiffCacheRef = useRef<Map<string, CommitFileDiff>>(new Map());

  const [commitDetails, setCommitDetails] = useState<CommitDetails | null>(null);
  const [commitDetailsLoading, setCommitDetailsLoading] = useState(false);
  const [commitDetailsError, setCommitDetailsError] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [activeFileDiff, setActiveFileDiff] = useState<CommitFileDiff | null>(null);
  const [activeFileDiffResult, setActiveFileDiffResult] =
    useState<DiffResult | null>(null);
  const [fileDiffLoading, setFileDiffLoading] = useState(false);
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);
  const [scrollTarget, setScrollTarget] = useState<{
    row: number;
    seq: number;
  } | null>(null);
  const scrollSeqRef = useRef(0);

  const fetchHistory = useCallback(
    async (maxEntries: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await getSelectionHistory({
          filePath: request.filePath,
          repoRoot: request.repoRoot,
          relPath: request.relPath,
          gitRef: request.gitRef,
          startLine: request.startLine,
          endLine: request.endLine,
          limit: maxEntries,
        });
        setResult(res);
        setSelectedIdx((prev) =>
          res.entries.length === 0 ? 0 : Math.min(prev, res.entries.length - 1)
        );
      } catch (err) {
        setError(String(err));
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [
      request.filePath,
      request.repoRoot,
      request.relPath,
      request.gitRef,
      request.startLine,
      request.endLine,
    ]
  );

  useEffect(() => {
    void fetchHistory(limit);
  }, [fetchHistory, limit]);

  const activeEntry: SelectionHistoryEntry | null =
    result && result.entries.length > 0
      ? (result.entries[selectedIdx] ?? result.entries[0])
      : null;

  const repoRoot = result?.repoRoot ?? request.repoRoot ?? null;

  // Compute live char-level diff for selection snippet
  useEffect(() => {
    if (!activeEntry || scopeMode !== "selection") {
      return;
    }
    let cancelled = false;
    computeDiff(activeEntry.oldSnippet, activeEntry.newSnippet, {
      ignorePolicy: "none",
      highlightPolicy: "chars",
      algorithm: "myers",
    })
      .then((res) => {
        if (!cancelled) setCommitDiff(res);
      })
      .catch(() => {
        if (!cancelled) setCommitDiff(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeEntry, scopeMode]);

  // Load full commit details when switching to Full Commit mode or changing commit
  useEffect(() => {
    if (scopeMode !== "commit" || !activeEntry || !repoRoot) {
      return;
    }
    let cancelled = false;
    const hash = activeEntry.hash;
    const cached = commitDetailsCacheRef.current.get(hash);

    const applyDetails = (details: CommitDetails) => {
      setCommitDetails(details);
      setCommitDetailsError(null);
      // Prefer the current file if it is part of this commit, otherwise first file
      const currentRel = result?.relPath;
      const match =
        (currentRel && details.files.find((f) => f.path === currentRel)) ||
        details.files[0] ||
        null;
      setSelectedFilePath(match ? match.path : null);
    };

    if (cached) {
      applyDetails(cached);
      setCommitDetailsLoading(false);
      return;
    }

    setCommitDetailsLoading(true);
    setCommitDetailsError(null);
    getCommitDetails(repoRoot, hash)
      .then((details) => {
        if (cancelled) return;
        commitDetailsCacheRef.current.set(hash, details);
        applyDetails(details);
      })
      .catch((err) => {
        if (!cancelled) {
          setCommitDetails(null);
          setCommitDetailsError(String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setCommitDetailsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [scopeMode, activeEntry, repoRoot, result?.relPath]);

  const selectedCommitFile: CommitFileChange | null = useMemo(() => {
    if (!commitDetails || !selectedFilePath) return null;
    return commitDetails.files.find((f) => f.path === selectedFilePath) ?? null;
  }, [commitDetails, selectedFilePath]);

  // Load full file diff when a file in Full Commit mode is selected
  useEffect(() => {
    if (
      scopeMode !== "commit" ||
      !activeEntry ||
      !repoRoot ||
      !selectedCommitFile
    ) {
      setActiveFileDiff(null);
      setActiveFileDiffResult(null);
      return;
    }
    let cancelled = false;
    const cacheKey = `${activeEntry.hash}:${selectedCommitFile.path}`;

    const runCompute = async (fileDiff: CommitFileDiff) => {
      setActiveFileDiff(fileDiff);
      if (fileDiff.isBinary) {
        setActiveFileDiffResult(null);
        return;
      }
      const diffRes = await computeDiff(fileDiff.oldContent, fileDiff.newContent, {
        ignorePolicy: "none",
        highlightPolicy: "chars",
        algorithm: "myers",
      });
      if (!cancelled) {
        setActiveFileDiffResult(diffRes);
      }
    };

    const cached = fileDiffCacheRef.current.get(cacheKey);
    if (cached) {
      setFileDiffLoading(false);
      void runCompute(cached);
      return () => {
        cancelled = true;
      };
    }

    setFileDiffLoading(true);
    getCommitFileDiff(
      repoRoot,
      activeEntry.hash,
      selectedCommitFile.path,
      selectedCommitFile.oldPath,
      selectedCommitFile.status
    )
      .then(async (fileDiff) => {
        if (cancelled) return;
        fileDiffCacheRef.current.set(cacheKey, fileDiff);
        await runCompute(fileDiff);
      })
      .catch(() => {
        if (!cancelled) {
          setActiveFileDiff(null);
          setActiveFileDiffResult(null);
        }
      })
      .finally(() => {
        if (!cancelled) setFileDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [scopeMode, activeEntry, repoRoot, selectedCommitFile]);

  // Keyboard navigation: Esc closes, Up/Down selects commit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown" && result && result.entries.length > 0) {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(result.entries.length - 1, i + 1));
      } else if (e.key === "ArrowUp" && result && result.entries.length > 0) {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, result]);

  const selectionSideModel = useMemo<BuiltSideModel>(() => {
    if (!activeEntry || !commitDiff) return { rows: [], hunkRowStarts: [] };
    const { leftStart, rightStart } = parsePatchStartLines(activeEntry.rawPatch);
    return buildSideRows(
      activeEntry.oldSnippet,
      activeEntry.newSnippet,
      commitDiff,
      leftStart,
      rightStart
    );
  }, [activeEntry, commitDiff]);

  const fullFileSideModel = useMemo<BuiltSideModel>(() => {
    if (!activeFileDiff || !activeFileDiffResult || activeFileDiff.isBinary) {
      return { rows: [], hunkRowStarts: [] };
    }
    return buildSideRows(
      activeFileDiff.oldContent,
      activeFileDiff.newContent,
      activeFileDiffResult,
      1,
      1
    );
  }, [activeFileDiff, activeFileDiffResult]);

  // Auto-jump to the first changed hunk when switching files in Full Commit mode
  useEffect(() => {
    if (scopeMode !== "commit") return;
    setActiveHunkIdx(0);
    if (fullFileSideModel.hunkRowStarts.length > 0) {
      scrollSeqRef.current += 1;
      setScrollTarget({
        row: fullFileSideModel.hunkRowStarts[0],
        seq: scrollSeqRef.current,
      });
    } else {
      scrollSeqRef.current += 1;
      setScrollTarget({ row: 0, seq: scrollSeqRef.current });
    }
  }, [scopeMode, activeFileDiff?.path, fullFileSideModel.hunkRowStarts]);

  const jumpCommitHunk = useCallback(
    (delta: number) => {
      const starts = fullFileSideModel.hunkRowStarts;
      if (starts.length === 0) return;
      const nextIdx = (activeHunkIdx + delta + starts.length) % starts.length;
      setActiveHunkIdx(nextIdx);
      scrollSeqRef.current += 1;
      setScrollTarget({ row: starts[nextIdx], seq: scrollSeqRef.current });
    },
    [activeHunkIdx, fullFileSideModel.hunkRowStarts]
  );

  const lineLabel =
    request.startLine === request.endLine
      ? `L${request.startLine}`
      : `L${request.startLine}–L${request.endLine}`;

  const copyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1500);
    } catch {
      // ignore
    }
  };

  const cachedFileCount = activeEntry
    ? commitDetailsCacheRef.current.get(activeEntry.hash)?.files.length
    : undefined;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`history-modal ${scopeMode === "commit" ? "full-commit" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="history-modal-header">
          <div className="history-title-group">
            <History size={16} color="var(--text-accent)" />
            <h3>History for Selection</h3>
            <span className="history-meta-pill">
              {request.displayName} · {lineLabel}
            </span>
            {(request.branchLabel || result?.gitRef) && (
              <span className="branch-pill">
                <GitBranch size={10} />
                {request.branchLabel || result?.gitRef}
              </span>
            )}
          </div>
          <button
            type="button"
            className="tb-btn icon-only"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        {loading && !result ? (
          <div className="history-empty-state">
            <Loader2 size={20} className="spin" />
            <span>Loading Git history for {lineLabel}...</span>
          </div>
        ) : error ? (
          <div className="history-empty-state">
            <p className="history-error-msg">{error}</p>
          </div>
        ) : !result || result.entries.length === 0 ? (
          <div className="history-empty-state">
            <span>No commits found for {lineLabel}.</span>
          </div>
        ) : (
          <div className="history-split">
            {/* Top: Commit Table */}
            <div
              className={`history-list-pane ${
                scopeMode === "commit" ? "compact" : ""
              }`}
            >
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Commit Message</th>
                    <th style={{ width: 150 }}>Author</th>
                    <th style={{ width: 140 }}>Date</th>
                    <th style={{ width: 88 }}>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {result.entries.map((entry, idx) => (
                    <tr
                      key={entry.hash}
                      className={idx === selectedIdx ? "selected" : ""}
                      onClick={() => setSelectedIdx(idx)}
                      onDoubleClick={() => {
                        setSelectedIdx(idx);
                        setScopeMode("commit");
                      }}
                      title="Click to inspect · Double-click to view full commit"
                    >
                      <td className="history-subject-cell" title={entry.subject}>
                        <GitCommitHorizontal
                          size={13}
                          style={{ flexShrink: 0, opacity: 0.65 }}
                        />
                        <span>{entry.subject}</span>
                      </td>
                      <td className="history-muted-cell">{entry.author}</td>
                      <td
                        className="history-muted-cell"
                        title={entry.relativeDate}
                      >
                        {entry.dateIso}
                      </td>
                      <td className="history-hash-cell">{entry.shortHash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {result.hasMore && (
                <div className="history-load-more">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={loading}
                    onClick={() => setLimit((n) => n + 30)}
                  >
                    {loading ? "Loading..." : "Load More Commits"}
                  </button>
                </div>
              )}
            </div>

            {/* Bottom: Commit Details + Selection / Full Commit Diff Viewer */}
            {activeEntry && (
              <div className="history-diff-pane">
                <div className="history-commit-bar">
                  <div className="history-commit-summary">
                    <strong>{activeEntry.subject}</strong>
                    <span className="history-commit-sub">
                      {activeEntry.author}
                      {scopeMode === "commit" && commitDetails?.authorEmail
                        ? ` <${commitDetails.authorEmail}>`
                        : ""}{" "}
                      · {activeEntry.dateIso} ({activeEntry.relativeDate})
                    </span>
                  </div>

                  <div className="history-commit-controls">
                    <button
                      type="button"
                      className="mini-btn"
                      title={`Copy full hash: ${activeEntry.hash}`}
                      onClick={() => void copyHash(activeEntry.hash)}
                    >
                      {copiedHash ? <Check size={12} /> : <Copy size={12} />}
                      {copiedHash ? "Copied" : activeEntry.shortHash}
                    </button>

                    {/* Selection vs Full Commit switcher */}
                    <div className="segmented">
                      <button
                        type="button"
                        className={scopeMode === "selection" ? "active" : ""}
                        title="Show changes only for the selected lines"
                        onClick={() => setScopeMode("selection")}
                      >
                        <FileCode2 size={12} />
                        Selection
                      </button>
                      <button
                        type="button"
                        className={scopeMode === "commit" ? "active" : ""}
                        title="Inspect all changed files in this commit"
                        onClick={() => setScopeMode("commit")}
                      >
                        <Files size={12} />
                        Full Commit
                        {typeof cachedFileCount === "number"
                          ? ` (${cachedFileCount})`
                          : ""}
                      </button>
                    </div>

                    {/* Side-by-Side vs Unified switcher */}
                    <div className="segmented">
                      <button
                        type="button"
                        className={diffMode === "side-by-side" ? "active" : ""}
                        onClick={() => setDiffMode("side-by-side")}
                      >
                        <Columns2 size={12} />
                        Side-by-Side
                      </button>
                      <button
                        type="button"
                        className={diffMode === "unified" ? "active" : ""}
                        onClick={() => setDiffMode("unified")}
                      >
                        <Rows2 size={12} />
                        Unified
                      </button>
                    </div>
                  </div>
                </div>

                {activeEntry.body && (
                  <div className="history-commit-body">{activeEntry.body}</div>
                )}

                {scopeMode === "selection" ? (
                  <div className="history-diff-body">
                    {diffMode === "side-by-side" ? (
                      <SyncedSideBySideView
                        leftHeader="Before Commit"
                        rightHeader={`After Commit (${activeEntry.shortHash})`}
                        rows={selectionSideModel.rows}
                      />
                    ) : (
                      <UnifiedPatchView rawPatch={activeEntry.rawPatch} />
                    )}
                  </div>
                ) : (
                  <div className="history-full-commit-split">
                    {/* Left: Affected Files List */}
                    <div className="history-files-sidebar">
                      <div className="history-files-header">
                        <span>
                          Changed Files
                          {commitDetails ? ` (${commitDetails.files.length})` : ""}
                        </span>
                      </div>
                      {commitDetailsLoading ? (
                        <div className="history-sidebar-empty">
                          <Loader2 size={15} className="spin" />
                          <span>Loading commit files...</span>
                        </div>
                      ) : commitDetailsError ? (
                        <div className="history-sidebar-empty">
                          <span className="history-error-msg">
                            {commitDetailsError}
                          </span>
                        </div>
                      ) : !commitDetails || commitDetails.files.length === 0 ? (
                        <div className="history-sidebar-empty">
                          <span>No file changes in this commit.</span>
                        </div>
                      ) : (
                        <div className="history-files-list">
                          {commitDetails.files.map((file) => {
                            const { name, dir } = splitFilePath(file.path);
                            const isSelected = file.path === selectedFilePath;
                            const isCurrent = file.path === result.relPath;
                            return (
                              <button
                                key={file.path}
                                type="button"
                                className={`history-file-item ${
                                  isSelected ? "selected" : ""
                                }`}
                                title={
                                  file.oldPath
                                    ? `${file.oldPath} → ${file.path}`
                                    : file.path
                                }
                                onClick={() => setSelectedFilePath(file.path)}
                              >
                                <span
                                  className={`history-status-badge ${statusBadgeClass(
                                    file.status
                                  )}`}
                                >
                                  {file.status}
                                </span>
                                <span className="history-file-meta">
                                  <span className="history-file-name">
                                    {name}
                                    {isCurrent && (
                                      <span className="history-current-tag">
                                        current
                                      </span>
                                    )}
                                  </span>
                                  {dir && (
                                    <span className="history-file-dir">
                                      {dir}
                                    </span>
                                  )}
                                </span>
                                <span className="history-file-stats">
                                  {file.isBinary ? (
                                    <span className="stat-bin">BIN</span>
                                  ) : (
                                    <>
                                      {file.additions !== null &&
                                        file.additions > 0 && (
                                          <span className="stat-add">
                                            +{file.additions}
                                          </span>
                                        )}
                                      {file.deletions !== null &&
                                        file.deletions > 0 && (
                                          <span className="stat-del">
                                            -{file.deletions}
                                          </span>
                                        )}
                                    </>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Right: Selected File Full Diff */}
                    <div className="history-commit-file-pane">
                      {selectedCommitFile && (
                        <div className="history-file-toolbar">
                          <span
                            className="history-file-toolbar-path"
                            title={selectedCommitFile.path}
                          >
                            {selectedCommitFile.oldPath
                              ? `${selectedCommitFile.oldPath} → ${selectedCommitFile.path}`
                              : selectedCommitFile.path}
                          </span>
                          {diffMode === "side-by-side" &&
                            fullFileSideModel.hunkRowStarts.length > 0 && (
                              <div className="history-hunk-nav">
                                <span className="history-hunk-counter">
                                  {Math.min(
                                    activeHunkIdx + 1,
                                    fullFileSideModel.hunkRowStarts.length
                                  )}{" "}
                                  / {fullFileSideModel.hunkRowStarts.length}
                                </span>
                                <button
                                  type="button"
                                  className="mini-btn icon-only"
                                  title="Previous Change"
                                  disabled={
                                    fullFileSideModel.hunkRowStarts.length <= 1
                                  }
                                  onClick={() => jumpCommitHunk(-1)}
                                >
                                  <ArrowUp size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="mini-btn icon-only"
                                  title="Next Change"
                                  disabled={
                                    fullFileSideModel.hunkRowStarts.length <= 1
                                  }
                                  onClick={() => jumpCommitHunk(1)}
                                >
                                  <ArrowDown size={12} />
                                </button>
                              </div>
                            )}
                        </div>
                      )}

                      <div className="history-diff-body">
                        {fileDiffLoading ? (
                          <div className="history-empty-state">
                            <Loader2 size={18} className="spin" />
                            <span>Loading file diff...</span>
                          </div>
                        ) : !activeFileDiff ? (
                          <div className="history-empty-state">
                            <span>Select a file on the left to inspect its diff.</span>
                          </div>
                        ) : activeFileDiff.isBinary ? (
                          <div className="history-empty-state">
                            <span>{activeFileDiff.rawPatch}</span>
                          </div>
                        ) : diffMode === "side-by-side" ? (
                          <SyncedSideBySideView
                            leftHeader={
                              activeFileDiff.status === "A"
                                ? "Before Commit (New File)"
                                : `Before Commit (${activeEntry.shortHash}^)`
                            }
                            rightHeader={
                              activeFileDiff.status === "D"
                                ? `After Commit (Deleted in ${activeEntry.shortHash})`
                                : `After Commit (${activeEntry.shortHash})`
                            }
                            rows={fullFileSideModel.rows}
                            scrollToRow={scrollTarget}
                          />
                        ) : (
                          <UnifiedPatchView rawPatch={activeFileDiff.rawPatch} />
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
