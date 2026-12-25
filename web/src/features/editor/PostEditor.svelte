<script lang="ts">
  import { onDestroy } from "svelte";
  import { Editor } from "@tiptap/core";
  import StarterKit from "@tiptap/starter-kit";
  import Underline from "@tiptap/extension-underline";
  import Link from "@tiptap/extension-link";
  import Placeholder from "@tiptap/extension-placeholder";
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
  import PostButtonsZone from "./ui/PostButtonsZone.svelte";
  import CtaButtonSheet from "./ui/CtaButtonSheet.svelte";
  import { createRowId } from "../../shared/lib/postButtons";
  import type {
    AttachedImage,
    PostButton,
    PostButtonRow,
    WbMessageEntity,
  } from "../../shared/types/studio";
  import type { AdaptationRecord } from "../diff/adaptationStore.svelte";

  let {
    text = $bindable(""),
    entities = $bindable<WbMessageEntity[]>([]),
    contentJson = $bindable<Record<string, unknown> | null>(null),
    images = $bindable<AttachedImage[]>([]),
    buttonRows = $bindable<PostButtonRow[]>([]),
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
    buttonRows: PostButtonRow[];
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
  let editingButton = $state<PostButton | null>(null);
  let targetRowId = $state<string | null>(null);
  let draggingButtons = $state(false);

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

  function openNewRowButtonSheet() {
    editingButton = null;
    targetRowId = null;
    ctaSheetOpen = true;
  }

  function openAddToRowSheet(rowId: string) {
    editingButton = null;
    targetRowId = rowId;
    ctaSheetOpen = true;
  }

  function openEditButtonSheet(btn: PostButton) {
    editingButton = btn;
    targetRowId = null;
    ctaSheetOpen = true;
  }

  function handleSaveButton(saved: PostButton) {
    if (editingButton) {
      buttonRows = buttonRows.map((row) => ({
        ...row,
        items: row.items.map((b) => (b.id === saved.id ? saved : b)),
      }));
    } else if (targetRowId && buttonRows.some((r) => r.id === targetRowId)) {
      buttonRows = buttonRows.map((row) =>
        row.id === targetRowId ? { ...row, items: [...row.items, saved] } : row,
      );
    } else {
      buttonRows = [...buttonRows, { id: createRowId(), items: [saved] }];
    }
    editingButton = null;
    targetRowId = null;
    onDirty();
  }

  function handleRemoveButton(id: string) {
    buttonRows = buttonRows
      .map((row) => ({ ...row, items: row.items.filter((b) => b.id !== id) }))
      .filter((row) => row.items.length > 0);
    if (editingButton?.id === id) editingButton = null;
    onDirty();
  }

  function handleChangeButtonRows(next: PostButtonRow[]) {
    buttonRows = next;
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
    if (
      e.currentTarget === e.target ||
      (e.relatedTarget instanceof Node &&
        !e.currentTarget.contains(e.relatedTarget)) ||
      e.relatedTarget === null
    ) {
      dragOver = false;
    }
  }}
  ondrop={(e) => {
    e.preventDefault();
    dragOver = false;
    if (e.dataTransfer?.files?.length) void addImageFiles(e.dataTransfer.files);
  }}
>
  <div class={["editor-main", draggingButtons && "dimmed-for-dnd"]}>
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

    <MediaAttachments bind:images {onDirty} />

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
      {autosaving}
      {draftSavedText}
      onPickFiles={() => fileInputEl?.click()}
      {onOpenAi}
    />
  </div>

  <div class="editor-buttons-section">
    <PostButtonsZone
      bind:rows={buttonRows}
      bind:isDragging={draggingButtons}
      disabledByAlbum={images.length >= 2}
      onAddNewRow={openNewRowButtonSheet}
      onAddToRow={openAddToRowSheet}
      onEdit={openEditButtonSheet}
      onChange={handleChangeButtonRows}
    />
  </div>

  {#if dragOver}
    <div class="drop-overlay">Отпустите, чтобы прикрепить</div>
  {/if}
</section>

<CtaButtonSheet
  bind:open={ctaSheetOpen}
  {editingButton}
  onSave={handleSaveButton}
  onRemove={handleRemoveButton}
/>

<style>
  .editor-card {
    position: relative;
    flex: 1;
    min-height: min-content;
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

  :global(html[data-studio-keyboard-open]) .editor-card :global(.editor-bar),
  :global(html[data-studio-keyboard-open]) .editor-card :global(.media-zone),
  :global(html[data-studio-keyboard-open]) .adapt-strip,
  :global(html[data-studio-keyboard-open]) .editor-buttons-section {
    display: none;
  }

  .editor-card.drag-active {
    border-color: var(--wb-accent);
  }

  .editor-main {
    flex: 1;
    min-height: min-content;
    min-width: 0;
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    transition: opacity 0.18s ease;
  }

  .editor-main.dimmed-for-dnd {
    opacity: 0.48;
    pointer-events: none;
    user-select: none;
  }

  .editor-main > :global(:not(.editor-viewport)) {
    flex-shrink: 0;
  }

  .editor-buttons-section {
    flex-shrink: 0;
    border-top: 1px solid var(--wb-sep);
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
