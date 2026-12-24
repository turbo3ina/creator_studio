import { tick } from "svelte";
import {
  httpApi,
  postGoJson,
  postPayload,
  consumeDraft,
  usesLibraryDB,
  libraryList,
  fetchPublishChannels,
} from "../../shared/api/httpApi";
import { hasHostBridge, safeCall } from "../../shared/wb-chat/chatPage";
import { cloneButtonRows, countButtons, normalizeButtonRows } from "../../shared/lib/postButtons";
import { editorDocFromEntities, MAX_TEXT_UTF16 } from "../../shared/wb-chat/serializer";
import type { StudioChannel, StudioDraft, PublishedPost, AttachedImage, LegacyOrCurrentButton, PostOptions, StoredButtonRow, WbMessageEntity } from "../../shared/types/studio";
import { ChannelsStore } from "../../features/channels/channelsStore.svelte";
import { ComposerStore } from "../../features/editor/composerStore.svelte";
import { DraftsStore } from "../../features/drafts/draftsStore.svelte";
import { TemplatesState } from "../../features/templates/templatesState.svelte";
import { AdaptationStore } from "../../features/diff/adaptationStore.svelte";
import type { PostTemplate } from "../../features/templates/templatesStore";
import type { AdaptedPasteResult } from "../../features/editor/pasteAdapter";
import type { AiAssistResult } from "../../features/ai-assistant/assistant";
import { ToastStore } from "./toastStore.svelte";
import { DialogStore } from "./dialogStore.svelte";

export type StudioTab = "editor" | "preview" | "library";
export type LibrarySection = "drafts" | "templates" | "history" | "scheduled";

export interface PublishFailure {
  channelTitle: string;
  reason: string;
}

type ReopenPost = {
  channelId:number; text:string; entities:WbMessageEntity[]; options:PostOptions;
  button?:LegacyOrCurrentButton|null; buttons?:LegacyOrCurrentButton[]; buttonRows?:StoredButtonRow[]; mediaCount:number; state?:string;
  images:Array<Pick<AttachedImage,"base64"|"mimeType"|"size"|"spoiler">>;
};

export class StudioStore {
  readonly bridgeAvailable = hasHostBridge();
  readonly canInteract = this.bridgeAvailable;

  readonly channels = new ChannelsStore(this.canInteract);
  readonly composer = new ComposerStore();
  readonly drafts = new DraftsStore();
  readonly templates = new TemplatesState();
  readonly adaptation = new AdaptationStore();
  readonly toast = new ToastStore();
  readonly dialog = new DialogStore();

  activeTab = $state<StudioTab>("editor");
  libraryLoading = $state(false);
  librarySection = $state<LibrarySection>("drafts");
  publishing = $state(false);
  when = $state("");
  publishSheetOpen = $state(false);
  publishFailures = $state<PublishFailure[]>([]);
  onboardingOpen = $state(false);
  onboardingSheetOpen = $state(false);
  channelPickerOpen = $state(false);
  ctaSheetOpen = $state(false);
  openingSavedPost = $state(false);

  private pendingRestoredChannelId: number | null = null;
  private pendingPublishAfterChannelPick = false;
  private channelRefresh: Promise<StudioChannel[]> | null = null;
  private bootstrapRun: Promise<void> | null = null;

  refreshChannels(): Promise<StudioChannel[]> {
    if (!this.canInteract) return Promise.resolve([]);
    if (this.channelRefresh) return this.channelRefresh;
    const run = async () => {
      if (this.bootstrapRun) await this.bootstrapRun;
      this.channels.loading = true;
      this.channels.authError = "";
      try {
        const {channels, partial} = await fetchPublishChannels();
        this.channels.applyChannels(channels, partial);
        if (this.pendingRestoredChannelId !== null) {
          this.channels.selectIfExists(this.pendingRestoredChannelId);
          this.pendingRestoredChannelId = null;
        }
        return channels;
      } catch (err) {
        this.channels.refreshFailed();
        this.channels.authError = err instanceof Error ? err.message : "Ошибка загрузки";
        // Never announce successful refresh if the platform did not respond.
        this.toast.show(this.channels.authError);
        throw err;
      } finally {
        this.channels.loading = false;
      }
    };
    this.channelRefresh = run().finally(() => { this.channelRefresh = null; });
    return this.channelRefresh;
  }

  readonly canPublishNow = $derived(
    !this.channels.loading &&
      !this.onboardingOpen &&
      !this.channelPickerOpen &&
      !this.ctaSheetOpen &&
      this.canInteract &&
      !this.publishing &&
      this.composer.hasContent &&
      this.composer.withinLimit,
  );

  readonly publishBtnLabel = $derived("Опубликовать");

  init(): void {
    this.channels.restoreCache();
    this.pendingRestoredChannelId = this.composer.restoreFromLocal();
    if (this.pendingRestoredChannelId !== null) this.channels.selectIfExists(this.pendingRestoredChannelId);
    void this.loadBootstrap();
  }

  destroy(): void {
    this.composer.flushAutosave(this.channels.selectedId);
    this.composer.destroy();
    this.toast.destroy();
  }

  setTab(tab: StudioTab): void {
    this.activeTab = tab;
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
  }

  openLibrary(section: LibrarySection = "drafts"): void {
    if (this.composer.dirty && this.composer.text.trim()) {
      this.libraryLoading = true;
      this.composer.destroy();
      void this.composer.saveNow(this.channels.selectedId, () => this.persistCurrentDraft())
        .then(() => {
          if (usesLibraryDB()) return this.refreshLibrary();
        })
        .catch(() => this.toast.show("Не удалось сохранить черновик"))
        .finally(() => { this.libraryLoading = false; });
    } else if (usesLibraryDB()) void this.refreshLibrary();
    this.librarySection = section;
    this.activeTab = "library";
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
  }

  private async refreshLibrary(): Promise<void> {
    this.libraryLoading = true;
    try {
      const data = await libraryList();
      this.drafts.setInitial(data.draft, data.post);
      this.templates.setInitial(data.template);
    } catch { this.toast.show("Не удалось обновить библиотеку"); }
    finally { this.libraryLoading = false; }
  }

  selectChannel(id: number): void {
    this.pendingRestoredChannelId = null;
    this.channels.toggle(id);
    if (this.composer.hasContent || countButtons(this.composer.buttonRows) > 0) {
      this.markDirty();
      this.composer.flushAutosave(this.channels.selectedId);
    }
  }

  closeChannelPicker(): void {
    this.channelPickerOpen = false;
    this.pendingPublishAfterChannelPick = false;
  }

  // The author confirmed the picker (Done or a sheet dismiss): resume the
  // publish they started when nothing was selected yet.
  finishChannelPick(): void {
    this.channelPickerOpen = false;
    if (!this.pendingPublishAfterChannelPick) return;
    this.pendingPublishAfterChannelPick = false;
    if (this.channels.verifiedSelectedItems.length > 0) {
      void this.requestPublish();
    }
  }

  markDirty(): void {
    this.composer.markDirty(
      this.channels.selectedId,
      this.canInteract ? () => this.persistCurrentDraft() : undefined,
    );
  }

  private async persistCurrentDraft(): Promise<void> {
    const id = this.composer.activeDraftId || ("draft_" + crypto.randomUUID());
    this.composer.activeDraftId = id;
    await this.drafts.save({
      id,
      channelId: this.channels.selectedId ?? this.composer.publicationAttempt?.channelId ?? null,
      contentJson: this.composer.contentJson,
      text: this.composer.text,
      entities: this.composer.entities,
      options: this.composer.options,
      buttonRows: this.composer.buttonRows,
      publicationAttempt: this.composer.publicationAttempt,
    });

  }

  loadBootstrap(): Promise<void> {
    if (this.bootstrapRun) return this.bootstrapRun;
    const run = async () => {
      // If a target-only refresh is already running, let it finish first.
      const refresh = this.channelRefresh;
      if (refresh) await refresh.catch(() => {});
      await this.bootstrap();
    };
    this.bootstrapRun = run().finally(() => { this.bootstrapRun = null; });
    return this.bootstrapRun;
  }

  private async bootstrap(): Promise<void> {
    if (!this.canInteract) {
      this.channels.loading = false;
      return;
    }
    this.channels.loading = true;
    this.channels.authError = "";
    try {
      const data = await httpApi.bootstrap();
      this.channels.applyBootstrap(data);
      if (data.partial)
        this.toast.show("Список неполный. Откройте выбор канала повторно.");
      if (this.pendingRestoredChannelId !== null) {
        this.channels.selectIfExists(this.pendingRestoredChannelId);
        this.pendingRestoredChannelId = null;
      }
      this.drafts.setInitial(data.drafts, data.posts);
      this.templates.setInitial(data.templates);
    } catch (err) {
      this.channels.refreshFailed();
      this.channels.authError =
        err instanceof Error ? err.message : "Ошибка загрузки";
      this.toast.show(this.channels.authError);
    } finally {
      this.channels.loading = false;
    }
  }

  private async discardImages() {
    return (
      !this.composer.images.length ||
      (await this.dialog.confirm(
        "При смене поста прикреплённые фото будут удалены.",
        { title: "Сменить пост?", confirmLabel: "Продолжить" },
      ))
    );
  }

  async startNewPost(): Promise<void> {
    if (this.composer.images.length && !(await this.discardImages())) return;
    if (this.canInteract && this.composer.text.trim()) {
      try {
        await this.persistCurrentDraft();
      } catch {
        this.toast.show("Не удалось сохранить черновик");
        return;
      }
    }
    this.composer.reset();
    this.adaptation.clear();
    this.activeTab = "editor";
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
    this.toast.show("Новый пост");
  }

  async openDraft(draft: StudioDraft): Promise<void> {
    if (this.composer.images.length && !(await this.discardImages())) return;
    this.channels.selectIfExists(draft.channelId);
    this.composer.loadContent({
      draftId: draft.id,
      channelId: draft.channelId,
      doc: draft.contentJson || draft.text || draft.markup || "",
      options: {
        disable_notification: !!draft.options?.disable_notification,
        protect_content: !!draft.options?.protect_content,
        disable_web_page_preview: !!draft.options?.disable_web_page_preview,
      },
      buttonRows: draft.buttonRows,
      buttons: draft.buttons,
      button: draft.button,
      clearImages: true,
      publicationAttempt: draft.publicationAttempt,
    });
    await tick();
    this.composer.flushAutosave(this.channels.selectedId);
    this.adaptation.clear();
    this.activeTab = "editor";
    this.toast.show("Черновик открыт");
  }

  async deleteDraft(id: string): Promise<void> {
    if (!(await this.dialog.confirm("Черновик будет удалён из библиотеки.", {title: "Удалить черновик?", confirmLabel: "Удалить", destructive: true}))) return;
    try {
      await this.drafts.remove(id);
      if (this.composer.activeDraftId === id) {
        this.composer.activeDraftId = null;
      }
      this.toast.show("Черновик удалён");
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : "Ошибка удаления");
    }
  }

  async openHistoryPost(post: PublishedPost): Promise<void> {
    if (this.openingSavedPost || this.libraryLoading) return;
    this.openingSavedPost = true;
    try {
      let saved: ReopenPost = { channelId: post.channelId, text: post.text, entities: post.entities || [],
        options: post.options, button: post.button, buttons: post.buttons, buttonRows: post.buttonRows, images: [], mediaCount: post.mediaCount || 0 };
      if (saved.mediaCount && post.requestKey) {
        try { saved = await postGoJson<ReopenPost>("/api/reopen", {jobKey:post.requestKey}); }
        catch { /* Older history has only text and formatting. Keep the existing record. */ }
      }
      await this.loadSavedPost(saved);
    } finally { this.openingSavedPost = false; }
  }

  async cancelScheduledPost(jobKey:string): Promise<boolean> {
    if (!(await this.dialog.confirm("Пост будет снят с расписания и не отправится в чат.", {title:"Отменить публикацию?",confirmLabel:"Отменить публикацию"}))) return false;
    await postGoJson("/api/cancel", {jobKey});
    this.toast.show("Отложенная публикация отменена");
    return true;
  }

  async openScheduledPost(job: {key:string;state:string}): Promise<void> {
    if (this.openingSavedPost || this.libraryLoading || job.state === "sending") return;
    this.openingSavedPost = true;
    try {
      const saved = await postGoJson<ReopenPost>("/api/reopen", {jobKey:job.key});
      if (saved.state === "sending") {
        this.toast.show("Публикация сейчас отправляется"); return;
      }
      if (saved.state === "uncertain" && !(await this.dialog.confirm(
        "Исходная публикация могла быть доставлена. Проверьте чат перед повторной отправкой.",
        {title:"Открыть копию?",confirmLabel:"Открыть"},
      ))) return;
      if (saved.state === "pending" && !(await this.dialog.confirm(
        "Исходный пост останется в расписании. Если хотите заменить его, отмените исходную публикацию отдельно.",
        {title:"Открыть копию?",confirmLabel:"Открыть"},
      ))) return;
      await this.loadSavedPost(saved);
    } catch (e) { this.toast.show(e instanceof Error ? e.message : "Не удалось открыть публикацию"); }
    finally { this.openingSavedPost = false; }
  }

  private async loadSavedPost(saved: ReopenPost): Promise<void> {
    if (this.composer.images.length && !(await this.discardImages())) return;
    if (this.composer.text.trim() && this.canInteract && (this.composer.dirty || !this.composer.activeDraftId)) {
      this.composer.destroy();
      try { await this.persistCurrentDraft(); }
      catch { this.toast.show("Не удалось сохранить текущий черновик"); return; }
    }
    const images: AttachedImage[] = (saved.images || []).map((image,i) => ({
      ...image, id:crypto.randomUUID(), name:"Фото "+(i+1), dataUrl:"data:"+image.mimeType+";base64,"+image.base64,
    }));
    if (saved.mediaCount > images.length) {
      const proceed = await this.dialog.confirm("У этой публикации больше нет сохранённых фото. Можно открыть доступный текст и добавить фото заново.",
        {title:"Вложения недоступны",confirmLabel:"Открыть"});
      if (!proceed) return;
    }
    this.channels.selectIfExists(saved.channelId);
    this.when = "";
    this.publishSheetOpen = false;
    this.composer.loadContent({
      draftId:null, doc:editorDocFromEntities(saved.text || "",saved.entities || []),
      options: {
        disable_notification: !!saved.options?.disable_notification,
        protect_content: !!saved.options?.protect_content,
        disable_web_page_preview: !!saved.options?.disable_web_page_preview,
      }, buttonRows:saved.buttonRows, buttons:saved.buttons, button:saved.button || null, clearImages:true,
    });
    this.composer.images = images;
    this.adaptation.clear();
    this.activeTab = "editor";
    await tick();
    this.markDirty();
    this.composer.flushAutosave(this.channels.selectedId);
    this.toast.show("Пост открыт в редакторе");
  }

  async useTemplate(tpl: PostTemplate): Promise<void> {
    if (this.composer.text.trim()) {
      const ok = await this.dialog.confirm(
        `Заменить текущий текст шаблоном «${tpl.name}»?`,
        {
          title: "Применить шаблон",
          confirmLabel: "Заменить",
        },
      );
      if (!ok) return;
    }
    this.composer.loadContent({
      draftId: null,
      doc: tpl.contentJson,
      options: tpl.options,
      buttonRows: tpl.buttonRows,
      buttons: tpl.buttons,
      button: tpl.button,
    });
    this.adaptation.clear();
    this.activeTab = "editor";
    await tick();
    this.markDirty();
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
    this.toast.show(`Шаблон «${tpl.name}» применён`);
  }

  async createTemplate(draft: StudioDraft, input: {
    name: string;
    category: string;
    description: string;
  }): Promise<boolean> {
    const text = draft.text || draft.markup || "";
    if (!text.trim()) {
      this.toast.show("В черновике нет текста");
      return false;
    }
    const contentJson = draft.contentJson || editorDocFromEntities(text, draft.entities || []);
    try { await this.templates.create({
      ...input,
      contentJson,
      previewText: text,
      options: {
        disable_notification: !!draft.options?.disable_notification,
        protect_content: !!draft.options?.protect_content,
        disable_web_page_preview: !!draft.options?.disable_web_page_preview,
      },
      buttonRows: normalizeButtonRows(draft.buttonRows, draft.buttons, draft.button),
    }); } catch { this.toast.show("Не удалось сохранить шаблон"); return false; }
    safeCall((cp) => cp.HapticFeedback.notificationOccurred("success"));
    this.toast.show(`Шаблон «${input.name}» сохранён`);
    return true;
  }

  async deleteTemplate(id: string): Promise<void> {
    const template = this.templates.items.find(t => t.id === id);
    if (!template || !(await this.dialog.confirm(`Удалить шаблон «${template.name}»?`, {title:"Удалить шаблон?",confirmLabel:"Удалить"}))) return;
    try { await this.templates.remove(id); } catch { this.toast.show("Не удалось удалить шаблон"); return; }
    this.toast.show("Шаблон удалён");
  }

  handlePasteAdapted(res: AdaptedPasteResult): void {
    this.originalDoc = res.originalDoc || null;
    this.adaptation.recordPaste(res);
    this.toast.show(
      `Текст адаптирован под WB Chat (${res.issues.length} прав.)`,
    );
  }

  originalDoc: Record<string, unknown> | null = null;
  applyAiResult(res: AiAssistResult): void {
    this.originalDoc = this.composer.contentJson;
    this.adaptation.recordAiResult(res, true);
    this.composer.pushDoc(res.adaptedHtml);
    void tick().then(() => this.markDirty());
    safeCall((cp) => cp.HapticFeedback.notificationOccurred("success"));
    this.toast.show(`Применено: ${res.actionLabel}`);
  }

  openAiFullDiff(res: AiAssistResult): void {
    this.originalDoc = this.composer.contentJson;
    this.adaptation.recordAiResult(res, false);
  }

  applyDiff(): void {
    const html = this.adaptation.takeAdaptedHtmlToApply();
    if (!html) return;
    this.composer.pushDoc(html);
    void tick().then(() => this.markDirty());
    this.toast.show("Адаптированный текст применён");
  }

  revertDiff(): void {
    const html = this.adaptation.takeOriginalHtmlToRevert();
    this.composer.pushDoc(this.originalDoc || html);
    void tick().then(() => this.markDirty());
    this.toast.show("Возвращён оригинальный текст");
  }

  async requestPublish(): Promise<void> {
    if (
      this.channels.loading ||
      this.publishing ||
      this.onboardingOpen ||
      this.channelPickerOpen ||
      this.ctaSheetOpen ||
      this.activeTab === "library"
    )
      return;
    if (!this.composer.hasContent) {
      await this.dialog.alert("Добавьте текст или хотя бы одну картинку.");
      return;
    }
    if (!this.composer.withinLimit) {
      await this.dialog.alert(
        `Превышен лимит ${MAX_TEXT_UTF16} символов UTF-16.`,
      );
      return;
    }
    if (
      this.composer.images.reduce((n, i) => n + i.size, 0) >
      50 * 1024 * 1024
    ) {
      await this.dialog.alert("Общий размер фото превышает 50 МиБ.");
      return;
    }
    const targets = this.channels.verifiedSelectedItems;
    if (targets.length === 0) {
      this.pendingPublishAfterChannelPick = true;
      this.channelPickerOpen = true;
      safeCall((cp) => cp.HapticFeedback.selectionChanged());
      return;
    }
    const prior = this.composer.publicationAttempt;
    if (prior && prior.mediaCount !== this.composer.images.length) {
      await this.dialog.alert("Фото предыдущей попытки не сохранены. Проверьте чат или расписание перед редактированием и повторной публикацией.");
      return;
    }
    if (prior?.due && prior.due <= Date.now()) {
      await this.dialog.alert("Время предыдущей попытки уже прошло. Проверьте раздел «Отложенные» и чат перед новой публикацией.");
      return;
    }
    const date = prior?.due ? new Date(prior.due) : null;
    this.when = date ? new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "";
    this.publishSheetOpen = true;
  }

  private finishPublication(key: string, draftId: string | null): boolean {
    if (this.composer.publicationAttempt?.key === key) {
      this.composer.reset();
      this.adaptation.clear();
      return true;
    }
    // A confirmed send consumes its old draft, not edits made while waiting.
    if (draftId && this.composer.activeDraftId === draftId) {
      this.composer.activeDraftId = null;
      this.markDirty();
      this.composer.flushAutosave(this.channels.selectedId);
    }
    return false;
  }

  async confirmPublish(): Promise<void> {
    const targets = this.channels.verifiedSelectedItems;
    if (
      targets.length === 0 ||
      this.channels.loading ||
      this.publishing ||
      this.activeTab === "library"
    )
      return;
    if (!this.composer.hasContent || !this.composer.withinLimit) return;

    const due = this.when ? new Date(this.when).getTime() : 0;
    if (this.when && (!Number.isFinite(due) || due <= Date.now())) {
      await this.dialog.alert("Выберите время в будущем.");
      return;
    }
    if (this.composer.publicationAttempt && this.composer.publicationAttempt.mediaCount !== this.composer.images.length) {
      await this.dialog.alert("Фото предыдущей попытки не сохранены. Сначала проверьте чат или расписание.");
      return;
    }
    // Stop a pending debounce from recreating the draft during upload.
    this.composer.destroy();
    this.composer.autosaving = false;
    this.publishing = true;

    // The primary recipient carries the draft identity and the first
    // persisted attempt; every target then gets its own request key.
    const primary = targets[0];
    let lastReqKey = "";
    let draftId: string | null = null;

    try {
      const primaryKey = this.composer.ensureRequestKey(primary.id, due);
      this.composer.flushAutosave(primary.id);
      if (this.canInteract && this.composer.text.trim()) {
        await this.composer.saveNow(primary.id, () => this.persistCurrentDraft());
        if (this.composer.publicationAttempt?.key !== primaryKey) return;
        draftId = this.composer.activeDraftId;
      }

      const published: PublishedPost[] = [];
      const scheduledOk: StudioChannel[] = [];
      const failures: PublishFailure[] = [];

      for (const ch of targets) {
        lastReqKey = this.composer.ensureRequestKey(ch.id, due);
        const input = {
          channelId: ch.id,
          // The draft is consumed once, after every target succeeded.
          draftId: null,
          text: this.composer.text,
          entities: this.composer.entities.map(entity => ({ ...entity })),
          options: { ...this.composer.options },
          buttonRows: this.composer.images.length <= 1 ? cloneButtonRows(this.composer.buttonRows) : [],
          images: this.composer.images.map(image => ({ ...image })),
          requestKey: lastReqKey,
        };
        try {
          if (due) {
            const ack = await postGoJson<{ scheduled: boolean }>("/api/posts", {
              ...postPayload(input),
              due,
            });
            if (!ack.scheduled)
              throw new Error("Не удалось подтвердить расписание.");
            scheduledOk.push(ch);
          } else {
            const res = await httpApi.publishPost(input);
            published.push(res.post);
          }
        } catch (err) {
          failures.push({
            channelTitle: ch.title,
            reason: err instanceof Error ? err.message : "Не удалось опубликовать пост",
          });
        }
      }

      this.publishSheetOpen = false;
      const succeeded = due ? scheduledOk.length : published.length;
      if (succeeded === 0) {
        safeCall((cp) => cp.HapticFeedback.notificationOccurred("error"));
        await this.dialog.alert(
          failures[0]?.reason || "Не удалось опубликовать пост",
          "Ошибка публикации",
        );
        // A lost response is not an edit: retain the same publication identity.
        this.composer.flushAutosave(this.channels.selectedId);
        await this.loadBootstrap();
        return;
      }

      if (!due) this.drafts.recordPublished(published, null);
      if (draftId && failures.length === 0) {
        try { await consumeDraft(draftId); } catch { this.toast.show(due ? "Публикация запланирована, черновик не удалён" : "Пост опубликован, черновик не удалён"); }
        this.drafts.items = this.drafts.items.filter(
          (d) => d.id !== draftId,
        );
      }

      if (failures.length === 0) {
        this.publishFailures = [];
        if (this.finishPublication(lastReqKey, draftId) && due) {
          this.openLibrary("scheduled");
        }
        safeCall((cp) => cp.HapticFeedback.notificationOccurred("success"));
        this.toast.show(due ? "Публикация запланирована" : "Пост опубликован");
      } else {
        // Delivered targets stay in history; the author keeps the text to
        // retry the failed recipients.
        this.publishFailures = failures;
        safeCall((cp) => cp.HapticFeedback.notificationOccurred("warning"));
      }
    } catch (err) {
      this.publishSheetOpen = false;
      safeCall((cp) => cp.HapticFeedback.notificationOccurred("error"));
      await this.dialog.alert(
        err instanceof Error ? err.message : "Не удалось опубликовать пост",
        "Ошибка публикации",
      );
      // A lost response is not an edit: retain the same publication identity.
      this.composer.flushAutosave(this.channels.selectedId);
      await this.loadBootstrap();
    } finally {
      this.publishing = false;
    }
  }
}
