import { MAX_TEXT_UTF16 } from "../../shared/wb-chat/serializer";
import type {
  AttachedImage,
  PostButton,
  PostOptions,
  WbMessageEntity,
} from "../../shared/types/studio";
import {
  clearAutosaveSnapshot,
  loadAutosaveSnapshot,
  writeAutosaveSnapshot,
} from "../drafts/autosave";

export function defaultPostOptions(): PostOptions {
  return {
    disable_notification: false,
    protect_content: false,
    disable_web_page_preview: false,
  };
}

export function randomHex32(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class ComposerStore {
  activeDraftId = $state<string | null>(null);
  text = $state("");
  entities = $state<WbMessageEntity[]>([]);
  contentJson = $state<Record<string, unknown> | null>(null);
  images = $state<AttachedImage[]>([]);
  options = $state<PostOptions>(defaultPostOptions());
  button = $state<PostButton | null>(null);

  dirty = $state(false);
  autosaving = $state(false);
  pendingRequestKey = $state("");
  draftSavedText = $state("");

  externalDocVersion = $state(0);
  externalDoc = $state<Record<string, unknown> | string | null>(null);

  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;

  readonly hasContent = $derived(
    this.text.trim().length > 0 || this.images.length > 0,
  );
  readonly withinLimit = $derived(this.text.length <= MAX_TEXT_UTF16);

  /**
   * Silently restores the last unfinished post directly into the editor.
   * Returns the saved channelId (if any) so the store can select it after bootstrap.
   */
  restoreFromLocal(): number | null {
    const snap = loadAutosaveSnapshot();
    if (!snap) return null;
    this.activeDraftId = snap.draftId;
    this.options = {
      disable_notification: Boolean(snap.options?.disable_notification),
      protect_content: Boolean(snap.options?.protect_content),
      disable_web_page_preview: Boolean(snap.options?.disable_web_page_preview),
    };
    this.button = snap.button ? { ...snap.button } : null;
    this.pushDoc(snap.contentJson || snap.text);
    this.dirty = false;
    this.pendingRequestKey = randomHex32();
    this.draftSavedText = "Сохранено";
    return snap.channelId ?? null;
  }

  destroy(): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
  }

  pushDoc(doc: Record<string, unknown> | string | null): void {
    this.externalDoc = doc;
    if (!doc) {
      this.contentJson = null;
      this.text = "";
      this.entities = [];
    }
    this.externalDocVersion++;
  }

  ensureRequestKey(): string {
    if (!this.pendingRequestKey) {
      this.pendingRequestKey = randomHex32();
    }
    return this.pendingRequestKey;
  }

  markDirty(
    channelId: number | null,
    onRemoteSave?: () => Promise<void>,
  ): void {
    this.dirty = true;
    this.pendingRequestKey = randomHex32();
    this.scheduleAutosave(channelId, onRemoteSave);
  }

  flushAutosave(channelId: number | null): void {
    if (!this.text.trim() && !this.button) {
      clearAutosaveSnapshot();
      return;
    }
    writeAutosaveSnapshot({
      draftId: this.activeDraftId,
      channelId,
      text: this.text,
      entities: this.entities,
      contentJson: this.contentJson,
      options: { ...this.options },
      button: this.button ? { ...this.button } : null,
      savedAt: Date.now(),
    });
  }

  private scheduleAutosave(
    channelId: number | null,
    onRemoteSave?: () => Promise<void>,
  ): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    if (!this.text.trim() && !this.button) {
      clearAutosaveSnapshot();
      this.autosaving = false;
      this.draftSavedText = "";
      this.dirty = false;
      return;
    }
    this.autosaving = true;
    this.autosaveTimer = setTimeout(async () => {
      this.flushAutosave(channelId);
      if (onRemoteSave && this.text.trim()) {
        try {
          await onRemoteSave();
          this.flushAutosave(channelId);
        } catch {
          this.autosaving = false;
          this.draftSavedText = "Не сохранено";
          return;
        }
      }
      this.dirty = false;
      this.autosaving = false;
      this.draftSavedText = "Сохранено";
    }, 550);
  }

  loadContent(params: {
    draftId: string | null;
    channelId?: number | null;
    doc: Record<string, unknown> | string | null;
    options: PostOptions;
    button: PostButton | null;
    clearImages?: boolean;
  }): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.activeDraftId = params.draftId;
    this.options = { ...params.options };
    this.button = params.button ? { ...params.button } : null;
    if (params.clearImages) this.images = [];
    this.pushDoc(params.doc);
    this.dirty = false;
    this.autosaving = false;
    this.pendingRequestKey = randomHex32();
    this.draftSavedText = "Сохранено";
  }

  reset(): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.activeDraftId = null;
    this.images = [];
    this.button = null;
    this.options = defaultPostOptions();
    this.pushDoc(null);
    this.dirty = false;
    this.autosaving = false;
    this.pendingRequestKey = "";
    this.draftSavedText = "";
    clearAutosaveSnapshot();
  }
}
