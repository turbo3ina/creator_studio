import type {
  PostButton,
  PostButtonMode,
  PostButtonRow,
  PostButtonStyle,
} from "../types/studio";

export interface ApiPostButton {
  text: string;
  url?: string;
  copy_text?: { text: string };
  style?: PostButtonStyle;
}

export const MAX_BUTTONS_PER_ROW = 4;

export function createButtonId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `btn_${crypto.randomUUID()}`;
  }
  return `btn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createRowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `row_${crypto.randomUUID()}`;
  }
  return `row_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeStyle(style: unknown): PostButtonStyle {
  if (style === "primary" || style === "success" || style === "danger" || style === "") {
    return style;
  }
  return "";
}

export function normalizeButton(raw: unknown): PostButton | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const text = typeof src.text === "string" ? src.text.trim() : "";
  if (!text) return null;

  const rawCopyObj =
    src.copy_text && typeof src.copy_text === "object"
      ? (src.copy_text as Record<string, unknown>)
      : null;
  const copyText =
    typeof src.copyText === "string"
      ? src.copyText
      : typeof rawCopyObj?.text === "string"
        ? rawCopyObj.text
        : "";
  const url = typeof src.url === "string" ? src.url : "";

  let mode: PostButtonMode = "url";
  if (src.mode === "copy_text" || (src.mode !== "url" && !url && copyText)) {
    mode = "copy_text";
  }

  const id =
    typeof src.id === "string" && src.id.trim() ? src.id : createButtonId();

  return {
    id,
    text,
    mode,
    url: mode === "url" ? url : "",
    copyText: mode === "copy_text" ? copyText : "",
    style: normalizeStyle(src.style),
  };
}

export function normalizeButtons(
  buttons?: unknown[] | null,
  legacyButton?: unknown,
): PostButton[] {
  const source =
    Array.isArray(buttons) && buttons.length > 0
      ? buttons
      : legacyButton
        ? [legacyButton]
        : [];
  const seen = new Set<string>();
  const out: PostButton[] = [];
  for (const item of source) {
    const normalized = normalizeButton(item);
    if (!normalized) continue;
    let id = normalized.id;
    while (seen.has(id)) id = createButtonId();
    seen.add(id);
    out.push({ ...normalized, id });
  }
  return out;
}

export function normalizeButtonRows(
  buttonRows?: unknown[] | null,
  legacyButtons?: unknown[] | null,
  legacyButton?: unknown,
): PostButtonRow[] {
  const seenButtons = new Set<string>();
  const seenRows = new Set<string>();

  const uniqueBtn = (raw: unknown): PostButton | null => {
    const normalized = normalizeButton(raw);
    if (!normalized) return null;
    let id = normalized.id;
    while (seenButtons.has(id)) id = createButtonId();
    seenButtons.add(id);
    return { ...normalized, id };
  };

  const uniqueRowId = (rawId?: unknown): string => {
    let id = typeof rawId === "string" && rawId.trim() ? rawId : createRowId();
    while (seenRows.has(id)) id = createRowId();
    seenRows.add(id);
    return id;
  };

  const out: PostButtonRow[] = [];
  if (Array.isArray(buttonRows) && buttonRows.length > 0) {
    for (const entry of buttonRows) {
      let rawItems: unknown[] = [];
      let rawId: unknown;
      if (Array.isArray(entry)) {
        rawItems = entry;
      } else if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        if (Array.isArray(obj.items)) {
          rawItems = obj.items;
          rawId = obj.id;
        }
      }
      const items = rawItems
        .map(uniqueBtn)
        .filter((b): b is PostButton => b !== null);
      if (items.length > 0) {
        out.push({ id: uniqueRowId(rawId), items });
      }
    }
    if (out.length > 0) return out;
  }

  const flat = normalizeButtons(legacyButtons, legacyButton);
  for (const btn of flat) {
    out.push({ id: uniqueRowId(), items: [btn] });
  }
  return out;
}

export function flattenButtonRows(rows: PostButtonRow[]): PostButton[] {
  const out: PostButton[] = [];
  for (const row of rows) {
    for (const item of row.items) out.push(item);
  }
  return out;
}

export function countButtons(rows: PostButtonRow[]): number {
  let total = 0;
  for (const row of rows) total += row.items.length;
  return total;
}

export function cloneButtons(buttons: PostButton[]): PostButton[] {
  return buttons.map((b) => ({ ...b }));
}

export function cloneButtonRows(rows: PostButtonRow[]): PostButtonRow[] {
  return rows
    .filter((r) => r.items.length > 0)
    .map((r) => ({ id: r.id, items: r.items.map((b) => ({ ...b })) }));
}

function toApiButton(b: PostButton): ApiPostButton {
  const mode: PostButtonMode =
    b.mode === "copy_text" || (!b.url && Boolean(b.copyText))
      ? "copy_text"
      : "url";
  const base: ApiPostButton = {
    text: b.text.trim(),
    style: normalizeStyle(b.style),
  };
  if (mode === "copy_text") {
    base.copy_text = { text: (b.copyText || "").trim() };
  } else {
    base.url = (b.url || "").trim();
  }
  return base;
}

export function toApiButtons(buttons: PostButton[]): ApiPostButton[] {
  return buttons.map(toApiButton);
}

export function toApiButtonRows(rows: PostButtonRow[]): ApiPostButton[][] {
  return rows
    .filter((r) => r.items.length > 0)
    .map((r) => r.items.map(toApiButton));
}

export function formatButtonsSummary(buttons: PostButton[]): string {
  const n = buttons.length;
  if (n === 0) return "";
  if (n === 1) return `кнопка «${buttons[0].text}»`;
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} кнопка`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${n} кнопки`;
  }
  return `${n} кнопок`;
}

export function formatButtonRowsSummary(rows: PostButtonRow[]): string {
  return formatButtonsSummary(flattenButtonRows(rows));
}
