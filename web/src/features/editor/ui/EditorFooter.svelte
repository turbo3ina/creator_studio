<script lang="ts">
  import Paperclip from "@lucide/svelte/icons/paperclip";
  import SquareArrowOutUpRight from "@lucide/svelte/icons/square-arrow-out-up-right";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import { MAX_TEXT_UTF16 } from "../../../shared/wb-chat/serializer";

  let {
    utf16Len = 0,
    imagesCount = 0,
    hasButton = false,
    autosaving = false,
    draftSavedText = "",
    onPickFiles,
    onOpenCta,
    onOpenAi,
  }: {
    utf16Len: number;
    imagesCount: number;
    hasButton: boolean;
    autosaving: boolean;
    draftSavedText: string;
    onPickFiles: () => void;
    onOpenCta: () => void;
    onOpenAi: () => void;
  } = $props();

  const isOverLimit = $derived(utf16Len > MAX_TEXT_UTF16);
  const isNearLimit = $derived(
    !isOverLimit && utf16Len > MAX_TEXT_UTF16 * 0.85,
  );
</script>

<div class="editor-bar">
  <div class="bar-tools">
    <button
      type="button"
      class={["ico-btn", imagesCount > 0 && "active"]}
      onclick={onPickFiles}
      title="Прикрепить файлы или фото"
      aria-label="Прикрепить файлы или фото"
    >
      <Paperclip size={17} strokeWidth={1.85} />
      {#if imagesCount > 0}
        <span class="ico-badge">{imagesCount}</span>
      {/if}
    </button>

    <button
      type="button"
      class={["ico-btn", "btn-with-label", hasButton && "active"]}
      onclick={onOpenCta}
      title={hasButton
        ? "Редактировать кнопку под постом"
        : "Добавить URL-кнопку под постом"}
      aria-label="Кнопка под постом"
    >
      <SquareArrowOutUpRight size={15} strokeWidth={1.85} />
      <span>Кнопка</span>
    </button>

    <button
      type="button"
      class="ico-btn"
      onclick={onOpenAi}
      title="ИИ-помощник"
      aria-label="ИИ-помощник"
    >
      <Sparkles size={17} strokeWidth={1.85} />
    </button>
  </div>

  <div class="bar-meta">
    {#if autosaving}
      <span class="save-state">Сохраняю…</span>
    {:else if draftSavedText}
      <span class="save-state">{draftSavedText}</span>
    {/if}

    <span class={["char-count", isNearLimit && "warn", isOverLimit && "over"]}>
      {utf16Len} / {MAX_TEXT_UTF16}
    </span>
  </div>
</div>

<style>
  .editor-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-top: 1px solid var(--wb-sep);
  }

  .bar-tools {
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
  }

  .ico-btn {
    position: relative;
    height: 32px;
    min-width: 32px;
    padding: 0 7px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--wb-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 550;
    white-space: nowrap;
    transition:
      background 0.12s,
      color 0.12s;
  }

  .btn-with-label {
    padding: 0 9px;
  }

  .ico-btn:hover {
    background: color-mix(in srgb, var(--wb-text) 7%, transparent);
    color: var(--wb-text);
  }

  .ico-btn.active {
    background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
    color: var(--wb-accent);
  }

  .ico-badge {
    font-size: 11px;
    font-weight: 650;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .bar-meta {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    font-size: 11.5px;
    color: var(--wb-muted);
    padding-right: 4px;
  }

  .save-state {
    opacity: 0.72;
  }

  .char-count {
    font-variant-numeric: tabular-nums;
    opacity: 0.85;
  }

  .char-count.warn {
    color: var(--wb-warn);
    font-weight: 600;
    opacity: 1;
  }

  .char-count.over {
    color: var(--wb-danger);
    font-weight: 700;
    opacity: 1;
  }
</style>
