import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import {
  Compartment,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type ChangeSpec,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo,
} from "@codemirror/commands";
import {
  HighlightStyle,
  bracketMatching,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import { tags as t } from "@lezer/highlight";
import type {
  DiffHunk,
  EqualBlock,
  HighlightPolicy,
  ThemeMode,
} from "../types/diff";

export interface EditorPaneHandle {
  getView: () => EditorView | null;
  getScrollDOM: () => HTMLElement | null;
  getLineRangeY: (startLine: number, endLine: number) => { top: number; bottom: number };
  getDocumentHeight: () => number;
  scrollToLine: (lineIndex: number, align?: "center" | "start") => void;
  ensureRangeVisible: (startLine: number, endLine: number) => void;
  applyChanges: (spec: ChangeSpec) => void;
  triggerUndo: () => void;
  triggerRedo: () => void;
  triggerSearch: () => void;
}

interface DiffDecoPayload {
  side: "left" | "right";
  hunks: DiffHunk[];
  equalBlocks: EqualBlock[];
  activeHunkId: number | null;
  highlightPolicy: HighlightPolicy;
  collapseUnchanged: boolean;
  expandedBlocks: Set<string>;
  onExpandBlock: (key: string) => void;
}

const setDiffPayloadEffect = StateEffect.define<DiffDecoPayload>();

class FoldedLinesWidget extends WidgetType {
  constructor(
    private readonly count: number,
    private readonly blockKey: string,
    private readonly onExpand: (key: string) => void
  ) {
    super();
  }

  eq(other: FoldedLinesWidget): boolean {
    return this.count === other.count && this.blockKey === other.blockKey;
  }

  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "diff-fold-widget";
    el.textContent = `⋯  ${this.count} unchanged lines hidden (click to expand)  ⋯`;
    el.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onExpand(this.blockKey);
    });
    return el;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function buildDiffDecorations(
  state: EditorState,
  payload: DiffDecoPayload | null
): DecorationSet {
  if (!payload || payload.highlightPolicy === "none") {
    return Decoration.none;
  }

  const doc = state.doc;
  const totalLines = doc.lines;
  if (totalLines === 0) return Decoration.none;

  const entries: Array<{ from: number; to: number; deco: Decoration }> = [];

  for (const hunk of payload.hunks) {
    const start = payload.side === "left" ? hunk.leftStart : hunk.rightStart;
    const end = payload.side === "left" ? hunk.leftEnd : hunk.rightEnd;
    const isActive = payload.activeHunkId === hunk.id;

    if (end > start) {
      let lineClass = "diff-line-modify";
      if (hunk.kind === "insert") lineClass = "diff-line-insert";
      else if (hunk.kind === "delete") lineClass = "diff-line-delete";
      else if (hunk.kind === "conflict") lineClass = "diff-line-conflict";

      const clampedStart = Math.max(0, Math.min(start, totalLines - 1));
      const clampedEnd = Math.max(clampedStart + 1, Math.min(end, totalLines));

      for (let lineIdx = clampedStart; lineIdx < clampedEnd; lineIdx++) {
        const lineObj = doc.line(lineIdx + 1);
        let cls = lineClass;
        if (isActive) {
          if (clampedEnd - clampedStart === 1) {
            cls += " diff-line-active-both";
          } else if (lineIdx === clampedStart) {
            cls += " diff-line-active-top";
          } else if (lineIdx === clampedEnd - 1) {
            cls += " diff-line-active-bottom";
          }
        }
        entries.push({
          from: lineObj.from,
          to: lineObj.from,
          deco: Decoration.line({ class: cls }),
        });
      }

      if (
        (hunk.kind === "modify" || hunk.kind === "conflict") &&
        (payload.highlightPolicy === "words" || payload.highlightPolicy === "chars")
      ) {
        const inlineClass =
          hunk.kind === "conflict" ? "diff-inline-conflict" : "diff-inline-modify";
        const spans = payload.side === "left" ? hunk.leftInline : hunk.rightInline;
        for (const span of spans) {
          if (span.line < 0 || span.line >= totalLines) continue;
          const lineObj = doc.line(span.line + 1);
          const from = Math.min(lineObj.from + span.fromCol, lineObj.to);
          const to = Math.min(lineObj.from + span.toCol, lineObj.to);
          if (to > from) {
            entries.push({
              from,
              to,
              deco: Decoration.mark({ class: inlineClass }),
            });
          }
        }
      }
    } else {
      // Zero-line anchor indicator (IDEA-style thin horizontal bar)
      const suffix =
        hunk.kind === "conflict"
          ? "conflict"
          : hunk.kind === "insert"
          ? "insert"
          : "delete";
      if (start < totalLines) {
        const lineObj = doc.line(start + 1);
        entries.push({
          from: lineObj.from,
          to: lineObj.from,
          deco: Decoration.line({ class: `diff-anchor-top-${suffix}` }),
        });
      } else if (totalLines > 0) {
        const lineObj = doc.line(totalLines);
        entries.push({
          from: lineObj.from,
          to: lineObj.from,
          deco: Decoration.line({ class: `diff-anchor-bottom-${suffix}` }),
        });
      }
    }
  }

  // Collapsible unchanged fragments
  if (payload.collapseUnchanged && payload.hunks.length > 0) {
    const context = 3;
    for (let idx = 0; idx < payload.equalBlocks.length; idx++) {
      const blk = payload.equalBlocks[idx];
      const bStart = payload.side === "left" ? blk.leftStart : blk.rightStart;
      const bEnd = payload.side === "left" ? blk.leftEnd : blk.rightEnd;
      const key = `${blk.leftStart}-${blk.leftEnd}-${blk.rightStart}-${blk.rightEnd}`;
      if (payload.expandedBlocks.has(key)) continue;

      const isFirst = idx === 0 && bStart === 0;
      const isLast = idx === payload.equalBlocks.length - 1 && bEnd >= totalLines;

      const foldStart = isFirst ? 0 : bStart + context;
      const foldEnd = isLast ? bEnd : bEnd - context;
      const hiddenCount = foldEnd - foldStart;

      if (hiddenCount >= 6 && foldStart >= 0 && foldEnd <= totalLines) {
        const from = doc.line(foldStart + 1).from;
        const to = doc.line(foldEnd).to;
        entries.push({
          from,
          to,
          deco: Decoration.replace({
            widget: new FoldedLinesWidget(hiddenCount, key, payload.onExpandBlock),
            block: true,
          }),
        });
      }
    }
  }

  entries.sort((a, b) => a.from - b.from || a.to - b.to);

  const builder = new RangeSetBuilder<Decoration>();
  let lastReplaceTo = -1;
  for (const item of entries) {
    // Avoid overlapping marks inside replaced folded regions
    if (item.from < lastReplaceTo) continue;
    builder.add(item.from, item.to, item.deco);
    if (item.deco.spec.block) {
      lastReplaceTo = item.to;
    }
  }
  return builder.finish();
}

const diffDecorationsField = StateField.define<{
  payload: DiffDecoPayload | null;
  decos: DecorationSet;
}>({
  create() {
    return { payload: null, decos: Decoration.none };
  },
  update(value, tr) {
    let nextPayload = value.payload;
    let shouldRebuild = false;

    for (const effect of tr.effects) {
      if (effect.is(setDiffPayloadEffect)) {
        nextPayload = effect.value;
        shouldRebuild = true;
      }
    }

    if (shouldRebuild) {
      return {
        payload: nextPayload,
        decos: buildDiffDecorations(tr.state, nextPayload),
      };
    }

    if (tr.docChanged) {
      return {
        payload: nextPayload,
        decos: value.decos.map(tr.changes),
      };
    }

    return value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

const darculaHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: "#cf8e6d" },
  { tag: [t.controlKeyword, t.moduleKeyword], color: "#cf8e6d" },
  { tag: [t.string, t.special(t.string)], color: "#6aab73" },
  { tag: [t.number, t.integer, t.float], color: "#2aacb8" },
  { tag: [t.bool, t.null, t.atom], color: "#cf8e6d" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#7a7e85", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#56a8f5" },
  { tag: [t.definition(t.variableName)], color: "#bcbec4" },
  { tag: [t.typeName, t.className], color: "#bcbec4" },
  { tag: [t.propertyName, t.attributeName], color: "#c77dbb" },
  { tag: [t.tagName], color: "#d5b778" },
  { tag: [t.meta, t.annotation], color: "#b3ae60" },
  { tag: [t.regexp], color: "#42c3d4" },
  { tag: [t.operator, t.punctuation], color: "#bcbec4" },
]);

const intellijLightHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.moduleKeyword], color: "#0033b3" },
  { tag: [t.string, t.special(t.string)], color: "#067d17" },
  { tag: [t.number, t.integer, t.float], color: "#1750eb" },
  { tag: [t.bool, t.null, t.atom], color: "#0033b3" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#8c8c8c", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#00627a" },
  { tag: [t.typeName, t.className], color: "#000000" },
  { tag: [t.propertyName, t.attributeName], color: "#871094" },
  { tag: [t.tagName], color: "#0033b3" },
  { tag: [t.meta, t.annotation], color: "#9e880d" },
  { tag: [t.regexp], color: "#264eff" },
  { tag: [t.operator, t.punctuation], color: "#1e1f22" },
]);

export interface EditorContextMenuPayload {
  clientX: number;
  clientY: number;
  startLine: number;
  endLine: number;
  selectedText: string;
}

export interface CodeEditorPaneProps {
  side: "left" | "right";
  content: string;
  languageExtension: Extension | null;
  theme: ThemeMode;
  readOnly: boolean;
  wordWrap: boolean;
  hunks: DiffHunk[];
  equalBlocks: EqualBlock[];
  activeHunkId: number | null;
  highlightPolicy: HighlightPolicy;
  collapseUnchanged: boolean;
  expandedBlocks: Set<string>;
  onExpandBlock: (key: string) => void;
  onChange: (nextContent: string) => void;
  onUserLineDelta?: (delta: { fromLine: number; toLine: number; lineDelta: number }) => void;
  onScroll: () => void;
  onLayoutChange?: () => void;
  onUserInteract?: () => void;
  onSaveShortcut: () => void;
  onUndoShortcut?: () => void;
  onRedoShortcut?: () => void;
  onContextMenu?: (payload: EditorContextMenuPayload) => void;
  onHistoryShortcut?: (range: {
    startLine: number;
    endLine: number;
    selectedText: string;
  }) => void;
  onSelectionChange?: (sel: {
    startLine: number;
    endLine: number;
    selectedText: string;
  }) => void;
}

export const CodeEditorPane = forwardRef<EditorPaneHandle, CodeEditorPaneProps>(
  function CodeEditorPane(props, ref) {
    const {
      side,
      content,
      languageExtension,
      theme,
      readOnly,
      wordWrap,
      hunks,
      equalBlocks,
      activeHunkId,
      highlightPolicy,
      collapseUnchanged,
      expandedBlocks,
      onExpandBlock,
      onChange,
      onUserLineDelta,
      onScroll,
      onLayoutChange,
      onUserInteract,
      onSaveShortcut,
      onUndoShortcut,
      onRedoShortcut,
      onContextMenu,
      onHistoryShortcut,
      onSelectionChange,
    } = props;

    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);

    const langCompRef = useRef(new Compartment());
    const themeCompRef = useRef(new Compartment());
    const readOnlyCompRef = useRef(new Compartment());
    const wrapCompRef = useRef(new Compartment());

    const onChangeRef = useRef(onChange);
    const onUserLineDeltaRef = useRef(onUserLineDelta);
    const onScrollRef = useRef(onScroll);
    const onLayoutChangeRef = useRef(onLayoutChange);
    const onUserInteractRef = useRef(onUserInteract);
    const onSaveRef = useRef(onSaveShortcut);
    const onUndoRef = useRef(onUndoShortcut);
    const onRedoRef = useRef(onRedoShortcut);
    const onContextMenuRef = useRef(onContextMenu);
    const onHistoryShortcutRef = useRef(onHistoryShortcut);
    const onSelectionChangeRef = useRef(onSelectionChange);
    const suppressExternalSyncRef = useRef(false);

    onChangeRef.current = onChange;
    onUserLineDeltaRef.current = onUserLineDelta;
    onScrollRef.current = onScroll;
    onLayoutChangeRef.current = onLayoutChange;
    onUserInteractRef.current = onUserInteract;
    onSaveRef.current = onSaveShortcut;
    onUndoRef.current = onUndoShortcut;
    onRedoRef.current = onRedoShortcut;
    onContextMenuRef.current = onContextMenu;
    onHistoryShortcutRef.current = onHistoryShortcut;
    onSelectionChangeRef.current = onSelectionChange;

    useEffect(() => {
      if (!hostRef.current) return;

      const customKeymap = keymap.of([
        {
          key: "Mod-s",
          run: () => {
            onSaveRef.current();
            return true;
          },
        },
        {
          key: "Mod-z",
          run: () => {
            if (onUndoRef.current) {
              onUndoRef.current();
              return true;
            }
            return false;
          },
        },
        {
          key: "Mod-Shift-z",
          run: () => {
            if (onRedoRef.current) {
              onRedoRef.current();
              return true;
            }
            return false;
          },
        },
        {
          key: "Mod-y",
          run: () => {
            if (onRedoRef.current) {
              onRedoRef.current();
              return true;
            }
            return false;
          },
        },
        {
          key: "Mod-Shift-h",
          run: (view) => {
            if (!onHistoryShortcutRef.current) return false;
            const { from, to } = view.state.selection.main;
            const doc = view.state.doc;
            const startLine = doc.lineAt(from).number;
            const endPos = to > from && doc.lineAt(to).from === to ? to - 1 : to;
            const endLine = doc.lineAt(endPos).number;
            const selectedText = from < to ? doc.sliceString(from, to) : doc.line(startLine).text;
            onHistoryShortcutRef.current({ startLine, endLine, selectedText });
            return true;
          },
        },
      ]);

      const state = EditorState.create({
        doc: content,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          history(),
          drawSelection(),
          bracketMatching(),
          search({ top: true }),
          highlightSelectionMatches(),
          customKeymap,
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            indentWithTab,
          ]),
          diffDecorationsField,
          langCompRef.current.of(languageExtension ?? []),
          themeCompRef.current.of(
            syntaxHighlighting(
              theme === "dark" ? darculaHighlight : intellijLightHighlight
            )
          ),
          readOnlyCompRef.current.of(EditorState.readOnly.of(readOnly)),
          wrapCompRef.current.of(wordWrap ? EditorView.lineWrapping : []),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !suppressExternalSyncRef.current) {
              if (onUserLineDeltaRef.current) {
                const startDoc = update.startState.doc;
                const endDoc = update.state.doc;
                const totalDelta = endDoc.lines - startDoc.lines;
                if (totalDelta !== 0) {
                  let minFrom = startDoc.length;
                  let maxTo = 0;
                  update.changes.iterChangedRanges((fromA, toA) => {
                    if (fromA < minFrom) minFrom = fromA;
                    if (toA > maxTo) maxTo = toA;
                  });
                  const fromLine = startDoc.lineAt(Math.min(minFrom, startDoc.length)).number - 1;
                  const toLine = startDoc.lineAt(Math.min(maxTo, startDoc.length)).number - 1;
                  onUserLineDeltaRef.current({ fromLine, toLine, lineDelta: totalDelta });
                }
              }
              onChangeRef.current(update.state.doc.toString());
            }
            if (update.selectionSet && onSelectionChangeRef.current) {
              const { from, to } = update.state.selection.main;
              const doc = update.state.doc;
              const startLine = doc.lineAt(from).number;
              const endPos = to > from && doc.lineAt(to).from === to ? to - 1 : to;
              const endLine = doc.lineAt(endPos).number;
              const selectedText =
                from < to ? doc.sliceString(from, to) : doc.line(startLine).text;
              onSelectionChangeRef.current({ startLine, endLine, selectedText });
            }
            if (update.docChanged || update.geometryChanged || update.viewportChanged) {
              update.view.requestMeasure({
                read: () => {
                  (onLayoutChangeRef.current ?? onScrollRef.current)();
                },
              });
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: hostRef.current,
      });

      viewRef.current = view;

      const handleScroll = () => onScrollRef.current();
      const handleUserInteract = () => onUserInteractRef.current?.();
      const handleContextMenu = (e: MouseEvent) => {
        if (!onContextMenuRef.current) return;
        e.preventDefault();
        const doc = view.state.doc;
        let { from, to } = view.state.selection.main;
        // If nothing is selected, target the line at the right-click pointer position
        if (from === to) {
          const clickPos = view.posAtCoords({ x: e.clientX, y: e.clientY });
          if (clickPos !== null) {
            from = clickPos;
            to = clickPos;
          }
        }
        const startLine = doc.lineAt(from).number;
        const endPos = to > from && doc.lineAt(to).from === to ? to - 1 : to;
        const endLine = doc.lineAt(endPos).number;
        const selectedText =
          from < to ? doc.sliceString(from, to) : doc.line(startLine).text;
        onContextMenuRef.current({
          clientX: e.clientX,
          clientY: e.clientY,
          startLine,
          endLine,
          selectedText,
        });
      };

      view.scrollDOM.addEventListener("scroll", handleScroll, { passive: true });
      view.scrollDOM.addEventListener("wheel", handleUserInteract, { passive: true });
      view.scrollDOM.addEventListener("pointerdown", handleUserInteract, { passive: true });
      view.scrollDOM.addEventListener("touchstart", handleUserInteract, { passive: true });
      view.contentDOM.addEventListener("contextmenu", handleContextMenu);

      const resizeObs = new ResizeObserver(() => {
        (onLayoutChangeRef.current ?? onScrollRef.current)();
      });
      resizeObs.observe(view.scrollDOM);

      return () => {
        resizeObs.disconnect();
        view.scrollDOM.removeEventListener("scroll", handleScroll);
        view.scrollDOM.removeEventListener("wheel", handleUserInteract);
        view.scrollDOM.removeEventListener("pointerdown", handleUserInteract);
        view.scrollDOM.removeEventListener("touchstart", handleUserInteract);
        view.contentDOM.removeEventListener("contextmenu", handleContextMenu);
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync external content updates (file reload, swap, file open) without resetting cursor on normal typing
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (current === content) return;

      suppressExternalSyncRef.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: content },
      });
      suppressExternalSyncRef.current = false;
    }, [content]);

    // Update language compartment
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: langCompRef.current.reconfigure(languageExtension ?? []),
      });
    }, [languageExtension]);

    // Update syntax theme compartment
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: themeCompRef.current.reconfigure(
          syntaxHighlighting(
            theme === "dark" ? darculaHighlight : intellijLightHighlight
          )
        ),
      });
    }, [theme]);

    // Update readonly compartment
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: readOnlyCompRef.current.reconfigure(
          EditorState.readOnly.of(readOnly)
        ),
      });
    }, [readOnly]);

    // Update word wrap compartment
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: wrapCompRef.current.reconfigure(
          wordWrap ? EditorView.lineWrapping : []
        ),
      });
    }, [wordWrap]);

    // Push diff decorations
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: setDiffPayloadEffect.of({
          side,
          hunks,
          equalBlocks,
          activeHunkId,
          highlightPolicy,
          collapseUnchanged,
          expandedBlocks,
          onExpandBlock,
        }),
      });
      // Re-measure gutter positions strictly AFTER CodeMirror finishes DOM layout
      view.requestMeasure({
        read: () => {
          (onLayoutChangeRef.current ?? onScrollRef.current)();
        },
      });
    }, [
      side,
      hunks,
      equalBlocks,
      activeHunkId,
      highlightPolicy,
      collapseUnchanged,
      expandedBlocks,
      onExpandBlock,
    ]);

    // Re-measure CodeMirror line heights & Bezier ribbons when font settings or web fonts change
    useEffect(() => {
      const remeasure = () => {
        const view = viewRef.current;
        if (!view) return;
        view.requestMeasure({
          read: () => {
            (onLayoutChangeRef.current ?? onScrollRef.current)();
          },
        });
      };

      window.addEventListener("nice-diff:font-changed", remeasure);
      let cancelled = false;
      if (typeof document !== "undefined" && document.fonts?.ready) {
        void document.fonts.ready.then(() => {
          if (!cancelled) remeasure();
        });
      }
      return () => {
        cancelled = true;
        window.removeEventListener("nice-diff:font-changed", remeasure);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        getView: () => viewRef.current,
        getScrollDOM: () => viewRef.current?.scrollDOM ?? null,
        getLineRangeY: (startLine: number, endLine: number) => {
          const view = viewRef.current;
          if (!view) return { top: 0, bottom: 0 };
          const doc = view.state.doc;
          const totalLines = doc.lines;
          const scrollRect = view.scrollDOM.getBoundingClientRect();
          const baseOffset = view.documentTop - scrollRect.top;

          if (totalLines === 0 || doc.length === 0) {
            return { top: baseOffset, bottom: baseOffset };
          }

          if (endLine <= startLine) {
            if (startLine < totalLines) {
              const blk = view.lineBlockAt(doc.line(startLine + 1).from);
              const y = baseOffset + blk.top;
              return { top: y, bottom: y };
            }
            const lastBlk = view.lineBlockAt(doc.line(totalLines).from);
            const y = baseOffset + lastBlk.bottom;
            return { top: y, bottom: y };
          }

          const s = Math.max(0, Math.min(startLine, totalLines - 1));
          const e = Math.max(s + 1, Math.min(endLine, totalLines));
          const topBlk = view.lineBlockAt(doc.line(s + 1).from);
          const botBlk = view.lineBlockAt(doc.line(e).from);
          return {
            top: baseOffset + topBlk.top,
            bottom: baseOffset + botBlk.bottom,
          };
        },
        getDocumentHeight: () => {
          const view = viewRef.current;
          return view ? view.contentHeight : 1;
        },
        scrollToLine: (lineIndex: number, align: "center" | "start" = "center") => {
          const view = viewRef.current;
          if (!view) return;
          const doc = view.state.doc;
          const clamped = Math.max(1, Math.min(lineIndex + 1, doc.lines));
          const pos = doc.line(clamped).from;
          view.dispatch({
            effects: EditorView.scrollIntoView(pos, {
              y: align,
            }),
          });
        },
        ensureRangeVisible: (startLine: number, endLine: number) => {
          const view = viewRef.current;
          if (!view) return;
          view.requestMeasure({
            read: () => {
              const doc = view.state.doc;
              if (doc.lines === 0) return null;
              const s = Math.max(1, Math.min(startLine + 1, doc.lines));
              const e = Math.max(s, Math.min(Math.max(endLine, startLine + 1), doc.lines));
              const scrollDom = view.scrollDOM;
              const scrollRect = scrollDom.getBoundingClientRect();
              const baseOffset = view.documentTop - scrollRect.top;
              const topY = baseOffset + view.lineBlockAt(doc.line(s).from).top;
              const botY = baseOffset + view.lineBlockAt(doc.line(e).from).bottom;
              const viewH = scrollDom.clientHeight;
              const margin = 28;
              // Only scroll if the bottom of the applied block spilled past the viewport bottom
              if (botY > viewH - margin) {
                const delta = Math.min(botY - (viewH - margin), Math.max(0, topY - margin));
                if (delta > 1) {
                  return Math.min(
                    scrollDom.scrollHeight - viewH,
                    scrollDom.scrollTop + delta
                  );
                }
              }
              return null;
            },
            write: (nextTop) => {
              if (nextTop !== null) {
                view.scrollDOM.scrollTop = nextTop;
                view.requestMeasure({
                  read: () => {
                    (onLayoutChangeRef.current ?? onScrollRef.current)();
                  },
                });
              } else {
                (onLayoutChangeRef.current ?? onScrollRef.current)();
              }
            },
          });
        },
        applyChanges: (spec: ChangeSpec) => {
          const view = viewRef.current;
          if (!view) return;
          view.dispatch({ changes: spec });
        },
        triggerUndo: () => {
          const view = viewRef.current;
          if (view) undo(view);
        },
        triggerRedo: () => {
          const view = viewRef.current;
          if (view) redo(view);
        },
        triggerSearch: () => {
          const view = viewRef.current;
          if (view) openSearchPanel(view);
        },
      }),
      []
    );

    return (
      <div className="editor-pane-wrapper">
        <div ref={hostRef} className="editor-pane-host" />
      </div>
    );
  }
);
