<script lang="ts">
  import { onDestroy } from "svelte";
  import { Editor } from "@tiptap/core";
  import StarterKit from "@tiptap/starter-kit";
  import Underline from "@tiptap/extension-underline";
  import Link from "@tiptap/extension-link";
  import Placeholder from "@tiptap/extension-placeholder";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import X from "@lucide/svelte/icons/x";
  import { SpoilerMark } from "./spoilerExtension";
  import { normalizeUrlInput } from "../../shared/wb-chat/urlInput";
  import {
    isSafeHttpUrl,
    serializeDocToWb,
  } from "../../shared/wb-chat/serializer";
  import {
    analyzeAndAdaptPaste,
    type AdaptedPasteResult,
  } from "./pasteAdapter";
  import { extractClipboardImages, readImageFiles, MAX_POST_IMAGES, MAX_IMAGE_BYTES } from "./imageFiles";
  import EditorToolbar from "./ui/EditorToolbar.svelte";
  import LinkPopover from "./ui/LinkPopover.svelte";
  import MediaAttachments from "./ui/MediaAttachments.svelte";
  import ScrollThumb from "../../shared/ui/ScrollThumb.svelte";
  import EditorFooter from "./ui/EditorFooter.svelte";
  import CtaButtonSheet from "./ui/CtaButtonSheet.svelte";
  import type {
    AttachedImage,
    PostButton,
    WbMessageEntity,
  } from "../../shared/types/studio";
  import type { AdaptationRecord } from "../diff/adaptationStore.svelte";

  let {
    text = $bindable(""),
    entities = $bindable<WbMessageEntity[]>([]),
    contentJson = $bindable<Record<string, unknown> | null>(null),
    images = $bindable<AttachedImage[]>([]),
    button = $bindable<PostButton | null>(null),
    ctaSheetOpen = $bindable(false),
    draftSavedText = "",
    autosaving = false,
    externalDocVersion = 0,
    externalDoc = null,
    lastAdaptation = null,
    onDirty,
    onToast,
    onOpenAi,
    onPasteAdapted,
    onOpenDiff,
    onDismissAdaptation,
  }: {
    text: string;
    entities: WbMessageEntity[];
    contentJson: Record<string, unknown> | null;
    images: AttachedImage[];
    button: PostButton | null;
    ctaSheetOpen: boolean;
    draftSavedText: string;
    autosaving?: boolean;
    externalDocVersion: number;
    externalDoc: Record<string, unknown> | string | null;
    lastAdaptation: AdaptationRecord | null;
    onDirty: () => void;
    onToast: (msg: string) => void;
    onOpenAi: () => void;
    onPasteAdapted: (res: AdaptedPasteResult) => void;
    onOpenDiff: () => void;
    onDismissAdaptation: () => void;
  } = $props();

  let editorEl = $state<HTMLDivElement | null>(null);
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let editor = $state<Editor | null>(null);
  let activeTick = $state(0);
  let dragOver = $state(false);
  let showLinkPopover = $state(false);
  let linkUrlInput = $state("");

  let readingImages = false;
  let editorDestroyed = false;

  async function addImageFiles(fileList: FileList | File[]) {
    if (readingImages) {
      onToast("Дождитесь прикрепления фотографий");
      return;
    }
    readingImages = true;
    const version = externalDocVersion;
    try {
      const added = await readImageFiles(fileList, images, onToast);
      if (editorDestroyed || version !== externalDocVersion || added.length === 0) return;
      const next = [...images, ...added];
      if (next.length > MAX_POST_IMAGES || next.reduce((sum, img) => sum + img.size, 0) > MAX_IMAGE_BYTES) {
        onToast("Общий лимит: 10 фото и 50 МиБ");
        return;
      }
      images = next;
      onDirty();
      onToast(`Прикреплено файлов: ${added.length}`);
    } catch {
      if (!editorDestroyed && version === externalDocVersion) onToast("Ошибка чтения файла");
    } finally {
      readingImages = false;
    }
  }

  // Mount TipTap editor once container exists
  $effect(() => {
    if (!editorEl || editor) return;

    const instance = new Editor({
      element: editorEl,
      content: contentJson || "",
      extensions: [
        StarterKit.configure({
          heading: false,
          bulletList: false,
          orderedList: false,
          listItem: false,
          horizontalRule: false,
        }),
        Underline,
        SpoilerMark,
        Link.configure({
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          protocols: ["http", "https"],
        }),
        Placeholder.configure({
          placeholder: "Напишите пост…",
        }),
      ],
      editorProps: {
        handlePaste: (_view, event) => {
          const imgFiles = extractClipboardImages(event.clipboardData?.items);
          if (imgFiles.length > 0) {
            event.preventDefault();
            void addImageFiles(imgFiles);
            return true;
          }

          const plain = event.clipboardData?.getData("text/plain") || "";
          const html = event.clipboardData?.getData("text/html") || "";
          if (plain || html) {
            const adapted = analyzeAndAdaptPaste(plain, html);
            if (adapted.wasModified && adapted.adaptedHtml) {
              event.preventDefault();
              const before = instance.state;
              const original = before.tr.insertText(
                adapted.originalText,
                before.selection.from,
                before.selection.to,
              );
              adapted.originalDoc = original.doc.toJSON();
              instance.commands.insertContent(adapted.adaptedHtml);
              onPasteAdapted(adapted);
              return true;
            }
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        const res = serializeDocToWb(ed.state.doc);
        text = res.text;
        entities = res.entities;
        contentJson = ed.getJSON() as Record<string, unknown>;
        activeTick++;
        onDirty();
      },
      onSelectionUpdate: () => {
        activeTick++;
      },
      onTransaction: () => {
        activeTick++;
      },
    });

    editor = instance;
  });

  // Apply external doc changes (auto-restore / draft load / template / clear after publish)
  let lastAppliedVersion = 0;
  $effect(() => {
    if (!editor || externalDocVersion === lastAppliedVersion) return;
    lastAppliedVersion = externalDocVersion;
    if (externalDoc === null) {
      editor.commands.clearContent(false);
    } else {
      editor.commands.setContent(externalDoc, false);
    }
    const res = serializeDocToWb(editor.state.doc);
    text = res.text;
    entities = res.entities;
    contentJson = editor.getJSON() as Record<string, unknown>;
    activeTick++;
  });

  // Global paste listener so Ctrl+V works even when focus is outside the editor
  function handleGlobalPaste(ev: ClipboardEvent) {
    if (
      !editorEl?.getClientRects().length ||
      document.querySelector('[role="dialog"]')
    )
      return;
    if (editorEl && ev.target instanceof Node && editorEl.contains(ev.target)) {
      return;
    }
    const imgFiles = extractClipboardImages(ev.clipboardData?.items);
    if (imgFiles.length > 0) {
      ev.preventDefault();
      void addImageFiles(imgFiles);
    }
  }

  $effect(() => {
    window.addEventListener("paste", handleGlobalPaste);
    return () => window.removeEventListener("paste", handleGlobalPaste);
  });

  onDestroy(() => {
    editorDestroyed = true;
    editor?.destroy();
  });

  function toggleLinkPopover() {
    if (!editor) return;
    const currentHref = editor.getAttributes("link")?.href || "";
    linkUrlInput = currentHref || "";
    showLinkPopover = !showLinkPopover;
  }

  function applyLink() {
    if (!editor) return;
    const trimmed = normalizeUrlInput(linkUrlInput.trim());
    if (!trimmed || trimmed === "https://") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      showLinkPopover = false;
      return;
    }
    if (!isSafeHttpUrl(trimmed)) {
      onToast("Ссылка должна начинаться с http:// или https://");
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: trimmed })
      .run();
    showLinkPopover = false;
  }

  function removeLink() {
    if (!editor) return;
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    showLinkPopover = false;
  }

  function removeCtaButton() {
    button = null;
    onDirty();
  }

  const hasActiveLink = $derived.by(() => {
    void activeTick;
    return Boolean(editor?.isActive("link"));
  });
</script>

<section
  class={["editor-card", dragOver && "drag-active"]}
  aria-label="Редактор поста"
  ondragenter={(e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    dragOver = true;
  }}
  ondragover={(e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    dragOver = true;
  }}
  ondragleave={(e) => {
    if (e.currentTarget === e.target) dragOver = false;
  }}
  ondrop={(e) => {
    e.preventDefault();
    dragOver = false;
    if (e.dataTransfer?.files?.length) void addImageFiles(e.dataTransfer.files);
  }}
>
  <EditorToolbar
    {editor}
    {activeTick}
    linkPopoverOpen={showLinkPopover}
    onToggleLink={toggleLinkPopover}
  />

  {#if showLinkPopover}
    <LinkPopover
      bind:url={linkUrlInput}
      {hasActiveLink}
      onApply={applyLink}
      onRemove={removeLink}
      onCancel={() => (showLinkPopover = false)}
    />
  {/if}

  <div class="editor-viewport">
    <div bind:this={editorEl} class="editor-host" id="editor-content"></div>
    <ScrollThumb target={editorEl} content={editor?.view.dom ?? null} />
  </div>

  <MediaAttachments bind:images {button} {onDirty} />

  {#if button}
    <div class="cta-preview-wrap">
      <div
        class={`cta-preview-bar ${button.style ? `st-${button.style}` : ""}`}
      >
        <button
          type="button"
          class="cta-preview-main"
          onclick={() => (ctaSheetOpen = true)}
          title={`Редактировать кнопку (${button.url})`}
        >
          <span class="cta-preview-text">{button.text}</span>
          <ExternalLink size={13} strokeWidth={2} />
        </button>
        <button
          type="button"
          class="cta-preview-del"
          onclick={removeCtaButton}
          title="Убрать кнопку"
          aria-label="Убрать кнопку"
        >
          <X size={14} strokeWidth={2} />
        </button>
      </div>
    </div>
  {/if}

  {#if lastAdaptation}
    <div class="adapt-strip">
      <span class="adapt-text">{lastAdaptation.title}</span>
      <div class="adapt-actions">
        <button type="button" class="adapt-link" onclick={onOpenDiff}
          >Сравнить</button
        >
        <button
          type="button"
          class="adapt-close"
          onclick={onDismissAdaptation}
          aria-label="Скрыть"
        >
          ✕
        </button>
      </div>
    </div>
  {/if}

  <input
    bind:this={fileInputEl}
    type="file"
    accept="image/*"
    multiple
    class="sr-input"
    onchange={() => {
      if (fileInputEl?.files?.length) {
        void addImageFiles(fileInputEl.files);
        fileInputEl.value = "";
      }
    }}
  />

  <EditorFooter
    utf16Len={text.length}
    imagesCount={images.length}
    hasButton={Boolean(button)}
    {autosaving}
    {draftSavedText}
    onPickFiles={() => fileInputEl?.click()}
    onOpenCta={() => (ctaSheetOpen = true)}
    {onOpenAi}
  />

  {#if dragOver}
    <div class="drop-overlay">Отпустите, чтобы прикрепить</div>
  {/if}
</section>

<CtaButtonSheet bind:open={ctaSheetOpen} bind:button {onDirty} />

<style>
  .editor-card {
    position: relative;
    flex: 1;
    min-height: 0;
    min-width: 0;
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    background: var(--wb-surface);
    border: 1px solid var(--wb-sep);
    border-radius: var(--wb-radius-lg);
    overflow: hidden;
  }

  .editor-card.drag-active {
    border-color: var(--wb-accent);
  }

  .editor-card > :global(:not(.editor-viewport)) {
    flex-shrink: 0;
  }

  .editor-viewport {
    position: relative;
    flex: 1;
    min-height: 72px;
  }

  .editor-host {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    scrollbar-width: none;
  }

  .editor-host::-webkit-scrollbar {
    display: none;
  }

  .editor-host :global(.ProseMirror) {
    flex: 1 0 auto;
    min-height: 0;
    height: auto;
  }

  .sr-input {
    display: none;
  }

  .cta-preview-wrap {
    padding: 0 12px 10px;
  }

  .cta-preview-bar {
    display: flex;
    align-items: center;
    border-radius: 10px;
    border: 1px solid var(--wb-sep);
    background: color-mix(in srgb, var(--wb-text) 5%, transparent);
    color: var(--wb-text);
    overflow: hidden;
  }

  .cta-preview-bar.st-primary {
    border-color: color-mix(in srgb, var(--wb-accent) 32%, transparent);
    background: color-mix(in srgb, var(--wb-accent) 13%, transparent);
    color: var(--wb-accent);
  }

  .cta-preview-bar.st-success {
    border-color: color-mix(in srgb, var(--wb-success) 32%, transparent);
    background: color-mix(in srgb, var(--wb-success) 13%, transparent);
    color: var(--wb-success);
  }

  .cta-preview-bar.st-danger {
    border-color: color-mix(in srgb, var(--wb-danger) 32%, transparent);
    background: color-mix(in srgb, var(--wb-danger) 13%, transparent);
    color: var(--wb-danger);
  }

  .cta-preview-main {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: inherit;
    padding: 8px 10px 8px 12px;
    font-size: 13px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
  }

  .cta-preview-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cta-preview-del {
    border: 0;
    border-left: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    opacity: 0.72;
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    cursor: pointer;
    transition: opacity 0.12s;
  }

  .cta-preview-del:hover {
    opacity: 1;
  }

  .adapt-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 12px;
    border-top: 1px solid var(--wb-sep);
    background: color-mix(in srgb, var(--wb-text) 3%, transparent);
    font-size: 12px;
    color: var(--wb-muted);
  }

  .adapt-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .adapt-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .adapt-link {
    border: 0;
    background: transparent;
    color: var(--wb-accent);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    padding: 0;
  }

  .adapt-close {
    border: 0;
    background: transparent;
    color: var(--wb-muted);
    font-size: 12px;
    cursor: pointer;
    padding: 0 2px;
  }

  .drop-overlay {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--wb-surface) 90%, var(--wb-accent));
    display: grid;
    place-items: center;
    font-weight: 600;
    color: var(--wb-accent);
    border: 1.5px dashed var(--wb-accent);
    border-radius: var(--wb-radius-lg);
    pointer-events: none;
    z-index: 10;
  }
</style>
