import { createRowId, MAX_BUTTONS_PER_ROW } from "./postButtons.ts";
import type { PostButton, PostButtonRow } from "../types/studio.ts";

export const PREVIEW_NEW_ROW_ID = "__dnd_new_row__";

/**
 * Horizontal threshold ratio (0..1 of the target row's button track width) that
 * separates vertical standalone-row reordering (left) from merging into an
 * existing row (right), with hysteresis to prevent edge flicker.
 */
export const MERGE_ENTER_REL_X = 0.5;
export const MERGE_EXIT_REL_X = 0.42;

export interface DragLayoutSnapshot {
  listTop: number;
  initialScrollTop: number;
  rowLeft: number;
  rowRight: number;
  rowHeight: number;
  rowGap: number;
}

export type ButtonDropTarget =
  | { kind: "new-row"; insertAt: number }
  | { kind: "merge-row"; targetRowId: string; insertIndex: number }
  | { kind: "reorder-in-row"; rowId: string; insertIndex: number };

export interface LiveButtonDragContext {
  sourceRowId: string;
  sourceRowIndex: number;
  sourceRowItemCount: number;
  origRowCount: number;
  baseRows: PostButtonRow[];
  layout: DragLayoutSnapshot;
  currentScrollTop: number;
  startX: number;
  clientX: number;
  clientY: number;
  prevTarget: ButtonDropTarget;
  maxButtonsPerRow?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function sameDropTarget(a: ButtonDropTarget, b: ButtonDropTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "new-row" && b.kind === "new-row") {
    return a.insertAt === b.insertAt;
  }
  if (a.kind === "merge-row" && b.kind === "merge-row") {
    return a.targetRowId === b.targetRowId && a.insertIndex === b.insertIndex;
  }
  if (a.kind === "reorder-in-row" && b.kind === "reorder-in-row") {
    return a.rowId === b.rowId && a.insertIndex === b.insertIndex;
  }
  return false;
}

export function extractBaseRows(
  rows: PostButtonRow[],
  dragId: string,
): PostButtonRow[] {
  const out: PostButtonRow[] = [];
  for (const r of rows) {
    const remaining = r.items.filter((b) => b.id !== dragId);
    if (remaining.length > 0) {
      out.push({ id: r.id, items: remaining });
    }
  }
  return out;
}

export function resolveLiveButtonTarget(
  ctx: LiveButtonDragContext,
): ButtonDropTarget {
  const { baseRows, layout } = ctx;
  const n = baseRows.length;
  if (n === 0) return { kind: "new-row", insertAt: 0 };

  const maxPerRow = ctx.maxButtonsPerRow ?? MAX_BUTTONS_PER_ROW;
  const stride = Math.max(1, layout.rowHeight + layout.rowGap);
  const rowWidth = Math.max(1, layout.rowRight - layout.rowLeft);
  const contentY =
    ctx.clientY - layout.listTop + (ctx.currentScrollTop - layout.initialScrollTop);
  const relX = (ctx.clientX - layout.rowLeft) / rowWidth;
  const dx = ctx.clientX - ctx.startX;

  // 1. Intra-row horizontal reorder when staying vertically inside a multi-button source row
  if (ctx.sourceRowItemCount > 1) {
    const sourceTop = ctx.sourceRowIndex * stride;
    const sourceBottom = sourceTop + layout.rowHeight;
    const stickyY = ctx.prevTarget.kind === "reorder-in-row" ? 4 : 0;
    if (contentY >= sourceTop - stickyY && contentY <= sourceBottom + stickyY) {
      const insertIndex = Math.floor(
        clamp(relX, 0, 0.9999) * ctx.sourceRowItemCount,
      );
      return {
        kind: "reorder-in-row",
        rowId: ctx.sourceRowId,
        insertIndex,
      };
    }
  }

  // 2. Horizontal merge into an existing row when pulled right past the 50% boundary
  const baseEnterDx = clamp(rowWidth * 0.12, 32, 48);
  const availableRight = Math.max(0, layout.rowRight - ctx.startX);
  const enterDx = Math.min(baseEnterDx, Math.max(8, availableRight * 0.6));

  const wasMerging = ctx.prevTarget.kind === "merge-row";
  const passesHorizontal = wasMerging
    ? relX >= MERGE_EXIT_REL_X && dx >= enterDx * 0.4
    : relX >= MERGE_ENTER_REL_X && dx >= enterDx;

  const maxVisibleRows = Math.max(
    ctx.origRowCount,
    n + (ctx.sourceRowItemCount > 1 ? 1 : 0),
  );
  const listBottom = maxVisibleRows * stride - layout.rowGap;
  if (passesHorizontal && contentY >= -6 && contentY <= listBottom + 8) {
    const rawIdx = Math.floor((contentY + layout.rowGap / 2) / stride);
    const targetIdx = clamp(rawIdx, 0, n - 1);
    const targetRow = baseRows[targetIdx];

    if (
      targetRow &&
      targetRow.id !== ctx.sourceRowId &&
      targetRow.items.length < maxPerRow
    ) {
      let insertIndex = targetRow.items.length;
      if (targetRow.items.length === 1) {
        insertIndex = 1;
      } else {
        let countBefore = 0;
        for (let i = 0; i < targetRow.items.length; i++) {
          const center =
            layout.rowLeft + ((i + 0.5) / targetRow.items.length) * rowWidth;
          if (center < ctx.clientX) countBefore++;
        }
        insertIndex = clamp(countBefore, 1, targetRow.items.length);
      }

      return {
        kind: "merge-row",
        targetRowId: targetRow.id,
        insertIndex,
      };
    }
  }

  // 3. Default: vertical standalone-row positioning.
  // When splitting out of a multi-button row, split against baseRows midpoints so
  // inserting directly above sourceRowIndex (e.g. [[c], [a,b]] -> [[c], [a], [b]]) is reachable.
  const insertAt =
    ctx.sourceRowItemCount > 1
      ? clamp(Math.floor((contentY + stride - layout.rowHeight / 2) / stride), 0, n)
      : clamp(Math.floor((contentY + layout.rowGap / 2) / stride), 0, n);
  return { kind: "new-row", insertAt };
}

export function buildPreviewRows(
  baseRows: PostButtonRow[],
  dragged: PostButton,
  sourceRowId: string,
  sourceRowItemCount: number,
  target: ButtonDropTarget,
): PostButtonRow[] {
  if (target.kind === "reorder-in-row" || target.kind === "merge-row") {
    const targetRowId =
      target.kind === "reorder-in-row" ? target.rowId : target.targetRowId;
    return baseRows.map((row) => {
      if (row.id !== targetRowId) return row;
      const idx = clamp(target.insertIndex, 0, row.items.length);
      return {
        id: row.id,
        items: [...row.items.slice(0, idx), dragged, ...row.items.slice(idx)],
      };
    });
  }

  const idx = clamp(target.insertAt, 0, baseRows.length);
  const newRowId =
    sourceRowItemCount === 1 ? sourceRowId : PREVIEW_NEW_ROW_ID;
  const inserted: PostButtonRow = { id: newRowId, items: [dragged] };
  return [...baseRows.slice(0, idx), inserted, ...baseRows.slice(idx)];
}

export function finalizePreviewRows(
  previewRows: PostButtonRow[],
): PostButtonRow[] {
  return previewRows.map((row) =>
    row.id === PREVIEW_NEW_ROW_ID ? { id: createRowId(), items: row.items } : row,
  );
}

export function rowsLayoutEqual(
  a: PostButtonRow[],
  b: PostButtonRow[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].items.length !== b[i].items.length) return false;
    for (let j = 0; j < a[i].items.length; j++) {
      if (a[i].items[j].id !== b[i].items[j].id) return false;
    }
  }
  return true;
}

export function resolveLiveRowIndex(
  clientY: number,
  layout: DragLayoutSnapshot,
  currentScrollTop: number,
  rowCount: number,
): number {
  if (rowCount <= 1) return 0;
  const stride = Math.max(1, layout.rowHeight + layout.rowGap);
  const contentY =
    clientY - layout.listTop + (currentScrollTop - layout.initialScrollTop);
  return clamp(Math.floor((contentY + layout.rowGap / 2) / stride), 0, rowCount - 1);
}

export function moveRowToIndex(
  rows: PostButtonRow[],
  sourceRowId: string,
  targetIndex: number,
): PostButtonRow[] {
  const from = rows.findIndex((r) => r.id === sourceRowId);
  if (from < 0) return rows;
  const to = clamp(targetIndex, 0, rows.length - 1);
  if (from === to) return rows;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
