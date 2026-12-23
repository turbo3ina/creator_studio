<script lang="ts">
  import { session } from "../shared/api/httpApi";
  import { onMount } from "svelte";
  import ChannelSelector from "../features/channels/ChannelSelector.svelte";
  import PostEditor from "../features/editor/PostEditor.svelte";
  import ReaderPreview from "../features/preview/ReaderPreview.svelte";
  import DiffCompareModal from "../features/diff/DiffCompareModal.svelte";
  import AiAssistantModal from "../features/ai-assistant/AiAssistantModal.svelte";
  import SaveTemplateSheet from "../features/templates/SaveTemplateSheet.svelte";
  import AppDialog from "../shared/ui/AppDialog.svelte";
  import StudioTabs from "./ui/StudioTabs.svelte";
  import LibraryPanel from "./ui/LibraryPanel.svelte";
  import PublishConfirmSheet from "./ui/PublishConfirmSheet.svelte";
  import PublishResultModal from "./ui/PublishResultModal.svelte";
  import Toast from "./ui/Toast.svelte";
  import OnboardingSheet from "./ui/OnboardingSheet.svelte";
  import { StudioStore } from "./model/studioStore.svelte";
  import { createHostBridge } from "./model/useHostBridge.svelte";
  import { moveAttachedImage } from "../shared/lib/imageReorder";

  const studio = new StudioStore();
  const hostBridge = createHostBridge(studio);

  let saveTemplateOpen = $state(false);
  let connectOnly = $state(false);
  const onboardingKey = "studio_onboarding_v1_" + window.studioAccount;

  function openOnboarding(onlyConnect = false) {
    connectOnly = onlyConnect;
    studio.onboardingOpen = true;
  }

  async function refreshConnectedChannels() {
    const previousIds = new Set(studio.channels.items.map(c => c.id));
    await studio.loadBootstrap();
    const added = studio.channels.items.filter(c => c.type !== "personal" && c.canPublish && !previousIds.has(c.id));
    if (added.length === 1 && studio.channels.selectedId === null) studio.selectChannel(added[0].id);
  }

  function closeOnboarding() {
    studio.onboardingOpen = false;
    if (!connectOnly) {
      try { localStorage.setItem(onboardingKey, "done"); } catch { /* storage unavailable */ }
    }
  }

  const canSaveTemplate = $derived(
    Boolean(studio.composer.text.trim() && studio.composer.contentJson),
  );

  hostBridge.setupEffects();

  onMount(() => {
    const unmountBridge = hostBridge.mount();
    studio.init();
    try {
      if (!localStorage.getItem(onboardingKey)) openOnboarding();
    } catch {
      openOnboarding();
    }
    return () => {
      unmountBridge();
      studio.destroy();
    };
  });
</script>

<div class="studio-shell" data-tab={studio.activeTab}>
  <ChannelSelector
    channels={studio.channels.items}
    selectedChannelId={studio.channels.selectedId}
    bot={studio.channels.bot}
    loading={studio.channels.loading}
    authError={studio.channels.authError}
    hasBridge={studio.canInteract}
    draftsCount={studio.drafts.items.length}
    libraryOpen={studio.activeTab === "library"}
    onSelect={(id) => studio.selectChannel(id)}
    onHelp={() => openOnboarding()}
    onConnect={() => openOnboarding(true)}
    onRefresh={() => {
      void studio.loadBootstrap();
      studio.toast.show("Список каналов обновлён");
    }}
    onToggleLibrary={() => {
      if (studio.activeTab === "library") {
        studio.setTab("editor");
      } else {
        studio.openLibrary("drafts");
      }
    }}
  />

  {#if studio.activeTab === "library"}
    <LibraryPanel
      bind:section={studio.librarySection}
      drafts={studio.drafts.items}
      posts={studio.drafts.posts}
      channels={studio.channels.items}
      templates={studio.templates.items}
      canSaveCurrentTemplate={canSaveTemplate}
      onClose={() => studio.setTab("editor")}
      onNewPost={() => void studio.startNewPost()}
      onOpenDraft={(draft) => studio.openDraft(draft)}
      onDeleteDraft={(id) => void studio.deleteDraft(id)}
      onUseTemplate={(tpl) => void studio.useTemplate(tpl)}
      onDeleteTemplate={(id) => studio.deleteTemplate(id)}
      onCreateTemplate={(input) => studio.createTemplate(input)}
    />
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
          bind:button={studio.composer.button}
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
        <ReaderPreview
          channel={studio.channels.selected}
          user={studio.channels.user}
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
          button={studio.composer.button}
          hostColorScheme={hostBridge.colorScheme}
        />
      </div>
    </div>

    <div class="bottom-cta-stack">
      <button
        type="button"
        class="secondary-action-btn"
        disabled={!canSaveTemplate}
        onclick={() => (saveTemplateOpen = true)}
      >
        Сохранить как шаблон
      </button>

      {#if !window.ChatPage?.MainButton?.onClick || !window.ChatPage?.MainButton?.setParams}
        <button
          type="button"
          class="standalone-publish-btn"
          disabled={!studio.canPublishNow}
          onclick={() => void studio.requestPublish()}
        >
          {studio.publishing ? "Публикуем…" : studio.publishBtnLabel}
        </button>
      {/if}
    </div>
  </div>

  {#if studio.drafts.lastPublished}
    <PublishResultModal
      post={studio.drafts.lastPublished}
      onClose={() => {
        studio.drafts.lastPublished = null;
        if (studio.activeTab !== "library") studio.activeTab = "editor";
      }}
      onOpenHistory={() => {
        studio.drafts.lastPublished = null;
        studio.openLibrary("history");
      }}
    />
  {/if}

  <PublishConfirmSheet
    bind:open={studio.publishSheetOpen}
    bind:when={studio.when}
    channel={studio.channels.selected}
    imagesCount={studio.composer.images.length}
    button={studio.composer.button}
    bind:options={studio.composer.options}
    publishing={studio.publishing}
    onDirty={() => studio.markDirty()}
    onConfirm={() => void studio.confirmPublish()}
  />

  <SaveTemplateSheet
    bind:open={saveTemplateOpen}
    onCreate={(input) => studio.createTemplate(input)}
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

  <AppDialog
    dialog={studio.dialog.current}
    onRespond={(ok) => studio.dialog.respond(ok)}
  />

  {#if studio.onboardingOpen}
    <OnboardingSheet
      {connectOnly}
      bot={studio.channels.bot}
      channels={studio.channels.items}
      loading={studio.channels.loading}
      authError={studio.channels.authError}
      canCorrect={session.canCorrect}
      onRefresh={refreshConnectedChannels}
      onClose={closeOnboarding}
      onFinish={() => { closeOnboarding(); studio.setTab("editor"); }}
    />
  {/if}
  <Toast message={studio.toast.message} />
</div>

<style>
  .editing:not([hidden]) {
    display: contents;
  }
  .studio-shell {
    width: 100%;
    max-width: 980px;
    min-height: 100dvh;
    margin: 0 auto;
    overflow-x: clip;
    padding: calc(8px + var(--chat-safe-area-inset-top, 0px))
      calc(12px + var(--chat-safe-area-inset-right, 0px))
      calc(14px + var(--chat-safe-area-inset-bottom, 0px))
      calc(12px + var(--chat-safe-area-inset-left, 0px));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .studio-workspace {
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    align-items: stretch;
  }

  .pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    max-width: 100%;
  }

  @media (max-width: 819px) {
    .studio-shell[data-tab="editor"] {
      height: 100dvh;
      min-height: 0;
    }

    .studio-workspace[data-mobile-tab="editor"] .pane-preview {
      display: none;
    }
    .studio-workspace[data-mobile-tab="preview"] .pane-editor {
      display: none;
    }
  }

  @media (min-width: 820px) {
    .studio-shell:not([data-tab="library"]) {
      height: 100dvh;
      min-height: 0;
    }
    .studio-workspace {
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
      grid-template-rows: minmax(0, 1fr);
      align-items: stretch;
    }
    .pane-preview {
      overflow-y: auto;
      overscroll-behavior-y: contain;
      scrollbar-width: thin;
      scrollbar-color: color-mix(in srgb, var(--wb-text) 24%, transparent) transparent;
    }
    .pane-preview :global(.preview-frame) {
      flex: 1 0 auto;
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

  .secondary-action-btn {
    width: 100%;
    border: 1px solid var(--wb-sep);
    border-radius: 11px;
    padding: 10px 14px;
    background: var(--wb-surface);
    color: var(--wb-text);
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    transition:
      opacity 0.14s,
      background 0.14s,
      transform 0.1s;
  }

  .secondary-action-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--wb-text) 5%, var(--wb-surface));
  }

  .secondary-action-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .secondary-action-btn:not(:disabled):active {
    transform: scale(0.99);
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
