import type { LegacyOrCurrentButton, PostButton, PostButtonRow, PostOptions, StoredButtonRow } from "../../shared/types/studio";
import { flattenButtonRows, normalizeButtonRows } from "../../shared/lib/postButtons.ts";

export interface PostTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  builtin?: boolean;
  contentJson: Record<string, unknown>;
  previewText: string;
  options: PostOptions;
  button?: LegacyOrCurrentButton | null;
  buttons?: PostButton[];
  buttonRows?: StoredButtonRow[];
  createdAt: number;
}

export function templatesStorageKey() {
  return (globalThis.window?.studioAccount || "local") + "_wb_author_studio_templates_v1";
}

export function deletedDefaultsStorageKey() {
  return templatesStorageKey() + "_deleted_defaults";
}

// One source of truth for both PostgreSQL seeding and local fallback.
import defaults from "./defaults.json" with { type: "json" };
export const BUILTIN_TEMPLATES = defaults as PostTemplate[];
const DEFAULT_IDS = new Set(BUILTIN_TEMPLATES.map(t => t.id));
export function isDefaultTemplate(id: string): boolean {
  return DEFAULT_IDS.has(id);
}
export function readDeletedDefaultTemplateIds(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(deletedDefaultsStorageKey()) || "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && DEFAULT_IDS.has(id)) : [];
  } catch { return []; }
}

export function loadTemplates(): PostTemplate[] {
  let custom: PostTemplate[] = [];
  try {
    const raw = localStorage.getItem(templatesStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) custom = parsed;
    }
  } catch {
    custom = [];
  }
  const removed = new Set(readDeletedDefaultTemplateIds());
  return [...custom.filter(t => !isDefaultTemplate(t.id)), ...BUILTIN_TEMPLATES.filter(t => !removed.has(t.id))];
}

export function createCustomTemplate(input: {
  name: string;
  category: string;
  description?: string;
  contentJson: Record<string, unknown>;
  previewText: string;
  options: PostOptions;
  button?: LegacyOrCurrentButton | null;
  buttons?: PostButton[];
  buttonRows?: PostButtonRow[];
}): PostTemplate {
  const buttonRows = normalizeButtonRows(input.buttonRows, input.buttons, input.button);
  const buttons = flattenButtonRows(buttonRows);
  return {
    id: `tpl_u_${crypto.randomUUID()}`,
    name: input.name.trim().slice(0, 64),
    category: (input.category || "Мой шаблон").trim().slice(0, 28),
    description: (input.description || "").trim().slice(0, 120),
    builtin: false,
    contentJson: input.contentJson,
    previewText: input.previewText.slice(0, 180),
    options: { ...input.options },
    button: buttons[0] ? { ...buttons[0] } : null,
    buttons,
    buttonRows,
    createdAt: Date.now(),
  };

}

export function saveCustomTemplate(input: Parameters<typeof createCustomTemplate>[0]): PostTemplate {
  const tpl = createCustomTemplate(input);
  let existing: PostTemplate[] = [];
  try {
    const raw = localStorage.getItem(templatesStorageKey());
    if (raw) existing = JSON.parse(raw);
  } catch {
    existing = [];
  }
  existing.unshift(tpl);
  try {
    localStorage.setItem(templatesStorageKey(), JSON.stringify(existing.slice(0, 40)));
  } catch {
    // ignore quota
  }
  return tpl;
}

export function deleteCustomTemplate(id: string): void {
  if (isDefaultTemplate(id)) {
    localStorage.setItem(deletedDefaultsStorageKey(), JSON.stringify([...new Set([...readDeletedDefaultTemplateIds(), id])]));
    return;
  }
  try {
    const raw = localStorage.getItem(templatesStorageKey());
    if (!raw) return;
    const list: PostTemplate[] = JSON.parse(raw);
    localStorage.setItem(
      templatesStorageKey(),
      JSON.stringify(list.filter((t) => t.id !== id)),
    );
  } catch {
    throw new Error("Не удалось удалить шаблон");
  }
}
