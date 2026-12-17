use serde::{Deserialize, Serialize};
use similar::{Algorithm, DiffOp, TextDiff};

use super::two_way::{compute_inline_spans, DiffAlgorithm, DiffOptions, IgnorePolicy, InlineSpan};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MergeConflictKind {
    LeftOnly,
    RightOnly,
    BothSame,
    Conflict,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MergeChunk {
    pub id: usize,
    pub kind: MergeConflictKind,
    pub base_start: usize,
    pub base_end: usize,
    pub left_start: usize,
    pub left_end: usize,
    pub right_start: usize,
    pub right_end: usize,
    pub left_inline: Vec<InlineSpan>,
    pub base_inline: Vec<InlineSpan>,
    pub right_inline: Vec<InlineSpan>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MergeStats {
    pub total_chunks: usize,
    pub conflicts: usize,
    pub left_only: usize,
    pub right_only: usize,
    pub both_same: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeResult {
    pub chunks: Vec<MergeChunk>,
    pub stats: MergeStats,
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

#[derive(Debug, Clone)]
struct SideChange {
    base_start: usize,
    base_end: usize,
    side_start: usize,
    side_end: usize,
}

fn compute_base_to_side_changes(
    base_norm: &[String],
    side_norm: &[String],
    alg: Algorithm,
) -> Vec<SideChange> {
    let base_refs: Vec<&str> = base_norm.iter().map(|s| s.as_str()).collect();
    let side_refs: Vec<&str> = side_norm.iter().map(|s| s.as_str()).collect();
    let diff = TextDiff::configure()
        .algorithm(alg)
        .diff_slices(&base_refs, &side_refs);

    let mut changes = Vec::new();
    for op in diff.ops() {
        match *op {
            DiffOp::Equal { .. } => {}
            DiffOp::Delete {
                old_index,
                old_len,
                new_index,
            } => changes.push(SideChange {
                base_start: old_index,
                base_end: old_index + old_len,
                side_start: new_index,
                side_end: new_index,
            }),
            DiffOp::Insert {
                old_index,
                new_index,
                new_len,
            } => changes.push(SideChange {
                base_start: old_index,
                base_end: old_index,
                side_start: new_index,
                side_end: new_index + new_len,
            }),
            DiffOp::Replace {
                old_index,
                old_len,
                new_index,
                new_len,
            } => changes.push(SideChange {
                base_start: old_index,
                base_end: old_index + old_len,
                side_start: new_index,
                side_end: new_index + new_len,
            }),
        }
    }
    changes
}

/// Maps a base line range `[bs, be)` into the corresponding side line range `[ss, se)`
/// given sorted non-overlapping `SideChange`s from `base -> side`.
fn map_base_range_to_side(bs: usize, be: usize, changes: &[SideChange]) -> (usize, usize) {
    let mut delta: isize = 0;
    let mut ss: Option<usize> = None;

    for ch in changes {
        if ch.base_end < bs || (ch.base_end == bs && ch.base_start < bs) {
            delta += (ch.side_end as isize - ch.side_start as isize)
                - (ch.base_end as isize - ch.base_start as isize);
            continue;
        }
        if ch.base_start == bs && ch.base_end == bs {
            if ss.is_none() {
                ss = Some(ch.side_start);
            }
            delta += ch.side_end as isize - ch.side_start as isize;
            continue;
        }
        if ch.base_start > be || (ch.base_start == be && ch.base_end > be) {
            break;
        }
        if ss.is_none() {
            if bs <= ch.base_start {
                ss = Some((bs as isize + delta) as usize);
            } else {
                ss = Some(ch.side_start);
            }
        }
        delta += (ch.side_end as isize - ch.side_start as isize)
            - (ch.base_end as isize - ch.base_start as isize);
    }

    let start = ss.unwrap_or_else(|| (bs as isize + delta) as usize);
    let end = (be as isize + delta) as usize;
    (start, end.max(start))
}

fn slices_equal(a: &[String], b: &[String]) -> bool {
    a.len() == b.len() && a.iter().zip(b.iter()).all(|(x, y)| x == y)
}

fn merge_overlapping_spans(mut spans: Vec<InlineSpan>) -> Vec<InlineSpan> {
    if spans.len() <= 1 {
        return spans;
    }
    spans.sort_by_key(|s| (s.line, s.from_col, s.to_col));
    let mut merged: Vec<InlineSpan> = Vec::with_capacity(spans.len());
    for s in spans {
        if let Some(last) = merged.last_mut() {
            if last.line == s.line && s.from_col <= last.to_col {
                last.to_col = last.to_col.max(s.to_col);
                continue;
            }
        }
        merged.push(s);
    }
    merged
}

/// Computes IntelliJ IDEA / diff3-style three-way merge chunks from `(local, base, remote)`
/// including per-character / per-word inline highlight spans.
pub fn compute_three_way_merge(
    local_text: &str,
    base_text: &str,
    remote_text: &str,
    options: &DiffOptions,
) -> MergeResult {
    let local_raw = split_lines(local_text);
    let base_raw = split_lines(base_text);
    let remote_raw = split_lines(remote_text);

    let local_norm: Vec<String> = local_raw
        .iter()
        .map(|l| normalize_line(l, options.ignore_policy))
        .collect();
    let base_norm: Vec<String> = base_raw
        .iter()
        .map(|l| normalize_line(l, options.ignore_policy))
        .collect();
    let remote_norm: Vec<String> = remote_raw
        .iter()
        .map(|l| normalize_line(l, options.ignore_policy))
        .collect();

    let alg = match options.algorithm {
        DiffAlgorithm::Patience => Algorithm::Patience,
        DiffAlgorithm::Myers => Algorithm::Myers,
    };

    let left_changes = compute_base_to_side_changes(&base_norm, &local_norm, alg);
    let right_changes = compute_base_to_side_changes(&base_norm, &remote_norm, alg);

    let mut raw_intervals: Vec<(usize, usize)> =
        Vec::with_capacity(left_changes.len() + right_changes.len());
    for c in &left_changes {
        raw_intervals.push((c.base_start, c.base_end));
    }
    for c in &right_changes {
        raw_intervals.push((c.base_start, c.base_end));
    }
    raw_intervals.sort_by_key(|&(s, e)| (s, e));

    let mut merged_intervals: Vec<(usize, usize)> = Vec::new();
    for (s, e) in raw_intervals {
        if let Some(last) = merged_intervals.last_mut() {
            if s < last.1 || (s == last.1 && (s == e || last.0 == last.1)) {
                last.1 = last.1.max(e);
                continue;
            }
        }
        merged_intervals.push((s, e));
    }

    let mut chunks = Vec::with_capacity(merged_intervals.len());
    let mut conflicts = 0usize;
    let mut left_only = 0usize;
    let mut right_only = 0usize;
    let mut both_same = 0usize;

    for (bs, be) in merged_intervals {
        let (ls, le) = map_base_range_to_side(bs, be, &left_changes);
        let (rs, re) = map_base_range_to_side(bs, be, &right_changes);

        let base_slice = &base_norm[bs..be];
        let left_slice = &local_norm[ls..le];
        let right_slice = &remote_norm[rs..re];

        let left_changed = !slices_equal(base_slice, left_slice);
        let right_changed = !slices_equal(base_slice, right_slice);

        if !left_changed && !right_changed {
            continue;
        }

        let kind = match (left_changed, right_changed) {
            (true, false) => {
                left_only += 1;
                MergeConflictKind::LeftOnly
            }
            (false, true) => {
                right_only += 1;
                MergeConflictKind::RightOnly
            }
            (true, true) => {
                if slices_equal(left_slice, right_slice) {
                    both_same += 1;
                    MergeConflictKind::BothSame
                } else {
                    conflicts += 1;
                    MergeConflictKind::Conflict
                }
            }
            (false, false) => unreachable!(),
        };

        let raw_base = &base_raw[bs..be];
        let raw_left = &local_raw[ls..le];
        let raw_right = &remote_raw[rs..re];

        let (left_inline, base_inline, right_inline) = match kind {
            MergeConflictKind::LeftOnly => {
                if !raw_base.is_empty() && !raw_left.is_empty() {
                    let (b_sp, l_sp) = compute_inline_spans(raw_base, bs, raw_left, ls, options);
                    (l_sp, b_sp, Vec::new())
                } else {
                    (Vec::new(), Vec::new(), Vec::new())
                }
            }
            MergeConflictKind::RightOnly => {
                if !raw_base.is_empty() && !raw_right.is_empty() {
                    let (b_sp, r_sp) = compute_inline_spans(raw_base, bs, raw_right, rs, options);
                    (Vec::new(), b_sp, r_sp)
                } else {
                    (Vec::new(), Vec::new(), Vec::new())
                }
            }
            MergeConflictKind::BothSame => {
                if !raw_base.is_empty() && !raw_left.is_empty() {
                    let (b_sp, l_sp) = compute_inline_spans(raw_base, bs, raw_left, ls, options);
                    let (_, r_sp) = compute_inline_spans(raw_base, bs, raw_right, rs, options);
                    (l_sp, b_sp, r_sp)
                } else {
                    (Vec::new(), Vec::new(), Vec::new())
                }
            }
            MergeConflictKind::Conflict => {
                if !raw_base.is_empty() {
                    let (bl_sp, l_sp) = if !raw_left.is_empty() {
                        compute_inline_spans(raw_base, bs, raw_left, ls, options)
                    } else {
                        (Vec::new(), Vec::new())
                    };
                    let (br_sp, r_sp) = if !raw_right.is_empty() {
                        compute_inline_spans(raw_base, bs, raw_right, rs, options)
                    } else {
                        (Vec::new(), Vec::new())
                    };
                    let mut combined_base = bl_sp;
                    combined_base.extend(br_sp);
                    (l_sp, merge_overlapping_spans(combined_base), r_sp)
                } else if !raw_left.is_empty() && !raw_right.is_empty() {
                    // Add/add conflict (empty base): highlight inline differences between Local and Remote
                    let (l_sp, r_sp) = compute_inline_spans(raw_left, ls, raw_right, rs, options);
                    (l_sp, Vec::new(), r_sp)
                } else {
                    (Vec::new(), Vec::new(), Vec::new())
                }
            }
        };

        chunks.push(MergeChunk {
            id: chunks.len(),
            kind,
            base_start: bs,
            base_end: be,
            left_start: ls,
            left_end: le,
            right_start: rs,
            right_end: re,
            left_inline,
            base_inline,
            right_inline,
        });
    }

    let stats = MergeStats {
        total_chunks: chunks.len(),
        conflicts,
        left_only,
        right_only,
        both_same,
    };

    MergeResult { chunks, stats }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_three_way_left_right_both_and_conflict() {
        let base = "line1\nctx1\nline2\nctx2\nline3\nctx3\nline4\nctx4";
        let local = "line1_local\nctx1\nline2\nctx2\nline3_both\nctx3\nline4_L\nctx4";
        let remote = "line1\nctx1\nline2_remote\nctx2\nline3_both\nctx3\nline4_R\nctx4";

        let res = compute_three_way_merge(local, base, remote, &DiffOptions::default());
        assert_eq!(res.chunks.len(), 4);
        assert_eq!(res.chunks[0].kind, MergeConflictKind::LeftOnly);
        assert_eq!(res.chunks[1].kind, MergeConflictKind::RightOnly);
        assert_eq!(res.chunks[2].kind, MergeConflictKind::BothSame);
        assert_eq!(res.chunks[3].kind, MergeConflictKind::Conflict);
        assert_eq!(res.stats.conflicts, 1);
        assert_eq!(res.stats.left_only, 1);
        assert_eq!(res.stats.right_only, 1);
        assert_eq!(res.stats.both_same, 1);
        // Verify inline char spans were generated for Conflict & LeftOnly/RightOnly
        assert!(!res.chunks[0].left_inline.is_empty());
        assert!(!res.chunks[1].right_inline.is_empty());
        assert!(!res.chunks[3].left_inline.is_empty());
        assert!(!res.chunks[3].right_inline.is_empty());
    }

    #[test]
    fn test_three_way_same_point_insert_conflict() {
        let base = "a\nb";
        let local = "a\nleft_added\nb";
        let remote = "a\nright_added\nb";

        let res = compute_three_way_merge(local, base, remote, &DiffOptions::default());
        assert_eq!(res.chunks.len(), 1);
        assert_eq!(res.chunks[0].kind, MergeConflictKind::Conflict);
        assert_eq!((res.chunks[0].base_start, res.chunks[0].base_end), (1, 1));
        assert_eq!((res.chunks[0].left_start, res.chunks[0].left_end), (1, 2));
        assert_eq!((res.chunks[0].right_start, res.chunks[0].right_end), (1, 2));
        // Empty base add/add conflict highlights "left" vs "right"
        assert!(!res.chunks[0].left_inline.is_empty());
        assert!(!res.chunks[0].right_inline.is_empty());
    }

    #[test]
    fn test_three_way_add_add_empty_base() {
        let base = "";
        let local = "fn foo() {}\n";
        let remote = "fn bar() {}\n";
        let res = compute_three_way_merge(local, base, remote, &DiffOptions::default());
        assert_eq!(res.chunks.len(), 1);
        assert_eq!(res.chunks[0].kind, MergeConflictKind::Conflict);
        assert_eq!((res.chunks[0].base_start, res.chunks[0].base_end), (0, 0));
    }
}
