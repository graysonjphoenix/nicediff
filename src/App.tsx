import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  computeDiff,
  computeMerge,
  exitApp,
  getGitFileAtRef,
  getLaunchContext,
  isTauriRuntime,
  pickFileDialog,
  readFile,
  saveFile,
} from "./services/tauri";
import type {
  DiffHunk,
  DiffOptions,
  DiffResult,
  MergeChunk,
  PaneFileState,
  ThemeMode,
  ViewMode,
} from "./types/diff";
import {
  buildCodeFontStack,
  loadUserPrefs,
  saveUserPrefs,
  type FontSettings,
} from "./utils/prefs";
import { Toolbar } from "./components/Toolbar";
import { DiffWorkspace } from "./components/DiffWorkspace";
import { MergeWorkspace } from "./components/MergeWorkspace";
import {
  FileHistoryWorkspace,
  type HistoryWorkspaceTab,
} from "./components/FileHistoryWorkspace";
import { EmptyWelcome } from "./components/EmptyWelcome";
import { GitSetupModal } from "./components/GitSetupModal";
import {
  SelectionHistoryModal,
  type CompareCommitPayload,
  type SelectionHistoryModalProps,
} from "./components/SelectionHistoryModal";

const EMPTY_DIFF: DiffResult = {
  hunks: [],
  equalBlocks: [],
  stats: {
    totalHunks: 0,
    insertedLines: 0,
    deletedLines: 0,
    modifiedHunks: 0,
    leftLineCount: 0,
    rightLineCount: 0,
  },
};

function makePane(
  title: string,
  content = "",
  readonly = true
): PaneFileState {
  return {
    path: null,
    title,
    content,
    savedContent: content,
    encoding: "UTF-8",
    lineEnding: "LF",
    isBinary: false,
    readonly,
    mtimeMs: null,
  };
}

const DEMO_LEFT = `import { Scheduler, TaskOptions } from "./scheduler";
import { MetricsCollector } from "./metrics";

export interface SyncTaskConfig {
  name: string;
  retryIntervalMs: number;
  maxRetries: number;
  highlightMode: "words" | "chars";
}

export function createSyncConfig(): SyncTaskConfig {
  return {
    name: "同步节点监控状态",
    retryIntervalMs: 3000,
    maxRetries: 3,
    highlightMode: "words",
  };
}

export class DiffTaskRunner {
  private readonly scheduler: Scheduler;
  private readonly metrics: MetricsCollector;

  constructor(config: SyncTaskConfig) {
    this.scheduler = new Scheduler("myers", config.retryIntervalMs);
    this.metrics = new MetricsCollector(config.name);
  }

  public runTask(leftText: string, rightText: string): string {
    const summary = \`old_\${leftText.length}:\${rightText.length}\`;
    if (!leftText && !rightText) {
      return "empty";
    }
    return summary;
  }

  public legacyCleanup(): void {
    this.metrics.flush("legacy-buffer");
    this.scheduler.stopAll();
  }
}
`;

const DEMO_RIGHT = `import { Scheduler, TaskOptions } from "./scheduler";
import { MetricsCollector } from "./metrics";

export interface SyncTaskConfig {
  name: string;
  backoffIntervalMs: number;
  maxRetries: number;
  highlightMode: "chars" | "lines";
}

export function createSyncConfig(): SyncTaskConfig {
  return {
    name: "同步集群健康状态",
    backoffIntervalMs: 5000,
    maxRetries: 5,
    highlightMode: "chars",
  };
}

// Multi-line inserted helper block
// Smooth curved green Bezier ribbon, no hatched voids
export function validateOptions(opts: TaskOptions): boolean {
  if (opts.timeoutMs <= 0) {
    return false;
  }
  return opts.concurrency >= 1 && opts.concurrency <= 16;
}

export class DiffTaskRunner {
  private readonly scheduler: Scheduler;
  private readonly metrics: MetricsCollector;

  constructor(config: SyncTaskConfig) {
    this.scheduler = new Scheduler("patience", config.backoffIntervalMs);
    this.metrics = new MetricsCollector(config.name);
  }

  public runTask(leftText: string, rightText: string): string {
    const summary = \`new_\${leftText.length}:\${rightText.length}\`;
    if (!leftText && !rightText) {
      return "empty";
    }
    return summary;
  }
}
`;

const MERGE_DEMO_BASE = `export interface ServerConfig {
  host: string;
  port: number;
  timeoutMs: number;
  logLevel: "info" | "debug";
}

export function createConfig(): ServerConfig {
  return {
    host: "127.0.0.1",
    port: 8080,
    timeoutMs: 3000,
    logLevel: "info",
  };
}

export function formatEndpoint(cfg: ServerConfig): string {
  return \`\${cfg.host}:\${cfg.port}\`;
}

export function startServer(cfg: ServerConfig): string {
  return \`Listening on \${formatEndpoint(cfg)}\`;
}
`;

const MERGE_DEMO_LOCAL = `export interface ServerConfig {
  host: string;
  port: number;
  timeoutMs: number;
  maxConnections: number;
  logLevel: "info" | "debug";
}

export function createConfig(): ServerConfig {
  return {
    host: "0.0.0.0",
    port: 9000,
    timeoutMs: 5000,
    maxConnections: 256,
    logLevel: "debug",
  };
}

export function formatEndpoint(cfg: ServerConfig): string {
  return \`\${cfg.host}:\${cfg.port}\`;
}

export function startServer(cfg: ServerConfig): string {
  return \`[Local] Listening on \${formatEndpoint(cfg)}\`;
}
`;

const MERGE_DEMO_REMOTE = `export interface ServerConfig {
  host: string;
  port: number;
  timeoutMs: number;
  logLevel: "info" | "debug";
}

export function createConfig(): ServerConfig {
  return {
    host: "127.0.0.1",
    port: 8443,
    timeoutMs: 5000,
    logLevel: "info",
  };
}

export function formatEndpoint(cfg: ServerConfig): string {
  return \`https://\${cfg.host}:\${cfg.port}\`;
}

export function startServer(cfg: ServerConfig): string {
  return \`[Remote] Listening on \${formatEndpoint(cfg)}\`;
}
`;

interface MergeSessionState {
  localFile: PaneFileState;
  remoteFile: PaneFileState;
  baseContent: string;
  outputPath: string | null;
  outputEncoding: string;
  outputLineEnding: string;
  chunks: MergeChunk[];
  invokedFromCli: boolean;
}

export function App() {
  const initialPrefs = useRef(loadUserPrefs()).current;

  const [screen, setScreen] = useState<"welcome" | "diff" | "merge" | "history">(
    "welcome"
  );
  const [historyFile, setHistoryFile] = useState<PaneFileState | null>(null);
  const [historyInitOpts, setHistoryInitOpts] = useState<{
    tab: HistoryWorkspaceTab;
    startLine: number;
    endLine: number;
    searchQuery: string;
  }>({ tab: "file", startLine: 1, endLine: 1, searchQuery: "" });
  const [theme, setTheme] = useState<ThemeMode>(initialPrefs.theme);
  const [viewMode, setViewMode] = useState<ViewMode>(initialPrefs.viewMode);
  const [syncScroll, setSyncScroll] = useState(initialPrefs.syncScroll);
  const [collapseUnchanged, setCollapseUnchanged] = useState(
    initialPrefs.collapseUnchanged
  );
  const [wordWrap, setWordWrap] = useState(initialPrefs.wordWrap);
  const [fontSettings, setFontSettings] = useState<FontSettings>({
    fontFamily: initialPrefs.fontFamily,
    fontSize: initialPrefs.fontSize,
    fontLigatures: initialPrefs.fontLigatures,
  });
  const [showGitModal, setShowGitModal] = useState(false);
  const [historyReq, setHistoryReq] = useState<
    SelectionHistoryModalProps["request"] | null
  >(null);
  const [toast, setToast] = useState<string | null>(null);

  const [options, setOptions] = useState<DiffOptions>({
    ignorePolicy: initialPrefs.ignorePolicy,
    highlightPolicy: initialPrefs.highlightPolicy,
    algorithm: initialPrefs.algorithm,
  });

  // Persist viewer preferences across multi-file git difftool / git mergetool launches
  useEffect(() => {
    saveUserPrefs({
      theme,
      viewMode,
      ignorePolicy: options.ignorePolicy,
      highlightPolicy: options.highlightPolicy,
      algorithm: options.algorithm,
      syncScroll,
      collapseUnchanged,
      wordWrap,
      fontFamily: fontSettings.fontFamily,
      fontSize: fontSettings.fontSize,
      fontLigatures: fontSettings.fontLigatures,
    });
  }, [
    theme,
    viewMode,
    options.ignorePolicy,
    options.highlightPolicy,
    options.algorithm,
    syncScroll,
    collapseUnchanged,
    wordWrap,
    fontSettings,
  ]);

  // Apply editor typography CSS variables and notify CodeMirror panes to re-measure
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--code-font-family",
      buildCodeFontStack(fontSettings.fontFamily)
    );
    root.style.setProperty("--code-font-size", `${fontSettings.fontSize}px`);
    root.style.setProperty(
      "--code-font-ligatures",
      fontSettings.fontLigatures ? "normal" : "none"
    );
    window.dispatchEvent(new CustomEvent("nice-diff:font-changed"));
  }, [fontSettings]);

  const [leftFile, setLeftFile] = useState<PaneFileState>(() =>
    makePane("Left", "", true)
  );
  const [rightFile, setRightFile] = useState<PaneFileState>(() =>
    makePane("Right", "", true)
  );

  const [mergeSession, setMergeSession] = useState<MergeSessionState | null>(null);

  const [welcomeLeftPath, setWelcomeLeftPath] = useState<string | null>(null);
  const [welcomeRightPath, setWelcomeRightPath] = useState<string | null>(null);

  const [diffResult, setDiffResult] = useState<DiffResult>(EMPTY_DIFF);
  const [activeHunkId, setActiveHunkId] = useState<number | null>(null);

  const diffSeqRef = useRef(0);
  const jumpHandlerRef = useRef<((hunk: DiffHunk) => void) | null>(null);
  const pendingAutoJumpRef = useRef(false);
  const latestDiffRef = useRef<DiffResult>(EMPTY_DIFF);
  const toastTimerRef = useRef<number>(0);

  latestDiffRef.current = diffResult;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const scheduleAutoJump = useCallback((firstHunk: DiffHunk) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        jumpHandlerRef.current?.(firstHunk);
      });
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const loadPathIntoPane = useCallback(
    async (
      side: "left" | "right",
      path: string,
      customTitle?: string | null,
      branchLabel?: string | null,
      displayPath?: string | null,
      revealPath?: string | null,
      repoRoot?: string | null,
      gitRef?: string | null
    ) => {
      try {
        const payload = await readFile(path);
        const cleanName = displayPath
          ? displayPath.split(/[\\/]/).pop() || payload.name
          : payload.name;
        const state: PaneFileState = {
          path: payload.path,
          displayPath: displayPath ?? null,
          revealPath: revealPath ?? payload.path,
          repoRoot: repoRoot ?? null,
          gitRef: gitRef ?? null,
          branchLabel: branchLabel ?? null,
          title: customTitle || cleanName,
          content: payload.isBinary
            ? `[Binary file: ${payload.sizeBytes} bytes — cannot display as text]`
            : payload.content,
          savedContent: payload.isBinary
            ? `[Binary file: ${payload.sizeBytes} bytes — cannot display as text]`
            : payload.content,
          encoding: payload.encoding,
          lineEnding: payload.lineEnding,
          isBinary: payload.isBinary,
          readonly: true,
          mtimeMs: payload.mtimeMs,
        };
        pendingAutoJumpRef.current = true;
        if (side === "left") {
          setLeftFile(state);
          setWelcomeLeftPath(path);
        } else {
          setRightFile(state);
          setWelcomeRightPath(path);
        }
      } catch (err) {
        showToast(`Failed to read file: ${String(err)}`);
      }
    },
    [showToast]
  );

  // Initialize from CLI LaunchContext on boot (supports both 2-way diff and 3-way merge)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const ctx = await getLaunchContext();
        if (!active) return;

        if (ctx.mode === "three_way" && ctx.leftPath && ctx.rightPath) {
          const [localPayload, remotePayload, basePayload, outPayload] =
            await Promise.all([
              readFile(ctx.leftPath),
              readFile(ctx.rightPath),
              ctx.basePath ? readFile(ctx.basePath) : Promise.resolve(null),
              ctx.outputPath ? readFile(ctx.outputPath) : Promise.resolve(null),
            ]);
          if (!active) return;

          const baseContent = basePayload?.exists ? basePayload.content : "";
          const mergeRes = await computeMerge(
            localPayload.content,
            baseContent,
            remotePayload.content,
            {
              ignorePolicy: initialPrefs.ignorePolicy,
              highlightPolicy: initialPrefs.highlightPolicy,
              algorithm: initialPrefs.algorithm,
            }
          );
          if (!active) return;

          const cleanFileName =
            ctx.leftDisplayPath?.split(/[\\/]/).pop() ||
            ctx.outputPath?.split(/[\\/]/).pop() ||
            localPayload.name;

          setMergeSession({
            localFile: {
              path: localPayload.path,
              displayPath: ctx.leftDisplayPath,
              revealPath: ctx.leftRevealPath ?? ctx.outputPath,
              repoRoot: ctx.repoRoot,
              gitRef: ctx.leftGitRef ?? "HEAD",
              branchLabel: ctx.leftBranch,
              title: ctx.titleLeft || cleanFileName,
              content: localPayload.content,
              savedContent: localPayload.content,
              encoding: localPayload.encoding,
              lineEnding: localPayload.lineEnding,
              isBinary: localPayload.isBinary,
              readonly: true,
              mtimeMs: localPayload.mtimeMs,
            },
            remoteFile: {
              path: remotePayload.path,
              displayPath: ctx.rightDisplayPath,
              revealPath: ctx.rightRevealPath ?? ctx.outputPath,
              repoRoot: ctx.repoRoot,
              gitRef: ctx.rightGitRef ?? "MERGE_HEAD",
              branchLabel: ctx.rightBranch,
              title: ctx.titleRight || cleanFileName,
              content: remotePayload.content,
              savedContent: remotePayload.content,
              encoding: remotePayload.encoding,
              lineEnding: remotePayload.lineEnding,
              isBinary: remotePayload.isBinary,
              readonly: true,
              mtimeMs: remotePayload.mtimeMs,
            },
            baseContent,
            outputPath: ctx.outputPath,
            outputEncoding:
              outPayload?.encoding || localPayload.encoding || "UTF-8",
            outputLineEnding:
              outPayload?.lineEnding || localPayload.lineEnding || "LF",
            chunks: mergeRes.chunks,
            invokedFromCli: ctx.invokedFromCli,
          });
          setScreen("merge");
          return;
        }

        if (ctx.mode === "history" && ctx.leftPath) {
          const payload = await readFile(ctx.leftPath);
          const cleanName = ctx.leftDisplayPath
            ? ctx.leftDisplayPath.split(/[\\/]/).pop() || payload.name
            : payload.name;
          const fileState: PaneFileState = {
            path: payload.path,
            displayPath: ctx.leftDisplayPath ?? null,
            revealPath: ctx.leftRevealPath ?? payload.path,
            repoRoot: ctx.repoRoot ?? null,
            gitRef: ctx.leftGitRef ?? "HEAD",
            branchLabel: ctx.leftBranch ?? null,
            title: cleanName,
            content: payload.isBinary
              ? `[Binary file: ${payload.sizeBytes} bytes — cannot display as text]`
              : payload.content,
            savedContent: payload.content,
            encoding: payload.encoding,
            lineEnding: payload.lineEnding,
            isBinary: payload.isBinary,
            readonly: true,
            mtimeMs: payload.mtimeMs,
          };
          if (!active) return;
          setHistoryFile(fileState);
          if (ctx.historySearchQuery) {
            setHistoryInitOpts({
              tab: "search",
              startLine: ctx.historyStartLine ?? 1,
              endLine: ctx.historyEndLine ?? ctx.historyStartLine ?? 1,
              searchQuery: ctx.historySearchQuery,
            });
          } else if (ctx.historyStartLine) {
            setHistoryInitOpts({
              tab: "lines",
              startLine: ctx.historyStartLine,
              endLine: ctx.historyEndLine ?? ctx.historyStartLine,
              searchQuery: "",
            });
          } else {
            setHistoryInitOpts({
              tab: "file",
              startLine: 1,
              endLine: 1,
              searchQuery: "",
            });
          }
          setScreen("history");
          return;
        }

        if (ctx.mode === "two_way") {
          pendingAutoJumpRef.current = true;
          if (ctx.leftPath) {
            await loadPathIntoPane(
              "left",
              ctx.leftPath,
              ctx.titleLeft,
              ctx.leftBranch,
              ctx.leftDisplayPath,
              ctx.leftRevealPath,
              ctx.repoRoot,
              ctx.leftGitRef
            );
          }
          if (ctx.rightPath) {
            await loadPathIntoPane(
              "right",
              ctx.rightPath,
              ctx.titleRight,
              ctx.rightBranch,
              ctx.rightDisplayPath,
              ctx.rightRevealPath,
              ctx.repoRoot,
              ctx.rightGitRef
            );
          }
          setScreen("diff");
        }
      } catch (err) {
        showToast(`Launch error: ${String(err)}`);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadPathIntoPane, showToast]);

  // Native Tauri file drag-and-drop onto Left / Right halves (2-way diff)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const paths = event.payload.paths;
        if (!paths || paths.length === 0) return;

        pendingAutoJumpRef.current = true;
        if (paths.length >= 2) {
          Promise.all([
            loadPathIntoPane("left", paths[0]),
            loadPathIntoPane("right", paths[1]),
          ]).then(() => setScreen("diff"));
          return;
        }

        // Single file dropped on Welcome or History screen -> open in File Code History mode
        const dropX = event.payload.position.x;
        setScreen((cur) => {
          if (cur === "welcome" || cur === "history") {
            void readFile(paths[0])
              .then((payload) => {
                setHistoryFile({
                  path: payload.path,
                  displayPath: null,
                  revealPath: payload.path,
                  repoRoot: null,
                  gitRef: "HEAD",
                  branchLabel: null,
                  title: payload.name,
                  content: payload.isBinary
                    ? `[Binary file: ${payload.sizeBytes} bytes — cannot display as text]`
                    : payload.content,
                  savedContent: payload.content,
                  encoding: payload.encoding,
                  lineEnding: payload.lineEnding,
                  isBinary: payload.isBinary,
                  readonly: true,
                  mtimeMs: payload.mtimeMs,
                });
                setHistoryInitOpts({
                  tab: "file",
                  startLine: 1,
                  endLine: 1,
                  searchQuery: "",
                });
                setScreen("history");
              })
              .catch((err) => showToast(`Failed to open file: ${String(err)}`));
            return cur;
          }
          const logicalX = dropX / (window.devicePixelRatio || 1);
          const side: "left" | "right" =
            logicalX < window.innerWidth / 2 ? "left" : "right";
          void loadPathIntoPane(side, paths[0]);
          return cur;
        });
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, [loadPathIntoPane]);

  // Update window document title
  useEffect(() => {
    if (screen === "merge" && mergeSession) {
      const target =
        mergeSession.outputPath?.split(/[\\/]/).pop() ?? "3-Way Merge";
      document.title = `Merge: ${target} — Nice Diff`;
    } else if (screen === "history" && historyFile) {
      document.title = `History: ${historyFile.title} — Nice Diff`;
    } else if (screen === "diff") {
      document.title = `${leftFile.title} ⇄ ${rightFile.title} — Nice Diff`;
    } else {
      document.title = "Nice Diff";
    }
  }, [screen, leftFile.title, rightFile.title, mergeSession, historyFile]);

  // Recompute 2-way diff via Rust backend
  useEffect(() => {
    if (screen !== "diff") return;
    const seq = ++diffSeqRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await computeDiff(leftFile.content, rightFile.content, options);
        if (seq !== diffSeqRef.current) return;
        setDiffResult(res);

        if (res.hunks.length === 0) {
          setActiveHunkId(null);
          pendingAutoJumpRef.current = false;
          return;
        }

        const shouldJumpFirst = pendingAutoJumpRef.current;
        if (shouldJumpFirst) {
          setActiveHunkId(res.hunks[0].id);
          if (jumpHandlerRef.current) {
            pendingAutoJumpRef.current = false;
            scheduleAutoJump(res.hunks[0]);
          }
        } else {
          setActiveHunkId((prev) => {
            if (prev !== null && prev < res.hunks.length) return prev;
            return res.hunks[0].id;
          });
        }
      } catch (err) {
        if (seq === diffSeqRef.current) {
          showToast(`Diff error: ${String(err)}`);
        }
      }
    }, 35);
    return () => window.clearTimeout(timer);
  }, [screen, leftFile.content, rightFile.content, options, showToast, scheduleAutoJump]);

  const activeHunkIndex =
    activeHunkId === null
      ? -1
      : diffResult.hunks.findIndex((h) => h.id === activeHunkId);

  const navigateHunk = useCallback(
    (delta: 1 | -1) => {
      const hunks = diffResult.hunks;
      if (hunks.length <= 1) return;
      const curIdx =
        activeHunkId === null
          ? -1
          : hunks.findIndex((h) => h.id === activeHunkId);
      const nextIdx =
        curIdx === -1
          ? delta > 0
            ? 0
            : hunks.length - 1
          : (curIdx + delta + hunks.length) % hunks.length;
      const target = hunks[nextIdx];
      setActiveHunkId(target.id);
      jumpHandlerRef.current?.(target);
    },
    [diffResult.hunks, activeHunkId]
  );

  // IDEA Keyboard shortcuts for 2-way diff
  useEffect(() => {
    if (screen !== "diff") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F7" && !e.shiftKey) {
        e.preventDefault();
        navigateHunk(1);
      } else if (e.key === "F7" && e.shiftKey) {
        e.preventDefault();
        navigateHunk(-1);
      } else if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        navigateHunk(1);
      } else if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        navigateHunk(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [screen, navigateHunk]);

  const handlePickFile = useCallback(
    async (side: "left" | "right", openDiffImmediately = false) => {
      const picked = await pickFileDialog(
        side === "left" ? "Select Left File" : "Select Right File"
      );
      if (!picked) return;
      await loadPathIntoPane(side, picked);
      if (openDiffImmediately) setScreen("diff");
    },
    [loadPathIntoPane]
  );

  const handleSwapSides = useCallback(() => {
    pendingAutoJumpRef.current = true;
    setLeftFile(rightFile);
    setRightFile(leftFile);
  }, [leftFile, rightFile]);

  const handleReloadFiles = useCallback(async () => {
    pendingAutoJumpRef.current = true;
    if (leftFile.path) {
      await loadPathIntoPane(
        "left",
        leftFile.path,
        leftFile.title,
        leftFile.branchLabel,
        leftFile.displayPath,
        leftFile.revealPath,
        leftFile.repoRoot,
        leftFile.gitRef
      );
    }
    if (rightFile.path) {
      await loadPathIntoPane(
        "right",
        rightFile.path,
        rightFile.title,
        rightFile.branchLabel,
        rightFile.displayPath,
        rightFile.revealPath,
        rightFile.repoRoot,
        rightFile.gitRef
      );
    }
    showToast("Reloaded from disk");
  }, [
    leftFile.path,
    leftFile.title,
    leftFile.branchLabel,
    leftFile.displayPath,
    leftFile.revealPath,
    leftFile.repoRoot,
    leftFile.gitRef,
    rightFile.path,
    rightFile.title,
    rightFile.branchLabel,
    rightFile.displayPath,
    rightFile.revealPath,
    rightFile.repoRoot,
    rightFile.gitRef,
    loadPathIntoPane,
    showToast,
  ]);

  const handleLoadDemo = useCallback(() => {
    pendingAutoJumpRef.current = true;
    setLeftFile({
      ...makePane("task_runner.ts", DEMO_LEFT, true),
      branchLabel: "main (HEAD)",
      displayPath: "src/core/task_runner.ts",
      repoRoot: "/workspace/nicediff-demo",
      gitRef: "main",
    });
    setRightFile({
      ...makePane("task_runner.ts", DEMO_RIGHT, true),
      branchLabel: "feature/sync-engine",
      displayPath: "src/core/task_runner.ts",
      repoRoot: "/workspace/nicediff-demo",
      gitRef: "feature/sync-engine",
    });
    setScreen("diff");
  }, []);

  const handleLoadMergeDemo = useCallback(async () => {
    try {
      const res = await computeMerge(
        MERGE_DEMO_LOCAL,
        MERGE_DEMO_BASE,
        MERGE_DEMO_REMOTE,
        {
          ignorePolicy: options.ignorePolicy,
          highlightPolicy: options.highlightPolicy,
          algorithm: options.algorithm,
        }
      );
      setMergeSession({
        localFile: {
          ...makePane("server.ts", MERGE_DEMO_LOCAL, true),
          branchLabel: "main (Local)",
          displayPath: "src/config/server.ts",
          repoRoot: "/workspace/nicediff-demo",
          gitRef: "HEAD",
        },
        remoteFile: {
          ...makePane("server.ts", MERGE_DEMO_REMOTE, true),
          branchLabel: "feature/tls-config (Remote)",
          displayPath: "src/config/server.ts",
          repoRoot: "/workspace/nicediff-demo",
          gitRef: "MERGE_HEAD",
        },
        baseContent: MERGE_DEMO_BASE,
        outputPath: null,
        outputEncoding: "UTF-8",
        outputLineEnding: "LF",
        chunks: res.chunks,
        invokedFromCli: false,
      });
      setScreen("merge");
    } catch (err) {
      showToast(`Failed to open merge demo: ${String(err)}`);
    }
  }, [showToast, options.ignorePolicy, options.highlightPolicy, options.algorithm]);

  // Browser-only preview mode (?preview=diff-dark | diff-light | merge-dark | history-selection | history-commit) for docs screenshots
  useEffect(() => {
    if (isTauriRuntime()) return;
    const mode = new URLSearchParams(window.location.search).get("preview");
    if (mode === "diff-dark") {
      setTheme("dark");
      handleLoadDemo();
    } else if (mode === "diff-light") {
      setTheme("light");
      handleLoadDemo();
    } else if (mode === "merge-dark") {
      setTheme("dark");
      void handleLoadMergeDemo();
    } else if (mode === "file-history") {
      setTheme("dark");
      setHistoryFile({
        ...makePane("task_runner.ts", DEMO_RIGHT, true),
        path: "/workspace/nicediff-demo/src/core/task_runner.ts",
        displayPath: "src/core/task_runner.ts",
        revealPath: "/workspace/nicediff-demo/src/core/task_runner.ts",
        repoRoot: "/workspace/nicediff-demo",
        gitRef: "HEAD",
        branchLabel: "main (Working Tree)",
      });
      setHistoryInitOpts({
        tab: "file",
        startLine: 11,
        endLine: 18,
        searchQuery: "",
      });
      setScreen("history");
    } else if (mode === "history-selection" || mode === "history-commit") {
      setTheme("dark");
      handleLoadDemo();
      setHistoryReq({
        filePath: "/workspace/nicediff-demo/src/core/task_runner.ts",
        repoRoot: "/workspace/nicediff-demo",
        relPath: "src/core/task_runner.ts",
        gitRef: "feature/sync-engine",
        startLine: 11,
        endLine: 18,
        displayName: "task_runner.ts",
        branchLabel: "feature/sync-engine",
        initialScopeMode: mode === "history-commit" ? "commit" : "selection",
      });
    }
  }, [handleLoadDemo, handleLoadMergeDemo]);

  const handleOpenBlankScratch = useCallback(() => {
    pendingAutoJumpRef.current = false;
    setLeftFile(makePane("Left (Paste Text)", "", false));
    setRightFile(makePane("Right (Paste Text)", "", false));
    setScreen("diff");
  }, []);

  const handleApplyMerge = useCallback(
    async (mergedContent: string) => {
      if (!mergeSession) return;
      try {
        if (mergeSession.outputPath) {
          await saveFile(
            mergeSession.outputPath,
            mergedContent,
            mergeSession.outputLineEnding,
            mergeSession.outputEncoding
          );
        }
        if (mergeSession.invokedFromCli) {
          await exitApp(0, true);
        } else {
          showToast(
            mergeSession.outputPath
              ? `Saved merged result to ${mergeSession.outputPath}`
              : "Merge applied successfully (Demo mode)"
          );
        }
      } catch (err) {
        showToast(`Failed to save merge result: ${String(err)}`);
      }
    },
    [mergeSession, showToast]
  );

  const handleAbortMerge = useCallback(async () => {
    if (mergeSession?.invokedFromCli) {
      await exitApp(1, false);
    } else {
      setScreen("welcome");
    }
  }, [mergeSession]);

  const handleOpenFileHistory = useCallback(async () => {
    const picked = await pickFileDialog("Choose File to Inspect Git History");
    if (!picked) return;
    try {
      const payload = await readFile(picked);
      setHistoryFile({
        path: payload.path,
        displayPath: null,
        revealPath: payload.path,
        repoRoot: null,
        gitRef: "HEAD",
        branchLabel: null,
        title: payload.name,
        content: payload.isBinary
          ? `[Binary file: ${payload.sizeBytes} bytes — cannot display as text]`
          : payload.content,
        savedContent: payload.content,
        encoding: payload.encoding,
        lineEnding: payload.lineEnding,
        isBinary: payload.isBinary,
        readonly: true,
        mtimeMs: payload.mtimeMs,
      });
      setHistoryInitOpts({ tab: "file", startLine: 1, endLine: 1, searchQuery: "" });
      setScreen("history");
    } catch (err) {
      showToast(`Failed to read file: ${String(err)}`);
    }
  }, [showToast]);

  const handleCompareGitRefWithWorkingTree = useCallback(
    async (params: {
      repoRoot: string;
      gitRef: string;
      relPath: string;
      branchLabel: string;
    }) => {
      try {
        const refContent = await getGitFileAtRef(
          params.repoRoot,
          params.gitRef,
          params.relPath
        );
        const absPath = `${params.repoRoot.replace(/\/$/, "")}/${params.relPath}`;
        const curPayload = await readFile(absPath);
        const fileName = params.relPath.split(/[\\/]/).pop() || curPayload.name;

        pendingAutoJumpRef.current = true;
        setLeftFile({
          path: null,
          displayPath: params.relPath,
          revealPath: absPath,
          repoRoot: params.repoRoot,
          gitRef: params.gitRef,
          branchLabel: params.branchLabel,
          title: fileName,
          content: refContent,
          savedContent: refContent,
          encoding: curPayload.encoding,
          lineEnding: curPayload.lineEnding,
          isBinary: false,
          readonly: true,
          mtimeMs: null,
        });
        setRightFile({
          path: curPayload.path,
          displayPath: params.relPath,
          revealPath: absPath,
          repoRoot: params.repoRoot,
          gitRef: "HEAD",
          branchLabel: "Working Tree",
          title: fileName,
          content: curPayload.content,
          savedContent: curPayload.content,
          encoding: curPayload.encoding,
          lineEnding: curPayload.lineEnding,
          isBinary: curPayload.isBinary,
          readonly: true,
          mtimeMs: curPayload.mtimeMs,
        });
        setHistoryReq(null);
        setScreen("diff");
      } catch (err) {
        showToast(`Failed to compare with ${params.branchLabel}: ${String(err)}`);
      }
    },
    [showToast]
  );

  const handleCompareCommitWithCurrent = useCallback(
    (payload: CompareCommitPayload) => {
      void handleCompareGitRefWithWorkingTree({
        repoRoot: payload.repoRoot,
        gitRef: payload.commitHash,
        relPath: payload.relPath,
        branchLabel: `Commit ${payload.shortHash}`,
      });
    },
    [handleCompareGitRefWithWorkingTree]
  );

  const handleRegisterJump = useCallback(
    (fn: (hunk: DiffHunk) => void) => {
      jumpHandlerRef.current = fn;
      if (pendingAutoJumpRef.current && latestDiffRef.current.hunks.length > 0) {
        pendingAutoJumpRef.current = false;
        scheduleAutoJump(latestDiffRef.current.hunks[0]);
      }
    },
    [scheduleAutoJump]
  );

  return (
    <div className="app-shell">
      {screen === "diff" && (
        <Toolbar
          totalHunks={diffResult.stats.totalHunks}
          activeHunkIndex={activeHunkIndex}
          viewMode={viewMode}
          options={options}
          syncScroll={syncScroll}
          collapseUnchanged={collapseUnchanged}
          wordWrap={wordWrap}
          theme={theme}
          fontSettings={fontSettings}
          canReload={Boolean(leftFile.path || rightFile.path)}
          onPrevDiff={() => navigateHunk(-1)}
          onNextDiff={() => navigateHunk(1)}
          onViewModeChange={setViewMode}
          onOptionsChange={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
          onFontSettingsChange={(patch) =>
            setFontSettings((prev) => ({ ...prev, ...patch }))
          }
          onToggleSyncScroll={() => setSyncScroll((v) => !v)}
          onToggleCollapseUnchanged={() => setCollapseUnchanged((v) => !v)}
          onToggleWordWrap={() => setWordWrap((v) => !v)}
          onSwapSides={handleSwapSides}
          onReloadFiles={handleReloadFiles}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          onOpenGitModal={() => setShowGitModal(true)}
          onReturnWelcome={() => setScreen("welcome")}
        />
      )}

      {screen === "welcome" && (
        <EmptyWelcome
          leftPath={welcomeLeftPath}
          rightPath={welcomeRightPath}
          onPickLeft={() => handlePickFile("left", false)}
          onPickRight={() => handlePickFile("right", false)}
          onCompareSelected={() => {
            pendingAutoJumpRef.current = true;
            setScreen("diff");
          }}
          onOpenFileHistory={() => void handleOpenFileHistory()}
          onOpenBlankScratch={handleOpenBlankScratch}
          onLoadDemo={handleLoadDemo}
          onLoadMergeDemo={() => void handleLoadMergeDemo()}
          onOpenGitSetup={() => setShowGitModal(true)}
        />
      )}

      {screen === "diff" && (
        <DiffWorkspace
          leftFile={leftFile}
          rightFile={rightFile}
          diffResult={diffResult}
          activeHunkId={activeHunkId}
          viewMode={viewMode}
          highlightPolicy={options.highlightPolicy}
          theme={theme}
          syncScroll={syncScroll}
          collapseUnchanged={collapseUnchanged}
          wordWrap={wordWrap}
          onLeftContentChange={(next) =>
            setLeftFile((prev) => ({ ...prev, content: next }))
          }
          onRightContentChange={(next) =>
            setRightFile((prev) => ({ ...prev, content: next }))
          }
          onPickLeftFile={() => handlePickFile("left", true)}
          onPickRightFile={() => handlePickFile("right", true)}
          onSelectHunk={(h) => setActiveHunkId(h.id)}
          onRegisterJumpHandler={handleRegisterJump}
          onShowSelectionHistory={setHistoryReq}
        />
      )}

      {screen === "merge" && mergeSession && (
        <MergeWorkspace
          localFile={mergeSession.localFile}
          remoteFile={mergeSession.remoteFile}
          baseContent={mergeSession.baseContent}
          outputPath={mergeSession.outputPath}
          outputEncoding={mergeSession.outputEncoding}
          outputLineEnding={mergeSession.outputLineEnding}
          initialChunks={mergeSession.chunks}
          invokedFromCli={mergeSession.invokedFromCli}
          highlightPolicy={options.highlightPolicy}
          theme={theme}
          fontSettings={fontSettings}
          syncScroll={syncScroll}
          wordWrap={wordWrap}
          onHighlightPolicyChange={(nextPolicy) =>
            setOptions((prev) => ({ ...prev, highlightPolicy: nextPolicy }))
          }
          onFontSettingsChange={(patch) =>
            setFontSettings((prev) => ({ ...prev, ...patch }))
          }
          onToggleSyncScroll={() => setSyncScroll((v) => !v)}
          onToggleWordWrap={() => setWordWrap((v) => !v)}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          onOpenGitModal={() => setShowGitModal(true)}
          onReturnWelcome={() => setScreen("welcome")}
          onApplyMerge={handleApplyMerge}
          onAbortMerge={handleAbortMerge}
          onShowSelectionHistory={setHistoryReq}
        />
      )}

      {screen === "history" && historyFile && (
        <FileHistoryWorkspace
          file={historyFile}
          initialTab={historyInitOpts.tab}
          initialStartLine={historyInitOpts.startLine}
          initialEndLine={historyInitOpts.endLine}
          initialSearchQuery={historyInitOpts.searchQuery}
          theme={theme}
          wordWrap={wordWrap}
          fontSettings={fontSettings}
          onFontSettingsChange={(patch) =>
            setFontSettings((prev) => ({ ...prev, ...patch }))
          }
          onToggleWordWrap={() => setWordWrap((v) => !v)}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          onOpenGitModal={() => setShowGitModal(true)}
          onReturnWelcome={() => setScreen("welcome")}
          onPickAnotherFile={() => void handleOpenFileHistory()}
          onCompareWithRef={(params) =>
            void handleCompareGitRefWithWorkingTree(params)
          }
          onCompareCommitWithCurrent={handleCompareCommitWithCurrent}
        />
      )}

      {showGitModal && <GitSetupModal onClose={() => setShowGitModal(false)} />}
      {historyReq && (
        <SelectionHistoryModal
          request={historyReq}
          onCompareCommitWithCurrent={
            isTauriRuntime() ? handleCompareCommitWithCurrent : undefined
          }
          onClose={() => setHistoryReq(null)}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default App;
