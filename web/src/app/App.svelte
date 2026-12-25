<script lang="ts">
  import { session, currentOnboarding, saveOnboarding } from "../shared/api/httpApi";
  import {
    normalizeStep,
    shouldAutoShowOnboarding,
    usesConnectSheet,
    type OnboardingStep,
    type OnboardingStatus,
  } from "../features/onboarding/state";
  import { onMount } from "svelte";
  import ChannelSelector from "../features/channels/ChannelSelector.svelte";
  import PostEditor from "../features/editor/PostEditor.svelte";
  import ReaderPreview from "../features/preview/ReaderPreview.svelte";
  import DiffCompareModal from "../features/diff/DiffCompareModal.svelte";
  import AiAssistantModal from "../features/ai-assistant/AiAssistantModal.svelte";
  import AppDialog from "../shared/ui/AppDialog.svelte";
  import StudioTabs from "./ui/StudioTabs.svelte";
  import OverlayScrollArea from "../shared/ui/OverlayScrollArea.svelte";
  import LibraryPanel from "./ui/LibraryPanel.svelte";
  import PublishConfirmSheet from "./ui/PublishConfirmSheet.svelte";
  import PublishResultModal from "./ui/PublishResultModal.svelte";
  import Toast from "./ui/Toast.svelte";
  import OnboardingSheet from "./ui/OnboardingSheet.svelte";
  import OnboardingTour from "./ui/OnboardingTour.svelte";
  import { StudioStore } from "./model/studioStore.svelte";
  import { createHostBridge } from "./model/useHostBridge.svelte";
  import { moveAttachedImage } from "../shared/lib/imageReorder";
  import { keyboardVisible } from "../shared/wb-chat/viewport";

  const studio = new StudioStore();
  const hostBridge = createHostBridge(studio, () => $keyboardVisible);

  let onboardingStep = $state<OnboardingStep>("connect");
  let onboardingConnectAsSheet = $state(true);
  let onboardingSaving = $state(false);

  function recordOnboarding(status: OnboardingStatus, step: OnboardingStep) {
    return saveOnboarding({ status, step }).catch(() => {
      if (status !== "in_progress") studio.toast.show("Знакомство сохранено на устройстве. Повторим синхронизацию при входе.");
    });
  }
  function openOnboarding(step: OnboardingStep = "connect", connectAsSheet = true) {
    const normalized = normalizeStep(step, session.canCorrect);
    const showSheet = usesConnectSheet(normalized, connectAsSheet);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    studio.closeChannelPicker();
    studio.publishSheetOpen = false;
    studio.ctaSheetOpen = false;
    studio.adaptation.aiModalOpen = false;
    studio.adaptation.diffModalOpen = false;
    if (!showSheet && studio.activeTab !== "editor") studio.activeTab = "editor";
    onboardingStep = normalized;
    onboardingConnectAsSheet = connectAsSheet;
    studio.onboardingOpen = true;
    studio.onboardingSheetOpen = showSheet;
    void recordOnboarding("in_progress", normalized);
  }
  function openHelpTour() {
    if (studio.onboardingOpen) {
      closeOnboarding("skipped");
      return;
    }
    openOnboarding("connect", false);
  }
  function progressOnboarding(step: OnboardingStep) {
    const normalized = normalizeStep(step, session.canCorrect);
    const showSheet = usesConnectSheet(normalized, onboardingConnectAsSheet);
    if (!showSheet && studio.activeTab !== "editor") {
      studio.activeTab = "editor";
    }
    onboardingStep = normalized;
    studio.onboardingSheetOpen = showSheet;
    void recordOnboarding("in_progress", normalized);
  }

  async function refreshConnectedChannels() {
    const previousIds = new Set(studio.channels.items.map(c => c.id));
    const channels = await studio.refreshChannels();
    const added = channels.filter(c => !previousIds.has(c.id));
    if (added.length === 1 && studio.channels.selectedIds.length === 0) studio.selectChannel(added[0].id);
    return channels;
  }

  function connectionComplete(chatId?: number) {
    if (chatId != null && !studio.channels.selectedIds.includes(chatId)) {
      studio.selectChannel(chatId);
    }
    studio.toast.show("Канал или группа подключены");
  }

  function closeOnboarding(status: "completed" | "skipped") {
    if (!studio.onboardingOpen) return;
    const stepToSave = status === "completed" ? "library" : onboardingStep;
    studio.onboardingOpen = false;
    studio.onboardingSheetOpen = false;
    onboardingSaving = true;
    void recordOnboarding(status, stepToSave).finally(() => {
      onboardingSaving = false;
    });
  }

  hostBridge.setupEffects();

  onMount(() => {
    const unmountBridge = hostBridge.mount();
    studio.init();
    const saved = currentOnboarding();
    if (shouldAutoShowOnboarding(saved)) {
      openOnboarding(saved.step, true);
    }
    return () => {
      unmountBridge();
      studio.destroy();
    };
  });
</script>

<div class="studio-shell" data-tab={studio.activeTab} inert={studio.dialog.open && !studio.publishSheetOpen}>
  <ChannelSelector
    channels={studio.channels.items}
    selectedChannelIds={studio.channels.selectedIds}
    loading={studio.channels.loading}
    authError={studio.channels.authError}
    partial={studio.channels.partial}
    hasBridge={studio.canInteract}
    draftsCount={studio.drafts.items.length}
    libraryOpen={studio.activeTab === "library"}
    tourActive={studio.onboardingOpen && !studio.onboardingSheetOpen}
    bind:modalOpen={studio.channelPickerOpen}
    onToggle={(id) => studio.selectChannel(id)}
    onCloseModal={() => studio.finishChannelPick()}
    onHelp={openHelpTour}
    onRefresh={refreshConnectedChannels}
    onConnected={connectionComplete}
    onToggleLibrary={() => {
      if (studio.activeTab === "library") {
        studio.setTab("editor");
      } else {
        studio.openLibrary("drafts");
      }
    }}
  />

  {#if studio.activeTab === "library"}
    <OverlayScrollArea id="library-scroll" label="Прокрутка библиотеки">
    <LibraryPanel
      bind:section={studio.librarySection}
      drafts={studio.drafts.items}
      posts={studio.drafts.posts}
      channels={studio.channels.items}
      templates={studio.templates.items}
      openingSavedPost={studio.openingSavedPost || studio.libraryLoading}
      onOpenHistoryPost={(post) => void studio.openHistoryPost(post)}
      onOpenScheduled={(job) => void studio.openScheduledPost(job)}
      onCancelScheduled={(key) => studio.cancelScheduledPost(key)}
      onClose={() => studio.setTab("editor")}
      onNewPost={() => void studio.startNewPost()}
      onOpenDraft={(draft) => studio.openDraft(draft)}
      onDeleteDraft={(id) => void studio.deleteDraft(id)}
      onUseTemplate={(tpl) => void studio.useTemplate(tpl)}
      onDeleteTemplate={(id) => studio.deleteTemplate(id)}
      onCreateTemplate={(draft, input) => studio.createTemplate(draft, input)}
    />
    </OverlayScrollArea>
  {/if}
  <div class="editing" hidden={studio.activeTab === "library"}>
    <StudioTabs
      activeTab={studio.activeTab}
      onSelect={(tab) => studio.setTab(tab)}
    />

    <!-- На широком экране (>= 820px) показываем split-view: редактор + живое превью рядом -->
    <div class="studio-workspace" data-mobile-tab={studio.activeTab}>
      <div class="pane pane-editor">
        <PostEditor
          bind:text={studio.composer.text}
          bind:entities={studio.composer.entities}
          bind:contentJson={studio.composer.contentJson}
          bind:images={studio.composer.images}
          bind:buttonRows={studio.composer.buttonRows}
          bind:ctaSheetOpen={studio.ctaSheetOpen}
          draftSavedText={studio.composer.draftSavedText}
          autosaving={studio.composer.autosaving}
          externalDocVersion={studio.composer.externalDocVersion}
          externalDoc={studio.composer.externalDoc}
          lastAdaptation={studio.adaptation.current}
          onDirty={() => studio.markDirty()}
          onToast={(msg) => studio.toast.show(msg)}
          onOpenAi={() =>
            session.canCorrect
              ? (studio.adaptation.aiModalOpen = true)
              : studio.toast.show("Помощник не настроен на сервере")}
          onPasteAdapted={(res) => studio.handlePasteAdapted(res)}
          onOpenDiff={() => (studio.adaptation.diffModalOpen = true)}
          onDismissAdaptation={() => studio.adaptation.clear()}
        />
      </div>

      <div class="pane pane-preview">
        <OverlayScrollArea id="preview-scroll" label="Прокрутка превью">
        <ReaderPreview
          channel={studio.channels.selected}
          text={studio.composer.text}
          entities={studio.composer.entities}
          images={studio.composer.images}
          onMoveImage={(sourceId, targetId) => {
            const next = moveAttachedImage(studio.composer.images, sourceId, targetId);
            if (next === studio.composer.images) return;
            studio.composer.images = next;
            studio.markDirty();
          }}
          options={studio.composer.options}
          buttonRows={studio.composer.buttonRows}
          hostColorScheme={hostBridge.colorScheme}
        />
        </OverlayScrollArea>
      </div>
    </div>

    {#if !$keyboardVisible && (!window.ChatPage?.MainButton?.onClick || !window.ChatPage?.MainButton?.setParams) && !studio.channelPickerOpen && !studio.ctaSheetOpen}
      <div class="bottom-cta-stack">
        <button
          type="button"
          class="standalone-publish-btn"
          data-tour="publish"
          disabled={!studio.canPublishNow}
          onclick={() => void studio.requestPublish()}
        >
          {studio.publishing ? "Публикуем…" : studio.publishBtnLabel}
        </button>
      </div>
    {/if}
  </div>

  {#if studio.drafts.lastPublished.length > 0 || studio.publishFailures.length > 0}
    <PublishResultModal
      posts={studio.drafts.lastPublished}
      failures={studio.publishFailures}
      onClose={() => {
        studio.drafts.lastPublished = [];
        studio.publishFailures = [];
        if (studio.activeTab !== "library") studio.activeTab = "editor";
      }}
      onOpenHistory={() => {
        studio.drafts.lastPublished = [];
        studio.publishFailures = [];
        studio.openLibrary("history");
      }}
    />
  {/if}

  <PublishConfirmSheet
    bind:open={studio.publishSheetOpen}
    bind:when={studio.when}
    channels={studio.channels.selectedItems}
    imagesCount={studio.composer.images.length}
    buttonRows={studio.composer.buttonRows}
    bind:options={studio.composer.options}
    publishing={studio.publishing}
    hostColorScheme={window.ChatPage?.colorScheme ? hostBridge.colorScheme : undefined}
    onDirty={() => studio.markDirty()}
    onConfirm={() => void studio.confirmPublish()}
  />

  <AiAssistantModal
    open={studio.adaptation.aiModalOpen}
    currentText={studio.composer.text}
    onApplyResult={(res) => studio.applyAiResult(res)}
    onOpenFullDiff={(res) => studio.openAiFullDiff(res)}
    onClose={() => (studio.adaptation.aiModalOpen = false)}
  />

  <DiffCompareModal
    open={studio.adaptation.diffModalOpen && Boolean(studio.adaptation.current)}
    title={studio.adaptation.current?.title || "Сравнение текста"}
    subtitle={studio.adaptation.current?.subtitle || ""}
    originalText={studio.adaptation.current?.originalText || ""}
    adaptedText={studio.adaptation.current?.adaptedText || ""}
    issues={studio.adaptation.current?.issues || []}
    primaryLabel={studio.adaptation.current?.alreadyApplied
      ? "Оставить адаптированный"
      : "Применить адаптированный"}
    secondaryLabel="Вернуть оригинал"
    onApplyAdapted={() => studio.applyDiff()}
    onRevertOriginal={() => studio.revertDiff()}
    onClose={() => (studio.adaptation.diffModalOpen = false)}
  />

  {#if studio.onboardingOpen && studio.onboardingSheetOpen}
    <OnboardingSheet
      bot={studio.channels.bot}
      channels={studio.channels.items}
      selectedChannelIds={studio.channels.selectedIds}
      loading={studio.channels.loading}
      authError={studio.channels.authError || (!studio.channels.loading && studio.channels.partial ? "Список неполный. Попробуйте открыть список получателей повторно." : "")}
      canCorrect={session.canCorrect}
      onSelect={(id) => studio.selectChannel(id)}
      onRefresh={refreshConnectedChannels}
      onConnected={connectionComplete}
      saving={onboardingSaving}
      onClose={() => closeOnboarding("skipped")}
      onContinue={() => progressOnboarding("editor")}
    />
  {/if}

  {#if studio.onboardingOpen && !studio.onboardingSheetOpen}
    <OnboardingTour
      step={onboardingStep}
      canCorrect={session.canCorrect}
      connectAsSheet={onboardingConnectAsSheet}
      saving={onboardingSaving}
      onStepChange={(next) => progressOnboarding(next)}
      onBackToConnect={() => progressOnboarding("connect")}
      onClose={() => closeOnboarding("skipped")}
      onFinish={() => { closeOnboarding("completed"); studio.setTab("editor"); }}
    />
  {/if}
  <Toast message={studio.toast.message} />
</div>

<AppDialog
  dialog={studio.dialog.current}
  native={studio.publishSheetOpen}
  onRespond={(ok) => studio.dialog.respond(ok)}
/>

<style>
  .editing:not([hidden]) {
    display: contents;
  }
  .studio-shell {
    position: fixed;
    top: var(--studio-viewport-top, 0px);
    left: 0;
    right: 0;
    width: 100%;
    max-width: 980px;
    height: var(--studio-viewport-height, 100dvh);
    min-height: 0;
    margin: 0 auto;
    overflow: hidden;
    padding: calc(8px + var(--chat-safe-area-inset-top, 0px))
      calc(12px + var(--chat-safe-area-inset-right, 0px))
      calc(14px + var(--studio-safe-bottom))
      calc(12px + var(--chat-safe-area-inset-left, 0px));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  :global(html[data-studio-keyboard-open]) .studio-shell {
    padding-bottom: 6px;
  }

  /* WebKit can pan its native scroll view without changing document.scrollTop.
     Anchor the single shell to document coordinates, not a second fixed viewport. */
  :global(html[data-studio-keyboard-scroll-lock]) .studio-shell {
    position: absolute;
    top: var(--studio-viewport-page-top, 0px);
  }

  :global(html[data-studio-static-keyboard]) .studio-shell {
    overflow: clip;
  }

  .studio-workspace {
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: 12px;
    align-items: stretch;
  }

  .pane-preview :global(.preview-frame) {
    flex: 1 0 auto;
  }

  .pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    max-width: 100%;
  }

  .pane-editor {
    overflow-y: auto;
    overscroll-behavior-y: contain;
  }

  .studio-shell[data-tab="library"] {
    /* The native publish button is hidden here; keep only the edge spacing. */
    padding-bottom: max(12px, var(--studio-safe-bottom));
  }

  @media (max-width: 819px) {
    .studio-workspace[data-mobile-tab="editor"] .pane-preview {
      display: none;
    }
    .studio-workspace[data-mobile-tab="preview"] .pane-editor {
      display: none;
    }
  }

  @media (min-width: 820px) {
    .studio-workspace {
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
      align-items: stretch;
    }
  }

  .bottom-cta-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
    position: sticky;
    bottom: 10px;
    z-index: 20;
  }

  .standalone-publish-btn {
    width: 100%;
    border: 0;
    border-radius: 12px;
    padding: 12px 16px;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
    font-size: 14.5px;
    font-weight: 650;
    cursor: pointer;
    transition:
      opacity 0.14s,
      transform 0.1s;
  }

  .standalone-publish-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .standalone-publish-btn:not(:disabled):active {
    transform: scale(0.99);
  }
</style>
