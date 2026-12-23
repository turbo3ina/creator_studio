<script lang="ts">
  import type { Editor } from "@tiptap/core";
  import Bold from "@lucide/svelte/icons/bold";
  import Italic from "@lucide/svelte/icons/italic";
  import Underline from "@lucide/svelte/icons/underline";
  import Strikethrough from "@lucide/svelte/icons/strikethrough";
  import EyeOff from "@lucide/svelte/icons/eye-off";
  import Quote from "@lucide/svelte/icons/quote";
  import Code from "@lucide/svelte/icons/code";
  import FileCode2 from "@lucide/svelte/icons/file-code-2";
  import Link2 from "@lucide/svelte/icons/link-2";
  import Undo2 from "@lucide/svelte/icons/undo-2";
  import Redo2 from "@lucide/svelte/icons/redo-2";

  let {
    font = $bindable("inherit"),
    editor = null,
    activeTick = 0,
    linkPopoverOpen = false,
    onToggleLink,
  }: {
    font: string;
    editor: Editor | null;
    activeTick: number;
    linkPopoverOpen: boolean;
    onToggleLink: () => void;
  } = $props();

  function isActive(name: string): boolean {
    void activeTick;
    return Boolean(editor?.isActive(name));
  }
</script>

<div class="toolbar-wrap">
  <div class="toolbar" role="toolbar" aria-label="Форматирование текста">
    <select
      aria-label="Шрифт редактора"
      bind:value={font}
      title="Только в редакторе. Для публикации используйте моноширинный код."
    >
      <option value="inherit">Обычный</option><option value="Georgia, serif"
        >Georgia</option
      >
      <option value="Arial, sans-serif">Arial</option><option value="monospace"
        >Моно</option
      >
    </select>
    <button
      type="button"
      class={["tbtn", isActive("bold") && "active"]}
      onclick={() => editor?.chain().focus().toggleBold().run()}
      title="Жирный (⌘B)"
      aria-label="Жирный"
    >
      <Bold size={15} strokeWidth={2.2} />
    </button>
    <button
      type="button"
      class={["tbtn", isActive("italic") && "active"]}
      onclick={() => editor?.chain().focus().toggleItalic().run()}
      title="Курсив (⌘I)"
      aria-label="Курсив"
    >
      <Italic size={15} strokeWidth={2} />
    </button>
    <button
      type="button"
      class={["tbtn", isActive("underline") && "active"]}
      onclick={() => editor?.chain().focus().toggleUnderline().run()}
      title="Подчёркнутый (⌘U)"
      aria-label="Подчёркнутый"
    >
      <Underline size={15} strokeWidth={2} />
    </button>
    <button
      type="button"
      class={["tbtn", isActive("strike") && "active"]}
      onclick={() => editor?.chain().focus().toggleStrike().run()}
      title="Зачёркнутый"
      aria-label="Зачёркнутый"
    >
      <Strikethrough size={15} strokeWidth={2} />
    </button>

    <span class="sep" aria-hidden="true"></span>

    <button
      type="button"
      class={["tbtn", isActive("spoiler") && "active"]}
      onclick={() => editor?.chain().focus().toggleSpoiler().run()}
      title="Спойлер (⌘⇧P)"
      aria-label="Спойлер"
    >
      <EyeOff size={15} strokeWidth={1.9} />
    </button>
    <button
      type="button"
      class={["tbtn", isActive("blockquote") && "active"]}
      onclick={() => editor?.chain().focus().toggleBlockquote().run()}
      title="Цитата"
      aria-label="Цитата"
    >
      <Quote size={15} strokeWidth={1.9} />
    </button>
    <button
      type="button"
      class={["tbtn", isActive("code") && "active"]}
      onclick={() => editor?.chain().focus().toggleCode().run()}
      title="Моноширинный код"
      aria-label="Код"
    >
      <Code size={15} strokeWidth={1.9} />
    </button>
    <button
      type="button"
      class={["tbtn", isActive("codeBlock") && "active"]}
      onclick={() => editor?.chain().focus().toggleCodeBlock().run()}
      title="Блок кода"
      aria-label="Блок кода"
    >
      <FileCode2 size={15} strokeWidth={1.9} />
    </button>
    <button
      type="button"
      class={["tbtn", (isActive("link") || linkPopoverOpen) && "active"]}
      onclick={onToggleLink}
      title="Ссылка"
      aria-label="Ссылка"
    >
      <Link2 size={15} strokeWidth={1.9} />
    </button>

    <span class="sep" aria-hidden="true"></span>

    <button
      type="button"
      class="tbtn"
      onclick={() => editor?.chain().focus().undo().run()}
      title="Отменить (⌘Z)"
      aria-label="Отменить"
    >
      <Undo2 size={15} strokeWidth={1.9} />
    </button>
    <button
      type="button"
      class="tbtn"
      onclick={() => editor?.chain().focus().redo().run()}
      title="Повторить (⌘⇧Z)"
      aria-label="Повторить"
    >
      <Redo2 size={15} strokeWidth={1.9} />
    </button>
  </div>
</div>

<style>
  select {
    font-size: 12px;
    border: 0;
    border-radius: 6px;
    color: var(--wb-text);
    background: var(--wb-bg-sec);
    padding: 6px;
  }
  .toolbar-wrap {
    position: relative;
    min-width: 0;
    width: 100%;
    max-width: 100%;
    border-bottom: 1px solid var(--wb-sep);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    width: 100%;
    padding: 6px 8px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .toolbar::-webkit-scrollbar {
    display: none;
  }

  .sep {
    width: 1px;
    height: 16px;
    background: var(--wb-sep);
    margin: 0 4px;
    flex-shrink: 0;
  }

  .tbtn {
    width: 32px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--wb-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    transition:
      background 0.12s,
      color 0.12s;
  }

  .tbtn:hover {
    background: color-mix(in srgb, var(--wb-text) 7%, transparent);
    color: var(--wb-text);
  }

  .tbtn.active {
    background: color-mix(in srgb, var(--wb-accent) 15%, transparent);
    color: var(--wb-accent);
  }
</style>
