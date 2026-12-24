import { MAX_TEXT_UTF16 } from "../../shared/wb-chat/serializer";
import {
  cloneButtonRows,
  countButtons,
  flattenButtonRows,
  normalizeButtonRows,
} from "../../shared/lib/postButtons";
import type {
  AttachedImage,
  LegacyOrCurrentButton,
  PostButtonRow,
  PostOptions,
  PublicationAttempt,
  StoredButtonRow,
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
  buttonRows = $state<PostButtonRow[]>([]);

  dirty = $state(false);
  autosaving = $state(false);
  publicationAttempt = $state<PublicationAttempt | null>(null);
  draftSavedText = $state("");

  externalDocVersion = $state(0);
  externalDoc = $state<Record<string, unknown> | string | null>(null);

  private revision = 0;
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
    this.buttonRows = normalizeButtonRows(snap.buttonRows, snap.buttons, snap.button);
    this.text = snap.text;
    this.entities = snap.entities || [];
    this.contentJson = snap.contentJson;
    this.pushDoc(snap.contentJson || snap.text);
    this.dirty = false;
    this.publicationAttempt = snap.publicationAttempt || null;
    this.draftSavedText = "Сохранено";
    return snap.channelId ?? null;
  }

  destroy(): void {
    this.revision++;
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

  ensureRequestKey(channelId: number, due: number): string {
    const prior = this.publicationAttempt;
    if (!prior || prior.channelId !== channelId || prior.due !== due) {
      this.publicationAttempt = { key: randomHex32(), channelId, due, mediaCount: this.images.length };
    }
    return this.publicationAttempt!.key;
  }

  markDirty(
    channelId: number | null,
    onRemoteSave?: () => Promise<void>,
  ): void {
    this.revision++;
    this.dirty = true;
    this.publicationAttempt = null;
    this.scheduleAutosave(channelId, onRemoteSave);
  }

  flushAutosave(channelId: number | null): void {
    if (!this.text.trim() && countButtons(this.buttonRows) === 0 && !this.publicationAttempt?.mediaCount) {
      clearAutosaveSnapshot();
      return;
    }
    const buttonRows = cloneButtonRows(this.buttonRows);
    const flatButtons = flattenButtonRows(buttonRows);
    writeAutosaveSnapshot({
      draftId: this.activeDraftId,
      channelId: channelId ?? this.publicationAttempt?.channelId ?? null,
      text: this.text,
      entities: this.entities,
      contentJson: this.contentJson,
      options: { ...this.options },
      button: flatButtons[0] ? { ...flatButtons[0] } : null,
      buttons: flatButtons,
      buttonRows,
      savedAt: Date.now(),
      publicationAttempt: this.publicationAttempt,
    });
  }

  private scheduleAutosave(
    channelId: number | null,
    onRemoteSave?: () => Promise<void>,
  ): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    if (!this.text.trim() && countButtons(this.buttonRows) === 0) {
      clearAutosaveSnapshot();
      this.autosaving = false;
      this.draftSavedText = "";
      this.dirty = false;
      return;
    }
    this.autosaving = true;
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      void this.saveNow(channelId, onRemoteSave).catch(() => {});
    }, 550);
  }

  async saveNow(channelId: number | null, onRemoteSave?: () => Promise<void>): Promise<void> {
    const revision = this.revision;
    this.autosaving = true;
    this.flushAutosave(channelId);
    // The save callback assigns a draft ID synchronously before its first await.
    let draftId = this.activeDraftId;
    try {
      const pending = onRemoteSave && this.text.trim() ? onRemoteSave() : undefined;
      if (draftId !== this.activeDraftId) {
        draftId = this.activeDraftId;
        this.flushAutosave(channelId);
      }
      await pending;
      if (revision !== this.revision || draftId !== this.activeDraftId) return;
      this.flushAutosave(channelId);
      this.dirty = false;
      this.draftSavedText = "Сохранено";
    } catch (err) {
      if (revision === this.revision && draftId === this.activeDraftId) {
        this.draftSavedText = "Не сохранено";
      }
      throw err;
    } finally {
      if (revision === this.revision && draftId === this.activeDraftId) this.autosaving = false;
    }
  }

  loadContent(params: {
    draftId: string | null;
    channelId?: number | null;
    doc: Record<string, unknown> | string | null;
    options: PostOptions;
    buttonRows?: StoredButtonRow[] | null;
    buttons?: LegacyOrCurrentButton[] | null;
    button?: LegacyOrCurrentButton | null;
    clearImages?: boolean;
    publicationAttempt?: PublicationAttempt | null;
  }): void {
    this.destroy();
    this.activeDraftId = params.draftId;
    this.options = { ...params.options };
    this.buttonRows = normalizeButtonRows(params.buttonRows, params.buttons, params.button);
    if (params.clearImages) this.images = [];
    this.pushDoc(params.doc);
    this.dirty = false;
    this.autosaving = false;
    this.publicationAttempt = params.publicationAttempt || null;
    this.draftSavedText = "Сохранено";
  }

  reset(): void {
    this.destroy();
    this.activeDraftId = null;
    this.images = [];
    this.buttonRows = [];
    this.options = defaultPostOptions();
    this.pushDoc(null);
    this.dirty = false;
    this.autosaving = false;
    this.publicationAttempt = null;
    this.draftSavedText = "";
    clearAutosaveSnapshot();
  }
}
