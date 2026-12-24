<script lang="ts">
  import { onDestroy } from "svelte";
  import { flip } from "svelte/animate";
  import { cubicOut } from "svelte/easing";
  import GripVertical from "@lucide/svelte/icons/grip-vertical";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Copy from "@lucide/svelte/icons/copy";
  import Plus from "@lucide/svelte/icons/plus";
  import {
    countButtons,
    MAX_BUTTONS_PER_ROW,
  } from "../../../shared/lib/postButtons";
  import {
    buildPreviewRows,
    extractBaseRows,
    finalizePreviewRows,
    moveRowToIndex,
    resolveLiveButtonTarget,
    resolveLiveRowIndex,
    rowsLayoutEqual,
    sameDropTarget,
    type ButtonDropTarget,
    type DragLayoutSnapshot,
  } from "../../../shared/lib/postButtonsDnd";
  import type { PostButton, PostButtonRow } from "../../../shared/types/studio";

  const flipDurationMs = 180;

  let {
    rows = $bindable<PostButtonRow[]>([]),
    isDragging = $bindable(false),
    disabledByAlbum = false,
    onAddNewRow,
    onAddToRow,
    onEdit,
    onChange,
  }: {
    rows: PostButtonRow[];
    isDragging?: boolean;
    disabledByAlbum?: boolean;
    onAddNewRow: () => void;
    onAddToRow: (rowId: string) => void;
    onEdit: (button: PostButton) => void;
    onChange: (next: PostButtonRow[]) => void;
  } = $props();

  interface PendingDrag {
    kind: "button" | "row";
    fromHandle: boolean;
    btn: PostButton | null;
    row: PostButtonRow;
    rowIndex: number;
    pointerId: number | null;
    touchId: number | null;
    startX: number;
    startY: number;
    grabOffsetX: number;
    grabOffsetY: number;
    width: number;
    height: number;
    isScrollable: boolean;
    holdTimer: ReturnType<typeof setTimeout> | null;
  }

  let rowsListEl = $state<HTMLDivElement | null>(null);
  let ghostEl = $state<HTMLDivElement | null>(null);

  let dragKind = $state<"none" | "button" | "row">("none");
  let dragBtn = $state<PostButton | null>(null);
  let dragRow = $state<PostButtonRow | null>(null);
  let dragIsDense = $state(false);
  let dropTarget = $state<ButtonDropTarget>({ kind: "new-row", insertAt: 0 });
  let rowTargetIndex = $state<number>(0);
  let ghostWidth = $state(0);
  let ghostHeight = $state(0);
  let lockedListMinHeight = $state<number | null>(null);

  // Non-reactive per-drag session data (no reactive churn on pointermove!)
  let pending: PendingDrag | null = null;
  let activePointerId: number | null = null;
  let activeTouchId: number | null = null;
  let dragSnapshot: DragLayoutSnapshot | null = null;
  let dragBaseRows: PostButtonRow[] = [];
  let dragOrigRows: PostButtonRow[] = [];
  let dragSourceRowId = "";
  let dragSourceRowIndex = -1;
  let dragSourceRowItemCount = 0;
  let dragStartX = 0;
  let grabOffsetX = 0;
  let grabOffsetY = 0;
  let lastClientX = 0;
  let lastClientY = 0;
  let autoScrollFrame = 0;
  let autoScrollDir = 0;
  let suppressClick = false;
  let suppressClickTimer: ReturnType<typeof setTimeout> | null = null;
  let windowListenersAttached = false;

  const totalButtons = $derived(countButtons(rows));
  const canDragButtons = $derived(totalButtons > 1);

  // Live preview rows that physically animate via `animate:flip` while dragging
  const displayRows = $derived.by<PostButtonRow[]>(() => {
    if (dragKind === "button" && dragBtn) {
      return buildPreviewRows(
        dragBaseRows,
        dragBtn,
        dragSourceRowId,
        dragSourceRowItemCount,
        dropTarget,
      );
    }
    if (dragKind === "row" && dragRow) {
      return moveRowToIndex(dragOrigRows, dragRow.id, rowTargetIndex);
    }
    return rows;
  });

  const showRowHandles = $derived(rows.length > 1);
  const showInlineGrip = $derived(rows.length === 1 && canDragButtons);

  const mergeTargetRowId = $derived(
    dragKind === "button" && dropTarget.kind === "merge-row"
      ? dropTarget.targetRowId
      : null,
  );

  const dragHintText = $derived.by(() => {
    if (dragKind === "row") return "Переместите ряд вверх или вниз";
    if (dragKind !== "button") return "";
    if (dropTarget.kind === "merge-row") return "Отпустите — встанет в этот ряд";
    if (dropTarget.kind === "reorder-in-row") return "Отпустите — порядок в ряду";
    return "Вверх/вниз — порядок · вправо на ряд — объединить";
  });

  $effect(() => {
    isDragging = dragKind !== "none";
  });

  // Sync initial GPU transform as soon as ghostEl mounts
  $effect(() => {
    if (ghostEl && dragKind !== "none") {
      applyGhostTransform(
        lastClientX - grabOffsetX,
        lastClientY - grabOffsetY,
        dragKind === "button" && dropTarget.kind === "merge-row",
      );
    }
  });

  function applyGhostTransform(x: number, y: number, isMerging: boolean) {
    if (!ghostEl) return;
    const scale = isMerging ? 0.96 : 1.02;
    ghostEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) scale(${scale})`;
  }

  function hapticTick(ms = 8) {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(ms);
      } catch {
        // ignore unsupported environments
      }
    }
  }

  function armClickSuppression(withTimeout: boolean) {
    suppressClick = true;
    if (suppressClickTimer) {
      clearTimeout(suppressClickTimer);
      suppressClickTimer = null;
    }
    if (withTimeout) {
      suppressClickTimer = setTimeout(() => {
        suppressClick = false;
        suppressClickTimer = null;
      }, 80);
    }
  }

  function captureLayoutSnapshot(sourceRowEl: HTMLElement): DragLayoutSnapshot {
    const listRect = rowsListEl?.getBoundingClientRect();
    const rowEls = rowsListEl
      ? Array.from(rowsListEl.querySelectorAll<HTMLElement>("[data-row-id]"))
      : [];
    // Prefer a mergeable (< MAX_BUTTONS_PER_ROW) row for horizontal bounds so a full 4-button
    // row at index 0 doesn't skew the 50% threshold for narrower 1..3-button rows.
    const refRowEl =
      rowEls.find((el) => {
        const id = el.dataset.rowId;
        const r = rows.find((row) => row.id === id);
        return Boolean(r && r.items.length < MAX_BUTTONS_PER_ROW);
      }) ?? rowEls[0];
    const refItemsEl =
      refRowEl?.querySelector<HTMLElement>(".row-items") ??
      sourceRowEl.querySelector<HTMLElement>(".row-items") ??
      sourceRowEl;
    const itemsRect = refItemsEl.getBoundingClientRect();

    let rowHeight = itemsRect.height || 38;
    let rowGap = 6;
    if (rowEls.length >= 2) {
      const r0 = rowEls[0].getBoundingClientRect();
      const r1 = rowEls[1].getBoundingClientRect();
      rowHeight = r0.height || rowHeight;
      const measuredGap = r1.top - r0.bottom;
      if (measuredGap >= 0 && measuredGap <= 32) {
        rowGap = measuredGap;
      }
    }

    const firstRowTop = rowEls[0]?.getBoundingClientRect().top ?? listRect?.top ?? 0;

    return {
      listTop: firstRowTop,
      initialScrollTop: rowsListEl?.scrollTop ?? 0,
      rowLeft: itemsRect.left,
      rowRight: itemsRect.right,
      rowHeight,
      rowGap,
    };
  }

  function stopAutoScroll() {
    autoScrollDir = 0;
    if (autoScrollFrame) {
      cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = 0;
    }
  }

  function runAutoScroll() {
    if (dragKind === "none" || !rowsListEl || autoScrollDir === 0) {
      stopAutoScroll();
      return;
    }
    const before = rowsListEl.scrollTop;
    rowsListEl.scrollTop += autoScrollDir * 6;
    if (rowsListEl.scrollTop !== before) {
      evaluateTarget(lastClientX, lastClientY);
    }
    autoScrollFrame = requestAnimationFrame(runAutoScroll);
  }

  function updateAutoScrollEdge(clientY: number) {
    if (!rowsListEl || rowsListEl.scrollHeight <= rowsListEl.clientHeight + 1) {
      stopAutoScroll();
      return;
    }
    const rect = rowsListEl.getBoundingClientRect();
    const edge = 28;
    let dir = 0;
    if (clientY >= rect.top - edge && clientY < rect.top + edge) {
      dir = -1;
    } else if (clientY <= rect.bottom + edge && clientY > rect.bottom - edge) {
      dir = 1;
    }

    if (dir === 0) {
      stopAutoScroll();
    } else if (dir !== autoScrollDir) {
      autoScrollDir = dir;
      if (!autoScrollFrame) {
        autoScrollFrame = requestAnimationFrame(runAutoScroll);
      }
    }
  }

  function evaluateTarget(clientX: number, clientY: number) {
    if (!dragSnapshot) return;
    const currentScrollTop = rowsListEl?.scrollTop ?? dragSnapshot.initialScrollTop;

    if (dragKind === "button") {
      const nextTarget = resolveLiveButtonTarget({
        sourceRowId: dragSourceRowId,
        sourceRowIndex: dragSourceRowIndex,
        sourceRowItemCount: dragSourceRowItemCount,
        origRowCount: dragOrigRows.length,
        baseRows: dragBaseRows,
        layout: dragSnapshot,
        currentScrollTop,
        startX: dragStartX,
        clientX,
        clientY,
        prevTarget: dropTarget,
        maxButtonsPerRow: MAX_BUTTONS_PER_ROW,
      });

      if (!sameDropTarget(nextTarget, dropTarget)) {
        if (
          (nextTarget.kind === "merge-row") !== (dropTarget.kind === "merge-row") &&
          activeTouchId !== null
        ) {
          hapticTick(8);
        }
        dropTarget = nextTarget;
      }
      applyGhostTransform(
        clientX - grabOffsetX,
        clientY - grabOffsetY,
        dropTarget.kind === "merge-row",
      );
    } else if (dragKind === "row") {
      const nextIdx = resolveLiveRowIndex(
        clientY,
        dragSnapshot,
        currentScrollTop,
        dragOrigRows.length,
      );
      if (nextIdx !== rowTargetIndex) {
        rowTargetIndex = nextIdx;
      }
      applyGhostTransform(clientX - grabOffsetX, clientY - grabOffsetY, false);
    }
  }

  function updateDragPosition(clientX: number, clientY: number) {
    lastClientX = clientX;
    lastClientY = clientY;
    evaluateTarget(clientX, clientY);
    updateAutoScrollEdge(clientY);
  }

  function attachWindowListeners() {
    if (windowListenersAttached) return;
    windowListenersAttached = true;
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerCancel);
    window.addEventListener("touchmove", handleWindowTouchMove, { passive: false });
    window.addEventListener("touchend", handleWindowTouchEnd, { passive: false });
    window.addEventListener("touchcancel", handleWindowCancel);
    window.addEventListener("keydown", handleWindowKeyDown);
    window.addEventListener("blur", handleWindowCancel);
  }

  function detachWindowListeners() {
    if (!windowListenersAttached) return;
    windowListenersAttached = false;
    window.removeEventListener("pointermove", handleWindowPointerMove);
    window.removeEventListener("pointerup", handleWindowPointerUp);
    window.removeEventListener("pointercancel", handleWindowPointerCancel);
    window.removeEventListener("touchmove", handleWindowTouchMove);
    window.removeEventListener("touchend", handleWindowTouchEnd);
    window.removeEventListener("touchcancel", handleWindowCancel);
    window.removeEventListener("keydown", handleWindowKeyDown);
    window.removeEventListener("blur", handleWindowCancel);
  }

  function clearPending() {
    if (pending?.holdTimer) {
      clearTimeout(pending.holdTimer);
    }
    pending = null;
  }

  function beginDragFromPending(clientX: number, clientY: number) {
    if (!pending) return;
    const p = pending;
    if (p.holdTimer) clearTimeout(p.holdTimer);
    pending = null;

    const sourceRowEl = rowsListEl?.querySelector<HTMLElement>(
      `[data-row-id="${CSS.escape(p.row.id)}"]`,
    );
    if (!sourceRowEl) {
      detachWindowListeners();
      return;
    }

    dragSnapshot = captureLayoutSnapshot(sourceRowEl);
    lockedListMinHeight = rowsListEl?.getBoundingClientRect().height ?? null;

    activePointerId = p.pointerId;
    activeTouchId = p.touchId;
    dragStartX = p.startX;
    grabOffsetX = p.grabOffsetX;
    grabOffsetY = p.grabOffsetY;
    lastClientX = clientX;
    lastClientY = clientY;
    ghostWidth = p.width;
    ghostHeight = p.height;

    dragOrigRows = rows;
    dragSourceRowId = p.row.id;
    dragSourceRowIndex = p.rowIndex;
    dragSourceRowItemCount = p.row.items.length;
    dragIsDense = p.row.items.length >= 3;

    if (p.kind === "button" && p.btn) {
      dragBaseRows = extractBaseRows(rows, p.btn.id);
      const colIdx = p.row.items.findIndex((b) => b.id === p.btn!.id);
      dropTarget =
        p.row.items.length > 1
          ? { kind: "reorder-in-row", rowId: p.row.id, insertIndex: Math.max(0, colIdx) }
          : { kind: "new-row", insertAt: p.rowIndex };
      dragBtn = p.btn;
      dragRow = null;
      dragKind = "button";
    } else {
      dragBaseRows = [];
      rowTargetIndex = p.rowIndex;
      dragRow = p.row;
      dragBtn = null;
      dragKind = "row";
    }

    armClickSuppression(false);
    if (activeTouchId !== null) hapticTick(10);
    evaluateTarget(clientX, clientY);
  }

  function finishDrag(commit: boolean) {
    clearPending();
    stopAutoScroll();

    const kind = dragKind;
    const finalRows =
      commit && kind !== "none" ? finalizePreviewRows(displayRows) : null;
    const origRows = dragOrigRows;

    dragKind = "none";
    dragBtn = null;
    dragRow = null;
    dragIsDense = false;
    dragSnapshot = null;
    dragBaseRows = [];
    dragOrigRows = [];
    dragSourceRowId = "";
    dragSourceRowIndex = -1;
    dragSourceRowItemCount = 0;
    lockedListMinHeight = null;
    activePointerId = null;
    activeTouchId = null;
    detachWindowListeners();

    if (kind !== "none") {
      armClickSuppression(true);
    }

    if (finalRows && !rowsLayoutEqual(finalRows, origRows)) {
      rows = finalRows;
      onChange(finalRows);
    }
  }

  function startPending(
    kind: "button" | "row",
    fromHandle: boolean,
    row: PostButtonRow,
    rowIndex: number,
    btn: PostButton | null,
    sourceEl: HTMLElement,
    clientX: number,
    clientY: number,
    pointerId: number | null,
    touchId: number | null,
  ) {
    clearPending();
    const rect = sourceEl.getBoundingClientRect();
    const isScrollable = Boolean(
      rowsListEl && rowsListEl.scrollHeight > rowsListEl.clientHeight + 1,
    );

    const p: PendingDrag = {
      kind,
      fromHandle,
      btn,
      row,
      rowIndex,
      pointerId,
      touchId,
      startX: clientX,
      startY: clientY,
      grabOffsetX: clientX - rect.left,
      grabOffsetY: clientY - rect.top,
      width: rect.width,
      height: rect.height,
      isScrollable,
      holdTimer: null,
    };

    if (touchId !== null) {
      const holdMs = fromHandle ? 90 : 150;
      p.holdTimer = setTimeout(() => {
        if (pending === p) {
          beginDragFromPending(lastClientX || p.startX, lastClientY || p.startY);
        }
      }, holdMs);
    }

    pending = p;
    lastClientX = clientX;
    lastClientY = clientY;
    attachWindowListeners();
  }

  function handleCardPointerDown(
    ev: PointerEvent,
    row: PostButtonRow,
    rowIndex: number,
    btn: PostButton,
  ) {
    if (!canDragButtons || ev.pointerType === "touch" || ev.button !== 0) return;
    if (dragKind !== "none") return;
    const cardEl = ev.currentTarget as HTMLElement;
    startPending(
      "button",
      false,
      row,
      rowIndex,
      btn,
      cardEl,
      ev.clientX,
      ev.clientY,
      ev.pointerId,
      null,
    );
  }

  function handleCardTouchStart(
    ev: TouchEvent,
    row: PostButtonRow,
    rowIndex: number,
    btn: PostButton,
  ) {
    if (!canDragButtons || ev.touches.length !== 1 || dragKind !== "none") return;
    const touch = ev.changedTouches[0];
    const cardEl = ev.currentTarget as HTMLElement;
    startPending(
      "button",
      false,
      row,
      rowIndex,
      btn,
      cardEl,
      touch.clientX,
      touch.clientY,
      null,
      touch.identifier,
    );
  }

  function handleRowHandlePointerDown(
    ev: PointerEvent,
    row: PostButtonRow,
    rowIndex: number,
  ) {
    if (rows.length <= 1 || ev.pointerType === "touch" || ev.button !== 0) return;
    if (dragKind !== "none") return;
    const handleEl = ev.currentTarget as HTMLElement;
    const rowItemsEl =
      handleEl.closest<HTMLElement>("[data-row-id]")?.querySelector<HTMLElement>(".row-items") ??
      handleEl;
    // On a 1-button row, dragging the grip handle acts as a button drag so you can also pull right to merge
    if (row.items.length === 1) {
      const cardEl =
        rowItemsEl.querySelector<HTMLElement>("[data-btn-id]") ?? rowItemsEl;
      startPending(
        "button",
        true,
        row,
        rowIndex,
        row.items[0],
        cardEl,
        ev.clientX,
        ev.clientY,
        ev.pointerId,
        null,
      );
      return;
    }
    startPending(
      "row",
      true,
      row,
      rowIndex,
      null,
      rowItemsEl,
      ev.clientX,
      ev.clientY,
      ev.pointerId,
      null,
    );
  }

  function handleRowHandleTouchStart(
    ev: TouchEvent,
    row: PostButtonRow,
    rowIndex: number,
  ) {
    if (rows.length <= 1 || ev.touches.length !== 1 || dragKind !== "none") return;
    const touch = ev.changedTouches[0];
    const handleEl = ev.currentTarget as HTMLElement;
    const rowItemsEl =
      handleEl.closest<HTMLElement>("[data-row-id]")?.querySelector<HTMLElement>(".row-items") ??
      handleEl;
    if (row.items.length === 1) {
      const cardEl =
        rowItemsEl.querySelector<HTMLElement>("[data-btn-id]") ?? rowItemsEl;
      startPending(
        "button",
        true,
        row,
        rowIndex,
        row.items[0],
        cardEl,
        touch.clientX,
        touch.clientY,
        null,
        touch.identifier,
      );
      return;
    }
    startPending(
      "row",
      true,
      row,
      rowIndex,
      null,
      rowItemsEl,
      touch.clientX,
      touch.clientY,
      null,
      touch.identifier,
    );
  }

  function handleRowHandleKeyDown(
    ev: KeyboardEvent,
    row: PostButtonRow,
    rowIndex: number,
  ) {
    if (rows.length <= 1) return;
    if (ev.key === "ArrowUp" && rowIndex > 0) {
      ev.preventDefault();
      const next = moveRowToIndex(rows, row.id, rowIndex - 1);
      if (next !== rows) {
        rows = next;
        onChange(next);
      }
    } else if (ev.key === "ArrowDown" && rowIndex < rows.length - 1) {
      ev.preventDefault();
      const next = moveRowToIndex(rows, row.id, rowIndex + 1);
      if (next !== rows) {
        rows = next;
        onChange(next);
      }
    }
  }

  function handleWindowPointerMove(ev: PointerEvent) {
    if (pending && pending.pointerId === ev.pointerId) {
      const dist = Math.hypot(ev.clientX - pending.startX, ev.clientY - pending.startY);
      if (dist >= 5) {
        beginDragFromPending(ev.clientX, ev.clientY);
      }
      return;
    }
    if (dragKind !== "none" && activePointerId === ev.pointerId) {
      ev.preventDefault();
      updateDragPosition(ev.clientX, ev.clientY);
    }
  }

  function handleWindowPointerUp(ev: PointerEvent) {
    if (pending && pending.pointerId === ev.pointerId) {
      clearPending();
      detachWindowListeners();
      return;
    }
    if (dragKind !== "none" && activePointerId === ev.pointerId) {
      updateDragPosition(ev.clientX, ev.clientY);
      finishDrag(true);
    }
  }

  function handleWindowPointerCancel(ev: PointerEvent) {
    if (pending && pending.pointerId === ev.pointerId) {
      clearPending();
      detachWindowListeners();
      return;
    }
    if (dragKind !== "none" && activePointerId === ev.pointerId) {
      finishDrag(false);
    }
  }

  function handleWindowTouchMove(ev: TouchEvent) {
    if (pending && pending.touchId !== null) {
      const touch = Array.from(ev.changedTouches).find(
        (t) => t.identifier === pending!.touchId,
      );
      if (!touch) return;
      lastClientX = touch.clientX;
      lastClientY = touch.clientY;
      const dx = touch.clientX - pending.startX;
      const dy = touch.clientY - pending.startY;
      const dist = Math.hypot(dx, dy);

      if (pending.fromHandle) {
        if (dist >= 4) {
          if (ev.cancelable) ev.preventDefault();
          beginDragFromPending(touch.clientX, touch.clientY);
        }
        return;
      }

      if (!pending.isScrollable) {
        if (dist >= 6) {
          if (ev.cancelable) ev.preventDefault();
          beginDragFromPending(touch.clientX, touch.clientY);
        }
      } else {
        if (Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (ev.cancelable) ev.preventDefault();
          beginDragFromPending(touch.clientX, touch.clientY);
        } else if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
          clearPending();
          detachWindowListeners();
        }
      }
      return;
    }

    if (dragKind !== "none" && activeTouchId !== null) {
      const touch = Array.from(ev.changedTouches).find(
        (t) => t.identifier === activeTouchId,
      );
      if (!touch) return;
      if (ev.cancelable) ev.preventDefault();
      updateDragPosition(touch.clientX, touch.clientY);
    }
  }

  function handleWindowTouchEnd(ev: TouchEvent) {
    if (pending && pending.touchId !== null) {
      const touch = Array.from(ev.changedTouches).find(
        (t) => t.identifier === pending!.touchId,
      );
      if (touch) {
        clearPending();
        detachWindowListeners();
      }
      return;
    }

    if (dragKind !== "none" && activeTouchId !== null) {
      const touch = Array.from(ev.changedTouches).find(
        (t) => t.identifier === activeTouchId,
      );
      if (!touch) return;
      if (ev.cancelable) ev.preventDefault();
      updateDragPosition(touch.clientX, touch.clientY);
      finishDrag(true);
    }
  }

  function handleWindowKeyDown(ev: KeyboardEvent) {
    if (ev.key === "Escape" && (dragKind !== "none" || pending)) {
      finishDrag(false);
    }
  }

  function handleWindowCancel() {
    if (dragKind !== "none" || pending) {
      finishDrag(false);
    }
  }

  function handleButtonClick(ev: MouseEvent, btn: PostButton) {
    if (suppressClick) {
      suppressClick = false;
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    onEdit(btn);
  }

  function buttonTitle(btn: PostButton): string {
    if (btn.mode === "copy_text") {
      return `Редактировать кнопку (копировать: ${btn.copyText || ""})`;
    }
    return `Редактировать кнопку (${btn.url || ""})`;
  }

  onDestroy(() => {
    if (suppressClickTimer) clearTimeout(suppressClickTimer);
    finishDrag(false);
  });
</script>

<div
  class={["buttons-zone", dragKind !== "none" && "is-dragging"]}
  aria-label="Кнопки под постом"
>
  {#if displayRows.length > 0}
    <div
      bind:this={rowsListEl}
      class={["rows-list", disabledByAlbum && "is-muted"]}
      style={lockedListMinHeight !== null ? `min-height:${lockedListMinHeight}px;` : undefined}
    >
      {#each displayRows as row, rowIdx (row.id)}
        <div
          class={[
            "btn-row-wrap",
            dragKind === "row" && dragRow?.id === row.id && "is-placeholder-row",
          ]}
          data-row-id={row.id}
          animate:flip={{ duration: flipDurationMs, easing: cubicOut }}
        >
          {#if showRowHandles}
            <div
              class="row-drag-handle"
              role="button"
              tabindex="0"
              aria-label="Перетащить кнопку или ряд"
              title="Потяните или нажмите ↑/↓, чтобы изменить порядок"
              oncontextmenu={(e) => e.preventDefault()}
              onkeydown={(e) => handleRowHandleKeyDown(e, row, rowIdx)}
              onpointerdown={(e) => handleRowHandlePointerDown(e, row, rowIdx)}
              ontouchstart={(e) => handleRowHandleTouchStart(e, row, rowIdx)}
            >
              <GripVertical size={15} strokeWidth={2} />
            </div>
          {/if}

          <div
            class={[
              "row-items",
              row.items.length >= 3 && "dense",
              row.items.length >= MAX_BUTTONS_PER_ROW && "full",
              mergeTargetRowId === row.id && "is-merge-target",
            ]}
          >
            {#each row.items as btn (btn.id)}
              <button
                type="button"
                class={[
                  "btn-card",
                  btn.style ? `st-${btn.style}` : "",
                  canDragButtons && "is-draggable",
                  ((dragKind === "button" && dragBtn?.id === btn.id) ||
                    (dragKind === "row" && dragRow?.id === row.id)) &&
                    "is-placeholder",
                ]}
                data-btn-id={btn.id}
                title={buttonTitle(btn)}
                animate:flip={{ duration: flipDurationMs, easing: cubicOut }}
                ondragstart={(e) => e.preventDefault()}
                oncontextmenu={(e) => {
                  if (canDragButtons) e.preventDefault();
                }}
                onpointerdown={(e) => handleCardPointerDown(e, row, rowIdx, btn)}
                ontouchstart={(e) => handleCardTouchStart(e, row, rowIdx, btn)}
                onclick={(e) => handleButtonClick(e, btn)}
              >
                {#if showInlineGrip}
                  <GripVertical size={13} strokeWidth={2} class="btn-grip" />
                {/if}
                <span class="btn-label">{btn.text}</span>
                {#if btn.mode === "copy_text"}
                  <Copy size={12} strokeWidth={2} class="btn-ico" />
                {:else}
                  <ExternalLink size={12} strokeWidth={2} class="btn-ico" />
                {/if}
              </button>
            {/each}
          </div>

          {#if row.items.length < MAX_BUTTONS_PER_ROW || (dragKind !== "none" && mergeTargetRowId === row.id)}
            <button
              type="button"
              class={["row-add-btn", dragKind !== "none" && "fade-out"]}
              disabled={dragKind !== "none"}
              tabindex={dragKind !== "none" ? -1 : 0}
              onclick={() => onAddToRow(row.id)}
              title="Добавить кнопку рядом в этот ряд"
              aria-label="Добавить кнопку в этот ряд"
            >
              <Plus size={16} strokeWidth={2.1} />
            </button>
          {/if}
        </div>
      {/each}
    </div>

    {#if disabledByAlbum}
      <div class={["album-warn", dragKind !== "none" && "is-dimmed"]}>
        Для альбома из нескольких фото WB Chat не поддерживает кнопки под постом —
        кнопки будут пропущены.
      </div>
    {/if}
  {/if}

  <div class="bottom-wrap">
    {#if dragKind !== "none"}
      <span
        class={[
          "drag-hint",
          dropTarget.kind === "merge-row" && "is-merge",
        ]}
      >
        {dragHintText}
      </span>
    {:else}
      <button type="button" class="btn-placeholder" onclick={onAddNewRow}>
        <Plus size={15} strokeWidth={2.2} />
        <span>Добавить кнопку</span>
      </button>
    {/if}
  </div>
</div>

{#if dragKind === "button" && dragBtn}
  <div
    bind:this={ghostEl}
    class={[
      "drag-ghost",
      "btn-card",
      dragBtn.style ? `st-${dragBtn.style}` : "",
      dragIsDense && "is-dense",
    ]}
    style={`width:${ghostWidth}px;height:${ghostHeight}px;`}
    aria-hidden="true"
  >
    {#if showInlineGrip}
      <GripVertical size={13} strokeWidth={2} class="btn-grip" />
    {/if}
    <span class="btn-label">{dragBtn.text}</span>
    {#if dragBtn.mode === "copy_text"}
      <Copy size={12} strokeWidth={2} class="btn-ico" />
    {:else}
      <ExternalLink size={12} strokeWidth={2} class="btn-ico" />
    {/if}
  </div>
{:else if dragKind === "row" && dragRow}
  <div
    bind:this={ghostEl}
    class={["drag-ghost", "drag-ghost-row", dragIsDense && "is-dense"]}
    style={`width:${ghostWidth}px;height:${ghostHeight}px;`}
    aria-hidden="true"
  >
    {#each dragRow.items as item (item.id)}
      <div class={["btn-card", item.style ? `st-${item.style}` : "", dragIsDense && "is-dense"]}>
        <span class="btn-label">{item.text}</span>
        {#if item.mode === "copy_text"}
          <Copy size={12} strokeWidth={2} class="btn-ico" />
        {:else}
          <ExternalLink size={12} strokeWidth={2} class="btn-ico" />
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .buttons-zone {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex-shrink: 0;
  }

  .buttons-zone.is-dragging {
    user-select: none;
    cursor: grabbing;
  }

  .rows-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: min(240px, 34dvh);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }

  :global(html[data-studio-ios-viewport]) .rows-list {
    max-height: min(240px, calc(var(--studio-viewport-height, 100dvh) * 0.34));
  }

  .rows-list.is-muted {
    opacity: 0.62;
  }

  .btn-row-wrap {
    position: relative;
    display: flex;
    align-items: stretch;
    gap: 5px;
    flex-shrink: 0;
    border-radius: 11px;
  }

  .btn-row-wrap.is-placeholder-row .row-drag-handle {
    opacity: 0.25;
  }

  .row-drag-handle {
    width: 24px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    color: var(--wb-muted);
    opacity: 0.65;
    cursor: grab;
    touch-action: none;
    user-select: none;
    border-radius: 8px;
    transition:
      opacity 0.12s ease,
      color 0.12s ease,
      background 0.12s ease;
  }

  .row-drag-handle:active {
    cursor: grabbing;
  }

  .row-drag-handle:focus-visible,
  .btn-card:focus-visible,
  .row-add-btn:focus-visible,
  .btn-placeholder:focus-visible {
    outline: 2px solid var(--wb-accent);
    outline-offset: 2px;
  }

  .row-items {
    flex: 1;
    min-width: 0;
    min-height: 38px;
    display: flex;
    align-items: stretch;
    gap: 5px;
    border-radius: 11px;
    transition: background 0.14s ease;
  }

  .row-items.is-merge-target {
    background: color-mix(in srgb, var(--wb-accent) 8%, transparent);
  }

  .btn-card {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 38px;
    padding: 8px 12px;
    border-radius: 11px;
    border: 1px solid var(--wb-sep);
    background: var(--wb-surface);
    color: var(--wb-text);
    font-size: 13px;
    font-weight: 600;
    overflow: hidden;
    cursor: pointer;
    user-select: none;
    -webkit-touch-callout: none;
  }

  .row-items.dense .btn-card,
  .btn-card.is-dense {
    padding: 8px 6px;
    font-size: 12.5px;
    gap: 4px;
  }

  @media (max-width: 360px) {
    .row-items.dense {
      gap: 3px;
    }
    .row-items.full .btn-card {
      padding: 8px 4px;
      font-size: 12px;
    }
    .row-items.full .btn-card :global(.btn-ico) {
      display: none;
    }
  }

  .btn-card.is-draggable {
    cursor: grab;
  }

  .btn-card.is-draggable:active {
    cursor: grabbing;
  }

  .btn-card.st-primary {
    border-color: color-mix(in srgb, var(--wb-accent) 34%, transparent);
    background: color-mix(in srgb, var(--wb-accent) 12%, var(--wb-surface));
    color: var(--wb-accent);
  }

  .btn-card.st-success {
    border-color: color-mix(in srgb, var(--wb-success) 34%, transparent);
    background: color-mix(in srgb, var(--wb-success) 12%, var(--wb-surface));
    color: var(--wb-success);
  }

  .btn-card.st-danger {
    border-color: color-mix(in srgb, var(--wb-danger) 34%, transparent);
    background: color-mix(in srgb, var(--wb-danger) 12%, var(--wb-surface));
    color: var(--wb-danger);
  }

  .btn-card.is-placeholder {
    border: 1.5px dashed color-mix(in srgb, var(--wb-accent) 60%, transparent);
    background: color-mix(in srgb, var(--wb-accent) 10%, var(--wb-surface));
    color: transparent;
    pointer-events: none;
  }

  .btn-card.is-placeholder :global(*) {
    visibility: hidden;
  }

  .btn-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .btn-card :global(.btn-ico) {
    flex-shrink: 0;
    opacity: 0.85;
  }

  .btn-card :global(.btn-grip) {
    flex-shrink: 0;
    opacity: 0.45;
  }

  .row-add-btn {
    width: 30px;
    min-height: 38px;
    flex-shrink: 0;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--wb-muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      color 0.14s ease,
      opacity 0.14s ease,
      transform 0.12s ease;
  }

  .row-add-btn.fade-out {
    opacity: 0;
    pointer-events: none;
  }

  .row-add-btn:active {
    transform: scale(0.9);
  }

  .bottom-wrap {
    min-height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .drag-hint {
    font-size: 12px;
    font-weight: 500;
    color: var(--wb-muted);
    text-align: center;
    transition: color 0.14s ease;
    pointer-events: none;
  }

  .drag-hint.is-merge {
    color: var(--wb-accent);
    font-weight: 600;
  }

  .btn-placeholder {
    width: 100%;
    min-height: 36px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--wb-muted);
    font-size: 13.5px;
    font-weight: 550;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 12px;
    cursor: pointer;
    transition: color 0.14s ease;
  }

  @media (any-hover: hover) {
    .row-drag-handle:hover {
      opacity: 1;
      color: var(--wb-text);
      background: color-mix(in srgb, var(--wb-text) 6%, transparent);
    }

    .row-add-btn:hover,
    .btn-placeholder:hover {
      color: var(--wb-accent);
    }
  }

  .album-warn {
    font-size: 11.5px;
    line-height: 1.35;
    padding: 6px 9px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--wb-warn) 12%, transparent);
    color: var(--wb-warn);
    transition: opacity 0.14s ease;
  }

  .album-warn.is-dimmed {
    opacity: 0.35;
    pointer-events: none;
  }

  .drag-ghost {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 120;
    pointer-events: none;
    will-change: transform;
    transform-origin: center center;
    box-shadow:
      0 12px 28px rgba(20, 16, 40, 0.24),
      0 0 0 1px color-mix(in srgb, var(--wb-accent) 28%, transparent);
    opacity: 0.96;
  }

  @media (prefers-color-scheme: dark) {
    .drag-ghost {
      box-shadow:
        0 14px 32px rgba(0, 0, 0, 0.52),
        0 0 0 1px color-mix(in srgb, var(--wb-accent) 36%, transparent);
    }
  }

  .drag-ghost-row {
    display: flex;
    align-items: stretch;
    gap: 5px;
    border-radius: 11px;
    background: transparent;
    border: 0;
    box-shadow: none;
  }

  .drag-ghost-row .btn-card {
    box-shadow: 0 12px 28px rgba(20, 16, 40, 0.22);
  }
</style>
