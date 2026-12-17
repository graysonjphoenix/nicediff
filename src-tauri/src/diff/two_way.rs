use serde::{Deserialize, Serialize};
use similar::{Algorithm, ChangeTag, DiffOp, TextDiff};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum IgnorePolicy {
    #[default]
    None,
    Trim,
    IgnoreWhitespace,
    IgnoreWhitespaceAndEmpty,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum HighlightPolicy {
    #[default]
    Chars,
    Words,
    Lines,
    None,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum DiffAlgorithm {
    #[default]
    Myers,
    Patience,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DiffOptions {
    #[serde(default)]
    pub ignore_policy: IgnorePolicy,
    #[serde(default)]
    pub highlight_policy: HighlightPolicy,
    #[serde(default)]
    pub algorithm: DiffAlgorithm,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HunkKind {
    Insert,
    Delete,
    Modify,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InlineSpan {
    pub line: usize,
    pub from_col: usize,
    pub to_col: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub id: usize,
    pub kind: HunkKind,
    pub left_start: usize,
    pub left_end: usize,
    pub right_start: usize,
    pub right_end: usize,
    pub left_inline: Vec<InlineSpan>,
    pub right_inline: Vec<InlineSpan>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EqualBlock {
    pub left_start: usize,
    pub left_end: usize,
    pub right_start: usize,
    pub right_end: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffStats {
    pub total_hunks: usize,
    pub inserted_lines: usize,
    pub deleted_lines: usize,
    pub modified_hunks: usize,
    pub left_line_count: usize,
    pub right_line_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffResult {
    pub hunks: Vec<DiffHunk>,
    pub equal_blocks: Vec<EqualBlock>,
    pub stats: DiffStats,
}

fn split_lines(text: &str) -> Vec<&str> {
    if text.is_empty() {
        Vec::new()
    } else {
        text.split('\n').collect()
    }
}

fn normalize_line(line: &str, policy: IgnorePolicy) -> String {
    match policy {
        IgnorePolicy::None => line.to_string(),
        IgnorePolicy::Trim => line.trim().to_string(),
        IgnorePolicy::IgnoreWhitespace | IgnorePolicy::IgnoreWhitespaceAndEmpty => {
            line.chars().filter(|c| !c.is_whitespace()).collect()
        }
    }
}

fn push_inline_span(spans: &mut Vec<InlineSpan>, line: usize, from_col: usize, to_col: usize) {
    if from_col >= to_col {
        return;
    }
    if let Some(last) = spans.last_mut() {
        if last.line == line && last.to_col == from_col {
            last.to_col = to_col;
            return;
        }
    }
    spans.push(InlineSpan {
        line,
        from_col,
        to_col,
    });
}

fn line_similarity(a: &str, b: &str) -> f32 {
    if a == b {
        return 1.0;
    }
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    // Fast character-level similarity via Myers ratio
    TextDiff::from_chars(a, b).ratio()
}

/// Monotonically pairs the most similar lines within a modified hunk (IDEA-style
/// line alignment) so character-level highlighting never produces noisy matches
/// across unrelated lines.
fn align_hunk_lines(
    left_slice: &[&str],
    right_slice: &[&str],
) -> Vec<(Option<usize>, Option<usize>)> {
    let n = left_slice.len();
    let m = right_slice.len();

    if n == 1 && m == 1 {
        return vec![(Some(0), Some(0))];
    }

    // For very large hunks, pair positionally to avoid quadratic DP cost
    if n * m > 2500 {
        let mut pairs = Vec::with_capacity(n.max(m));
        let common = n.min(m);
        for i in 0..common {
            pairs.push((Some(i), Some(i)));
        }
        for i in common..n {
            pairs.push((Some(i), None));
        }
        for j in common..m {
            pairs.push((None, Some(j)));
        }
        return pairs;
    }

    const MIN_PAIR_SIMILARITY: f32 = 0.25;
    let mut dp = vec![vec![0.0_f32; m + 1]; n + 1];
    let mut choice = vec![vec![0u8; m + 1]; n + 1]; // 1 = match, 2 = skip left, 3 = skip right

    for i in (0..n).rev() {
        for j in (0..m).rev() {
            let sim = line_similarity(left_slice[i], right_slice[j]);
            let mut best = dp[i + 1][j];
            let mut best_choice = 2u8;

            if dp[i][j + 1] > best {
                best = dp[i][j + 1];
                best_choice = 3;
            }
            if sim >= MIN_PAIR_SIMILARITY {
                let diag = sim + dp[i + 1][j + 1];
                if diag >= best {
                    best = diag;
                    best_choice = 1;
                }
            }

            dp[i][j] = best;
            choice[i][j] = best_choice;
        }
    }

    let mut pairs = Vec::with_capacity(n + m);
    let mut i = 0;
    let mut j = 0;
    while i < n && j < m {
        match choice[i][j] {
            1 => {
                pairs.push((Some(i), Some(j)));
                i += 1;
                j += 1;
            }
            2 => {
                pairs.push((Some(i), None));
                i += 1;
            }
            _ => {
                pairs.push((None, Some(j)));
                j += 1;
            }
        }
    }
    while i < n {
        pairs.push((Some(i), None));
        i += 1;
    }
    while j < m {
        pairs.push((None, Some(j)));
        j += 1;
    }

    // If same-length hunk had no similar pairs at all, still pair 1:1 if small
    if n == m && !pairs.iter().any(|(l, r)| l.is_some() && r.is_some()) {
        return (0..n).map(|k| (Some(k), Some(k))).collect();
    }

    pairs
}

fn diff_line_pair_chars(
    left_line: &str,
    left_line_idx: usize,
    right_line: &str,
    right_line_idx: usize,
    skip_ws: bool,
    left_spans: &mut Vec<InlineSpan>,
    right_spans: &mut Vec<InlineSpan>,
) {
    // Two-stage IDEA-inspired refinement:
    // 1. Align unchanged word tokens first so unrelated parts of a long line don't cross-match.
    // 2. Refine every replaced word/segment down to individual characters (UTF-16 offsets).
    let word_diff = TextDiff::from_words(left_line, right_line);
    let mut l_col = 0usize;
    let mut r_col = 0usize;

    let mut pending_left = String::new();
    let mut pending_left_start = 0usize;
    let mut pending_right = String::new();
    let mut pending_right_start = 0usize;

    let flush_pending = |p_left: &mut String,
                         p_left_start: usize,
                         p_right: &mut String,
                         p_right_start: usize,
                         l_spans: &mut Vec<InlineSpan>,
                         r_spans: &mut Vec<InlineSpan>| {
        if p_left.is_empty() && p_right.is_empty() {
            return;
        }
        if p_left.is_empty() {
            if !(skip_ws && p_right.chars().all(|c| c.is_whitespace())) {
                let len = p_right.encode_utf16().count();
                push_inline_span(r_spans, right_line_idx, p_right_start, p_right_start + len);
            }
        } else if p_right.is_empty() {
            if !(skip_ws && p_left.chars().all(|c| c.is_whitespace())) {
                let len = p_left.encode_utf16().count();
                push_inline_span(l_spans, left_line_idx, p_left_start, p_left_start + len);
            }
        } else {
            // Refine replaced segment down to every single character
            let char_diff = TextDiff::from_chars(p_left.as_str(), p_right.as_str());
            let mut lc = p_left_start;
            let mut rc = p_right_start;
            for ch in char_diff.iter_all_changes() {
                let val = ch.value();
                let u16_len = val.encode_utf16().count();
                let ws_only = skip_ws && val.chars().all(|c| c.is_whitespace());
                match ch.tag() {
                    ChangeTag::Equal => {
                        lc += u16_len;
                        rc += u16_len;
                    }
                    ChangeTag::Delete => {
                        if !ws_only && u16_len > 0 {
                            push_inline_span(l_spans, left_line_idx, lc, lc + u16_len);
                        }
                        lc += u16_len;
                    }
                    ChangeTag::Insert => {
                        if !ws_only && u16_len > 0 {
                            push_inline_span(r_spans, right_line_idx, rc, rc + u16_len);
                        }
                        rc += u16_len;
                    }
                }
            }
        }
        p_left.clear();
        p_right.clear();
    };

    for change in word_diff.iter_all_changes() {
        let val = change.value();
        let u16_len = val.encode_utf16().count();
        match change.tag() {
            ChangeTag::Equal => {
                flush_pending(
                    &mut pending_left,
                    pending_left_start,
                    &mut pending_right,
                    pending_right_start,
                    left_spans,
                    right_spans,
                );
                l_col += u16_len;
                r_col += u16_len;
            }
            ChangeTag::Delete => {
                if pending_left.is_empty() {
                    pending_left_start = l_col;
                }
                if pending_right.is_empty() {
                    pending_right_start = r_col;
                }
                pending_left.push_str(val);
                l_col += u16_len;
            }
            ChangeTag::Insert => {
                if pending_left.is_empty() {
                    pending_left_start = l_col;
                }
                if pending_right.is_empty() {
                    pending_right_start = r_col;
                }
                pending_right.push_str(val);
                r_col += u16_len;
            }
        }
    }

    flush_pending(
        &mut pending_left,
        pending_left_start,
        &mut pending_right,
        pending_right_start,
        left_spans,
        right_spans,
    );
}

fn diff_line_pair_words(
    left_line: &str,
    left_line_idx: usize,
    right_line: &str,
    right_line_idx: usize,
    skip_ws: bool,
    left_spans: &mut Vec<InlineSpan>,
    right_spans: &mut Vec<InlineSpan>,
) {
    let word_diff = TextDiff::from_words(left_line, right_line);
    let mut l_col = 0usize;
    let mut r_col = 0usize;
    for change in word_diff.iter_all_changes() {
        let val = change.value();
        let u16_len = val.encode_utf16().count();
        let ws_only = skip_ws && val.chars().all(|c| c.is_whitespace());
        match change.tag() {
            ChangeTag::Equal => {
                l_col += u16_len;
                r_col += u16_len;
            }
            ChangeTag::Delete => {
                if !ws_only && u16_len > 0 {
                    push_inline_span(left_spans, left_line_idx, l_col, l_col + u16_len);
                }
                l_col += u16_len;
            }
            ChangeTag::Insert => {
                if !ws_only && u16_len > 0 {
                    push_inline_span(right_spans, right_line_idx, r_col, r_col + u16_len);
                }
                r_col += u16_len;
            }
        }
    }
}

pub(crate) fn compute_inline_spans(
    left_slice: &[&str],
    left_start: usize,
    right_slice: &[&str],
    right_start: usize,
    options: &DiffOptions,
) -> (Vec<InlineSpan>, Vec<InlineSpan>) {
    if !matches!(
        options.highlight_policy,
        HighlightPolicy::Words | HighlightPolicy::Chars
    ) {
        return (Vec::new(), Vec::new());
    }

    // Guard against huge hunks causing slowdowns
    let total_chars: usize = left_slice.iter().map(|s| s.len()).sum::<usize>()
        + right_slice.iter().map(|s| s.len()).sum::<usize>();
    if total_chars > 80_000 {
        return (Vec::new(), Vec::new());
    }

    let skip_ws = options.ignore_policy != IgnorePolicy::None;
    let mut left_spans = Vec::new();
    let mut right_spans = Vec::new();

    let aligned = align_hunk_lines(left_slice, right_slice);
    for (l_opt, r_opt) in aligned {
        match (l_opt, r_opt) {
            (Some(li), Some(ri)) => {
                let l_text = left_slice[li];
                let r_text = right_slice[ri];
                match options.highlight_policy {
                    HighlightPolicy::Chars => diff_line_pair_chars(
                        l_text,
                        left_start + li,
                        r_text,
                        right_start + ri,
                        skip_ws,
                        &mut left_spans,
                        &mut right_spans,
                    ),
                    HighlightPolicy::Words => diff_line_pair_words(
                        l_text,
                        left_start + li,
                        r_text,
                        right_start + ri,
                        skip_ws,
                        &mut left_spans,
                        &mut right_spans,
                    ),
                    _ => {}
                }
            }
            (Some(li), None) => {
                let l_text = left_slice[li];
                let len = l_text.encode_utf16().count();
                if len > 0 && !(skip_ws && l_text.chars().all(|c| c.is_whitespace())) {
                    push_inline_span(&mut left_spans, left_start + li, 0, len);
                }
            }
            (None, Some(ri)) => {
                let r_text = right_slice[ri];
                let len = r_text.encode_utf16().count();
                if len > 0 && !(skip_ws && r_text.chars().all(|c| c.is_whitespace())) {
                    push_inline_span(&mut right_spans, right_start + ri, 0, len);
                }
            }
            (None, None) => {}
        }
    }

    (left_spans, right_spans)
}

fn map_filtered_range(
    filtered_indices: &[usize],
    start: usize,
    len: usize,
    total_raw_lines: usize,
) -> (usize, usize) {
    if len == 0 {
        let anchor = if start < filtered_indices.len() {
            filtered_indices[start]
        } else {
            total_raw_lines
        };
        (anchor, anchor)
    } else {
        let orig_start = filtered_indices[start];
        let orig_end = filtered_indices[start + len - 1] + 1;
        (orig_start, orig_end)
    }
}

/// IDEA / Git indent-heuristic inspired boundary beautifier:
/// Shifts pure Insert/Delete hunks within identical surrounding lines so the
/// hunk starts or ends cleanly on a blank line (e.g., aligning inserted functions
/// rather than splitting across the previous closing brace `}`).
fn beautify_pure_hunk_boundaries(
    hunks: &mut [DiffHunk],
    left_norm: &[String],
    right_norm: &[String],
) {
    let total_left = left_norm.len();
    let total_right = right_norm.len();

    for idx in 0..hunks.len() {
        let prev_left_end = if idx > 0 { hunks[idx - 1].left_end } else { 0 };
        let prev_right_end = if idx > 0 { hunks[idx - 1].right_end } else { 0 };
        let next_left_start = if idx + 1 < hunks.len() {
            hunks[idx + 1].left_start
        } else {
            total_left
        };
        let next_right_start = if idx + 1 < hunks.len() {
            hunks[idx + 1].right_start
        } else {
            total_right
        };

        let h = &mut hunks[idx];
        match h.kind {
            HunkKind::Insert => {
                // Shift down if top inserted line matches line right below the hunk,
                // stopping at a clean blank-line boundary when possible.
                let mut best = (h.left_start, h.right_start, h.right_end);
                let mut best_score = boundary_score(right_norm, h.right_start, h.right_end);
                let (mut ls, mut rs, mut re) = best;

                // Try shifting up first to find earliest valid position
                while ls > prev_left_end
                    && rs > prev_right_end
                    && right_norm[rs - 1] == right_norm[re - 1]
                {
                    ls -= 1;
                    rs -= 1;
                    re -= 1;
                    let score = boundary_score(right_norm, rs, re);
                    if score > best_score {
                        best_score = score;
                        best = (ls, rs, re);
                    }
                }
                // Then scan downward through all equivalent shifts
                while ls < next_left_start
                    && re < next_right_start
                    && right_norm[rs] == right_norm[re]
                {
                    ls += 1;
                    rs += 1;
                    re += 1;
                    let score = boundary_score(right_norm, rs, re);
                    if score >= best_score {
                        best_score = score;
                        best = (ls, rs, re);
                    }
                }
                h.left_start = best.0;
                h.left_end = best.0;
                h.right_start = best.1;
                h.right_end = best.2;
            }
            HunkKind::Delete => {
                let mut best = (h.left_start, h.left_end, h.right_start);
                let mut best_score = boundary_score(left_norm, h.left_start, h.left_end);
                let (mut ls, mut le, mut rs) = best;

                while ls > prev_left_end
                    && rs > prev_right_end
                    && left_norm[ls - 1] == left_norm[le - 1]
                {
                    ls -= 1;
                    le -= 1;
                    rs -= 1;
                    let score = boundary_score(left_norm, ls, le);
                    if score > best_score {
                        best_score = score;
                        best = (ls, le, rs);
                    }
                }
                while le < next_left_start
                    && rs < next_right_start
                    && left_norm[ls] == left_norm[le]
                {
                    ls += 1;
                    le += 1;
                    rs += 1;
                    let score = boundary_score(left_norm, ls, le);
                    if score >= best_score {
                        best_score = score;
                        best = (ls, le, rs);
                    }
                }
                h.left_start = best.0;
                h.left_end = best.1;
                h.right_start = best.2;
                h.right_end = best.2;
            }
            HunkKind::Modify => {}
        }
    }
}

fn boundary_score(lines: &[String], start: usize, end: usize) -> i32 {
    let mut score = 0;
    if start == 0
        || lines
            .get(start.wrapping_sub(1))
            .is_some_and(|l| l.trim().is_empty())
    {
        score += 4;
    }
    if end >= lines.len() || lines.get(end).is_some_and(|l| l.trim().is_empty()) {
        score += 4;
    }
    if lines.get(start).is_some_and(|l| l.trim().is_empty()) {
        score += 2;
    }
    if end > start && lines.get(end - 1).is_some_and(|l| l.trim().is_empty()) {
        score += 2;
    }
    score
}

fn rebuild_equal_blocks(
    hunks: &[DiffHunk],
    left_line_count: usize,
    right_line_count: usize,
) -> Vec<EqualBlock> {
    let mut blocks = Vec::new();
    let mut l_cur = 0;
    let mut r_cur = 0;
    for h in hunks {
        if h.left_start > l_cur || h.right_start > r_cur {
            blocks.push(EqualBlock {
                left_start: l_cur,
                left_end: h.left_start,
                right_start: r_cur,
                right_end: h.right_start,
            });
        }
        l_cur = h.left_end;
        r_cur = h.right_end;
    }
    if l_cur < left_line_count || r_cur < right_line_count {
        blocks.push(EqualBlock {
            left_start: l_cur,
            left_end: left_line_count,
            right_start: r_cur,
            right_end: right_line_count,
        });
    }
    blocks
}

pub fn compute_two_way_diff(
    left_text: &str,
    right_text: &str,
    options: &DiffOptions,
) -> DiffResult {
    let left_raw = split_lines(left_text);
    let right_raw = split_lines(right_text);

    let left_line_count = left_raw.len();
    let right_line_count = right_raw.len();

    let mut left_norm: Vec<String> = Vec::with_capacity(left_raw.len());
    let mut left_map: Vec<usize> = Vec::with_capacity(left_raw.len());
    for (idx, line) in left_raw.iter().enumerate() {
        if options.ignore_policy == IgnorePolicy::IgnoreWhitespaceAndEmpty && line.trim().is_empty()
        {
            continue;
        }
        left_norm.push(normalize_line(line, options.ignore_policy));
        left_map.push(idx);
    }

    let mut right_norm: Vec<String> = Vec::with_capacity(right_raw.len());
    let mut right_map: Vec<usize> = Vec::with_capacity(right_raw.len());
    for (idx, line) in right_raw.iter().enumerate() {
        if options.ignore_policy == IgnorePolicy::IgnoreWhitespaceAndEmpty && line.trim().is_empty()
        {
            continue;
        }
        right_norm.push(normalize_line(line, options.ignore_policy));
        right_map.push(idx);
    }

    let left_refs: Vec<&str> = left_norm.iter().map(|s| s.as_str()).collect();
    let right_refs: Vec<&str> = right_norm.iter().map(|s| s.as_str()).collect();

    let alg = match options.algorithm {
        DiffAlgorithm::Patience => Algorithm::Patience,
        DiffAlgorithm::Myers => Algorithm::Myers,
    };

    let diff = TextDiff::configure()
        .algorithm(alg)
        .diff_slices(&left_refs, &right_refs);

    let mut hunks = Vec::new();
    let mut equal_blocks = Vec::new();
    let mut inserted_lines = 0usize;
    let mut deleted_lines = 0usize;
    let mut modified_hunks = 0usize;

    for op in diff.ops() {
        match *op {
            DiffOp::Equal {
                old_index,
                new_index,
                len,
            } => {
                let (ls, le) = map_filtered_range(&left_map, old_index, len, left_line_count);
                let (rs, re) = map_filtered_range(&right_map, new_index, len, right_line_count);
                if le > ls || re > rs {
                    equal_blocks.push(EqualBlock {
                        left_start: ls,
                        left_end: le,
                        right_start: rs,
                        right_end: re,
                    });
                }
            }
            DiffOp::Delete {
                old_index,
                old_len,
                new_index,
            } => {
                let (ls, le) = map_filtered_range(&left_map, old_index, old_len, left_line_count);
                let (rs, re) = map_filtered_range(&right_map, new_index, 0, right_line_count);
                deleted_lines += le.saturating_sub(ls);
                hunks.push(DiffHunk {
                    id: hunks.len(),
                    kind: HunkKind::Delete,
                    left_start: ls,
                    left_end: le,
                    right_start: rs,
                    right_end: re,
                    left_inline: Vec::new(),
                    right_inline: Vec::new(),
                });
            }
            DiffOp::Insert {
                old_index,
                new_index,
                new_len,
            } => {
                let (ls, le) = map_filtered_range(&left_map, old_index, 0, left_line_count);
                let (rs, re) = map_filtered_range(&right_map, new_index, new_len, right_line_count);
                inserted_lines += re.saturating_sub(rs);
                hunks.push(DiffHunk {
                    id: hunks.len(),
                    kind: HunkKind::Insert,
                    left_start: ls,
                    left_end: le,
                    right_start: rs,
                    right_end: re,
                    left_inline: Vec::new(),
                    right_inline: Vec::new(),
                });
            }
            DiffOp::Replace {
                old_index,
                old_len,
                new_index,
                new_len,
            } => {
                let (ls, le) = map_filtered_range(&left_map, old_index, old_len, left_line_count);
                let (rs, re) = map_filtered_range(&right_map, new_index, new_len, right_line_count);
                modified_hunks += 1;
                let left_slice = &left_raw[ls..le];
                let right_slice = &right_raw[rs..re];
                let (left_inline, right_inline) =
                    compute_inline_spans(left_slice, ls, right_slice, rs, options);
                hunks.push(DiffHunk {
                    id: hunks.len(),
                    kind: HunkKind::Modify,
                    left_start: ls,
                    left_end: le,
                    right_start: rs,
                    right_end: re,
                    left_inline,
                    right_inline,
                });
            }
        }
    }

    // Apply IDEA-style boundary beautification for clean code hunk alignment
    if options.ignore_policy != IgnorePolicy::IgnoreWhitespaceAndEmpty {
        beautify_pure_hunk_boundaries(&mut hunks, &left_norm, &right_norm);
        equal_blocks = rebuild_equal_blocks(&hunks, left_line_count, right_line_count);
    }

    let stats = DiffStats {
        total_hunks: hunks.len(),
        inserted_lines,
        deleted_lines,
        modified_hunks,
        left_line_count,
        right_line_count,
    };

    DiffResult {
        hunks,
        equal_blocks,
        stats,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_basic_insert_delete_modify() {
        let left = "line1\nold value\nline3\nremoved\nline5";
        let right = "line1\nnew value\nline3\nline5\nadded";
        let res = compute_two_way_diff(left, right, &DiffOptions::default());

        assert_eq!(res.hunks.len(), 3);
        assert_eq!(res.hunks[0].kind, HunkKind::Modify);
        assert_eq!((res.hunks[0].left_start, res.hunks[0].left_end), (1, 2));
        assert_eq!((res.hunks[0].right_start, res.hunks[0].right_end), (1, 2));
        assert_eq!(
            res.hunks[0].left_inline,
            vec![InlineSpan {
                line: 1,
                from_col: 0,
                to_col: 3
            }]
        );
        assert_eq!(
            res.hunks[0].right_inline,
            vec![InlineSpan {
                line: 1,
                from_col: 0,
                to_col: 3
            }]
        );

        assert_eq!(res.hunks[1].kind, HunkKind::Delete);
        assert_eq!((res.hunks[1].left_start, res.hunks[1].left_end), (3, 4));
        assert_eq!(res.hunks[2].kind, HunkKind::Insert);
        assert_eq!((res.hunks[2].right_start, res.hunks[2].right_end), (4, 5));
    }

    #[test]
    fn test_char_level_refinement_inside_identifiers_and_cjk() {
        // Identifier partial change: "Name" vs "Age" shares trailing 'e', so only "Nam" vs "Ag" highlights!
        let res_code = compute_two_way_diff(
            "const userName = getUserName(123);",
            "const userAge = getUserAge(124);",
            &DiffOptions::default(),
        );
        assert_eq!(res_code.hunks.len(), 1);
        assert_eq!(
            res_code.hunks[0].left_inline,
            vec![
                InlineSpan {
                    line: 0,
                    from_col: 10,
                    to_col: 13
                }, // Nam
                InlineSpan {
                    line: 0,
                    from_col: 24,
                    to_col: 27
                }, // Nam
                InlineSpan {
                    line: 0,
                    from_col: 31,
                    to_col: 32
                }, // 3
            ]
        );
        assert_eq!(
            res_code.hunks[0].right_inline,
            vec![
                InlineSpan {
                    line: 0,
                    from_col: 10,
                    to_col: 12
                }, // Ag
                InlineSpan {
                    line: 0,
                    from_col: 23,
                    to_col: 25
                }, // Ag
                InlineSpan {
                    line: 0,
                    from_col: 29,
                    to_col: 30
                }, // 4
            ]
        );

        // CJK character-by-character highlighting
        let res_cjk =
            compute_two_way_diff("这是测试代码A", "这是调试代码B", &DiffOptions::default());
        assert_eq!(
            res_cjk.hunks[0].left_inline,
            vec![
                InlineSpan {
                    line: 0,
                    from_col: 2,
                    to_col: 3
                }, // 测
                InlineSpan {
                    line: 0,
                    from_col: 6,
                    to_col: 7
                }, // A
            ]
        );
        assert_eq!(
            res_cjk.hunks[0].right_inline,
            vec![
                InlineSpan {
                    line: 0,
                    from_col: 2,
                    to_col: 3
                }, // 调
                InlineSpan {
                    line: 0,
                    from_col: 6,
                    to_col: 7
                }, // B
            ]
        );
    }

    #[test]
    fn test_ignore_whitespace_policies() {
        let left = "fn main() {\n  let x = 1;\n\n}";
        let right = "fn main() {\n    let  x=1;\n}";

        let strict = compute_two_way_diff(left, right, &DiffOptions::default());
        assert!(!strict.hunks.is_empty());

        let ignore_ws_empty = compute_two_way_diff(
            left,
            right,
            &DiffOptions {
                ignore_policy: IgnorePolicy::IgnoreWhitespaceAndEmpty,
                ..Default::default()
            },
        );
        assert!(ignore_ws_empty.hunks.is_empty());
    }

    #[test]
    fn test_utf16_inline_offsets_for_cjk_and_emoji() {
        let left = "你好 🚀 world";
        let right = "你好 🚀 rust";
        let res = compute_two_way_diff(
            left,
            right,
            &DiffOptions {
                highlight_policy: HighlightPolicy::Words,
                ..Default::default()
            },
        );
        assert_eq!(res.hunks.len(), 1);
        // "你好 " = 3 UTF-16 units, "🚀" = 2 UTF-16 units, " " = 1 UTF-16 unit => col 6
        assert_eq!(
            res.hunks[0].left_inline,
            vec![InlineSpan {
                line: 0,
                from_col: 6,
                to_col: 11
            }]
        );
        assert_eq!(
            res.hunks[0].right_inline,
            vec![InlineSpan {
                line: 0,
                from_col: 6,
                to_col: 10
            }]
        );
    }

    #[test]
    fn test_boundary_beautification_aligns_inserted_function() {
        let left = "fn a() {\n    1\n}\n\nfn c() {\n    3\n}";
        let right = "fn a() {\n    1\n}\n\nfn b() {\n    2\n}\n\nfn c() {\n    3\n}";
        let res = compute_two_way_diff(left, right, &DiffOptions::default());
        assert_eq!(res.hunks.len(), 1);
        assert_eq!(res.hunks[0].kind, HunkKind::Insert);
        // Should cleanly align at blank line boundary instead of splitting `}`
        assert!(res.hunks[0].right_start == 3 || res.hunks[0].right_start == 4);
        assert_eq!(res.hunks[0].right_end - res.hunks[0].right_start, 4);
    }

    #[test]
    fn test_empty_file_to_non_empty() {
        let res = compute_two_way_diff("", "a\nb", &DiffOptions::default());
        assert_eq!(res.hunks.len(), 1);
        assert_eq!(res.hunks[0].kind, HunkKind::Insert);
        assert_eq!((res.hunks[0].left_start, res.hunks[0].left_end), (0, 0));
        assert_eq!((res.hunks[0].right_start, res.hunks[0].right_end), (0, 2));
    }
}
