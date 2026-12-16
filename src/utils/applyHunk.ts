import type { ChangeSpec, Text } from "@codemirror/state";
import type { DiffHunk } from "../types/diff";

/**
 * Extracts 0-based line slice [start, end) from a CodeMirror Text document.
 */
function extractLines(doc: Text, start: number, end: number): string[] {
  if (end <= start) return [];
  const out: string[] = [];
  const maxLine = doc.lines;
  for (let i = start; i < end && i < maxLine; i++) {
    out.push(doc.line(i + 1).text);
  }
  return out;
}

/**
 * Builds a precise CodeMirror ChangeSpec that replaces 0-based line range
 * [targetStart, targetEnd) in `targetDoc` with `replacementLines`.
 */
export function buildLineRangeChange(
  targetDoc: Text,
  targetStart: number,
  targetEnd: number,
  replacementLines: string[]
): ChangeSpec {
  const isTargetEmpty = targetDoc.length === 0;
  const targetLineCount = isTargetEmpty ? 0 : targetDoc.lines;

  if (targetEnd > targetStart && targetLineCount > 0) {
    const safeStart = Math.max(0, Math.min(targetStart, targetLineCount - 1));
    const safeEnd = Math.max(safeStart + 1, Math.min(targetEnd, targetLineCount));

    if (replacementLines.length > 0) {
      const from = targetDoc.line(safeStart + 1).from;
      const to = targetDoc.line(safeEnd).to;
      return { from, to, insert: replacementLines.join("\n") };
    }

    // Deleting lines [safeStart, safeEnd)
    if (safeEnd < targetLineCount) {
      const from = targetDoc.line(safeStart + 1).from;
      const to = targetDoc.line(safeEnd + 1).from;
      return { from, to, insert: "" };
    }
    if (safeStart > 0) {
      const from = targetDoc.line(safeStart).to;
      const to = targetDoc.line(safeEnd).to;
      return { from, to, insert: "" };
    }
    return { from: 0, to: targetDoc.length, insert: "" };
  }

  // Pure insertion at targetStart
  if (replacementLines.length === 0) {
    return { from: 0, to: 0, insert: "" };
  }
  const insertedText = replacementLines.join("\n");

  if (isTargetEmpty) {
    return { from: 0, to: 0, insert: insertedText };
  }
  if (targetStart <= 0) {
    return { from: 0, to: 0, insert: insertedText + "\n" };
  }
  if (targetStart >= targetLineCount) {
    return { from: targetDoc.length, to: targetDoc.length, insert: "\n" + insertedText };
  }
  const pos = targetDoc.line(targetStart + 1).from;
  return { from: pos, to: pos, insert: insertedText + "\n" };
}

/**
 * Computes ChangeSpec to apply a hunk from Left -> Right.
 */
export function buildAcceptLeftToRight(
  leftDoc: Text,
  rightDoc: Text,
  hunk: DiffHunk
): ChangeSpec {
  const leftLines =
    leftDoc.length === 0 ? [] : extractLines(leftDoc, hunk.leftStart, hunk.leftEnd);
  return buildLineRangeChange(rightDoc, hunk.rightStart, hunk.rightEnd, leftLines);
}

/**
 * Computes ChangeSpec to apply a hunk from Right -> Left.
 */
export function buildAcceptRightToLeft(
  leftDoc: Text,
  rightDoc: Text,
  hunk: DiffHunk
): ChangeSpec {
  const rightLines =
    rightDoc.length === 0 ? [] : extractLines(rightDoc, hunk.rightStart, hunk.rightEnd);
  return buildLineRangeChange(leftDoc, hunk.leftStart, hunk.leftEnd, rightLines);
}
