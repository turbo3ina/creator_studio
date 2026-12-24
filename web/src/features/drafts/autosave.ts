import type {
  PostButton,
  PostOptions,
  PublicationAttempt,
  WbMessageEntity,
} from "../../shared/types/studio";

const AUTOSAVE_KEY =
  (globalThis.window?.studioAccount || "local") +
  "_" +
  "wb_author_studio_autosave_v1";

export interface AutosaveSnapshot {
  draftId: string | null;
  channelId: number | null;
  text: string;
  entities: WbMessageEntity[];
  contentJson: Record<string, unknown> | null;
  options: PostOptions;
  button: PostButton | null;
  savedAt: number;
  publicationAttempt?: PublicationAttempt | null;
}

export function loadAutosaveSnapshot(): AutosaveSnapshot | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AutosaveSnapshot;
    if (!parsed || typeof parsed.savedAt !== "number") return null;
    if (!parsed.text?.trim() && !parsed.button && !parsed.publicationAttempt?.mediaCount) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeAutosaveSnapshot(snap: AutosaveSnapshot): void {
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(snap));
  } catch {
    // Ignore private-mode / quota errors
  }
}

export function clearAutosaveSnapshot(): void {
  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    // ignore
  }
}
