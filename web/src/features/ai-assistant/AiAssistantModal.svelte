<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import { keyboardVisible } from "../../shared/wb-chat/viewport";
  import { withAiDeadline, type AiAssistResult } from "./assistant";
  import { postGoJson } from "../../shared/api/httpApi";
  import { analyzeAndAdaptPaste } from "../editor/pasteAdapter";
  import { computeTextDiff } from "../diff/textDiff";
  import AiResultCard from "./ui/AiResultCard.svelte";

  let {
    open = false,
    currentText = "",
    onApplyResult,
    onOpenFullDiff,
    onClose,
  }: {
    open: boolean;
    currentText: string;
    onApplyResult: (result: AiAssistResult) => void;
    onOpenFullDiff: (result: AiAssistResult) => void;
    onClose: () => void;
  } = $props();

  const presets = [
    ["writer", "Написать пост"],
    ["ideas", "Идеи"],
    ["expand", "Развить мысль"],
    ["headline", "Заголовок"],
    ["editor", "Улучшить текст"],
    ["corrector", "Исправить"],
    ["shortener", "Сократить"],
    ["hook", "Хук + призыв"],
    ["style", "Изменить стиль"],
    ["custom", "Своя задача"],
  ];
  let selected = $state(0);
  let group = $state(0);
  let brief = $state(["", ""]);
  let customPrompt = $state("");
  let promptFocused = $state(false);
  let tone = $state("Дружелюбный");
  let busy = $state(false);
  let error = $state("");
  let result = $state<AiAssistResult | null>(null);
  const inlineDiff = $derived(
    result ? computeTextDiff(result.originalText, result.adaptedText) : null,
  );
  const key = $derived(presets[selected][0]);
  const hideActions = $derived($keyboardVisible && ((selected >= 2 && key !== "custom") || promptFocused));
  const source = $derived(
    (selected < 2 && brief[selected].trim()) || currentText,
  );
  const canRun = $derived(key === "custom" ? !!customPrompt.trim() : !!source.trim());
  let revision = 0;
  let active: AbortController | null = null;
  function cancelRun() {
    revision++;
    active?.abort();
    active = null;
    busy = false;
  }
  function clear() {
    cancelRun();
    error = "";
    result = null;
  }
  $effect(() => {
    if (!open) {
      clear();
      promptFocused = false;
    }
  });
  async function trigger() {
    if (!canRun || busy) return;
    const id = ++revision;
    const controller = new AbortController();
    active = controller;
    error = "";
    busy = true;
    try {
      const data = await withAiDeadline(signal => postGoJson<{ text: string }>("/api/ai/correct", {
        text: source,
        agent: key,
        style: key === "style" ? tone : undefined,
        instruction: key === "custom" ? customPrompt.trim() : undefined,
      }, false, signal), controller);
      if (id !== revision) return;
      if (typeof data.text !== "string" || !data.text.trim()) {
        error = "ИИ вернул пустой или некорректный ответ. Попробуйте ещё раз.";
        return;
      }
      if (data.text === currentText) {
        error = "Помощник не предложил изменений.";
        return;
      }
      const adapted = analyzeAndAdaptPaste(data.text);
      result = {
        actionLabel: presets[selected][1],
        summary: currentText.trim() ? "Проверьте текст перед заменой" : "Проверьте текст перед добавлением",
        originalText: currentText,
        adaptedText: adapted.adaptedText,
        adaptedHtml: adapted.adaptedHtml,
      };
    } catch (e) {
      if (id === revision)
        error = e instanceof Error ? e.message : "Ошибка сети";
    } finally {
      if (id === revision) {
        active = null;
        busy = false;
      }
    }
  }
</script>

<BottomSheet
  lowerActions
  {open}
  title="ИИ-помощник"
  polished
  subtitle={group === 2 ? "Опишите свою задачу" : group === 1 ? "Выберите действие для текста в редакторе" : "Создайте текст по теме или тезисам"}
  {onClose}
>
  <div class="tabs">
    {#each ["Создать", "Редактировать", "Своя задача"] as title, i}
      <button
        type="button"
        aria-pressed={group === i}
        class={{ chosen: group === i }}
        onclick={() => {
          clear();
          group = i;
          promptFocused = false;
          selected = [0, 4, presets.length - 1][i];
        }}>{title}</button
      >
    {/each}
  </div>
  {#if group !== 2}
    <div class="presets-grid">
      {#each presets as p, i}
        {#if group === 0 ? i < 4 : i >= 4 && i < presets.length - 1}
          <button
            type="button"
            aria-pressed={selected === i}
            class={["preset-btn", selected === i && "active"]}
            onclick={() => {
              clear();
              selected = i;
            }}><span class="p-lbl">{p[1]}</span>{#if selected === i}<Check size={16} strokeWidth={1.75} />{/if}</button
          >
        {/if}
      {/each}
    </div>
  {/if}
  {#if selected < 2}
    <textarea
      rows="3"
      maxlength="4096"
      class="prompt-input"
      bind:value={brief[selected]}
      data-studio-static-input
      onfocus={() => (promptFocused = true)}
      onblur={() => (promptFocused = false)}
      oninput={(event) => {
        if (document.activeElement === event.currentTarget) promptFocused = true;
        clear();
      }}
      placeholder={selected === 0
        ? "Тема, аудитория и пожелания. По умолчанию текст редактора"
        : "Тематика канала и интересы читателей"}
    ></textarea>
  {:else if key === "style"}
    <!-- Safari: don't let Vaul capture the native select's pointer (vaul#592). -->
    <select
      aria-label="Стиль текста"
      class="prompt-input"
      bind:value={tone}
      onpointerdown={(event) => event.stopPropagation()}
      onchange={clear}
    >
      {#each ["Дружелюбный", "Деловой", "Нейтральный", "Разговорный", "Экспертный"] as t}<option
          >{t}</option
        >{/each}
    </select>
  {:else if key === "custom"}
    <textarea
      maxlength="2000"
      rows="3"
      class="prompt-input"
      bind:value={customPrompt}
      oninput={(event) => {
        if (document.activeElement === event.currentTarget) promptFocused = true;
        clear();
      }}
      aria-label="Своя задача"
      data-studio-static-input
      onfocus={() => (promptFocused = true)}
      onblur={() => (promptFocused = false)}
      placeholder="Опишите задачу, например: написать анонс распродажи"
    ></textarea>
  {/if}
  {#if !hideActions}
    {#if !source.trim() && selected >= 2 && key !== "custom"}<small>Сначала добавьте текст в редактор</small>{/if}
    {#if !result}
      <button type="button" class="prompt-send" disabled={busy || !canRun} onclick={trigger}>
        {key === "custom" ? "Выполнить задачу" : presets[selected][1]}
      </button>
    {/if}
    {#if error}<span role="alert">{error}</span>{/if}
    {#if busy}
      <div class="thinking-box">
        <span class="spinner"></span>
        <span>Готовлю вариант текста…</span>
        <button type="button" class="cancel-generation" onclick={() => { cancelRun(); error = "Генерация отменена."; }}>Отменить</button>
      </div>
    {/if}
    {#if result && inlineDiff}
      <AiResultCard
        {result}
        segments={inlineDiff.segments}
      />
    {/if}
  {/if}
  {#snippet footer()}
    {#if result && !hideActions}
      <div class="result-actions">
        <button type="button" class="result-secondary" disabled={busy} onclick={() => result && onOpenFullDiff(result)}>Сравнить</button>
        <button type="button" class="result-secondary" disabled={busy || !canRun} onclick={trigger}>Ещё вариант</button>
        <button type="button" class="prompt-send result-apply" disabled={busy} onclick={() => {
          if (result) { onApplyResult(result); onClose(); }
        }}>Применить в редактор</button>
      </div>
    {/if}
  {/snippet}
</BottomSheet>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    background: var(--wb-bg-sec);
    border-radius: 11px;
  }
  .tabs button {
    flex: 1;
    background: none;
    color: inherit;
    border: none;
    border-radius: 8px;
    font-size: 13px;
    min-height: 36px;
    padding: 8px 4px;
    cursor: pointer;
  }
  .tabs .chosen {
    background: var(--wb-surface);
    color: var(--wb-link);
  }
  small {
    color: var(--wb-polish-muted, var(--wb-muted));
  }
  .prompt-send {
    min-height: 44px;
  }

  .presets-grid {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .preset-btn {
    border: 1px solid var(--wb-sep);
    background: var(--wb-bg);
    border-radius: 8px;
    min-height: 44px;
    padding: 8px;
    text-align: left;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    transition:
      border-color 0.14s,
      background 0.14s;
  }

  .preset-btn:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--wb-accent) 45%, transparent);
  }

  .preset-btn.active {
    border-color: var(--wb-accent);
    background: color-mix(in srgb, var(--wb-accent) 9%, var(--wb-bg));
  }

  .preset-btn:last-child:nth-child(odd) { grid-column: 1 / -1; }
  .preset-btn :global(svg) { flex-shrink: 0; color: var(--wb-accent); }
  .p-lbl { font-weight: 500; font-size: 13px; }
  .result-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .result-secondary { min-height: 40px; background: var(--wb-surface); border: 1px solid var(--wb-sep); border-radius: 8px; color: var(--wb-text); cursor: pointer; font-size: 13px; }
  .result-apply { grid-column: 1 / -1; }
  .result-secondary:disabled { opacity: 0.45; cursor: not-allowed; }
  .cancel-generation { margin-left: auto; color: var(--wb-link); background: none; border: 0; padding: 4px; cursor: pointer; font-size: 13px; }
  @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }

  .prompt-input {
    flex: none;
    width: 100%;
    min-width: 0;
    border: 1px solid var(--wb-sep);
    border-radius: 10px;
    background: var(--wb-bg);
    padding: 12px;
    font-size: 14px;
    outline: none;
  }

  /* Keep a usable prompt even when WKWebView reports a double-shrunk frame.
     shortcut: minimum calibrated for tall portrait iPhones; shorter devices
     keep their real viewport and compact controls instead. */
  @media (pointer: coarse) and (min-device-height: 810px) and (max-device-width: 480px) {
    :global(html[data-studio-static-keyboard] .studio-shell:has(.bs-page .presets-grid + textarea.prompt-input)) {
      min-height: 320px;
    }
  }

  @media (pointer: coarse) {
    :global(html[data-studio-static-keyboard] .bs-page:has(.presets-grid + textarea.prompt-input) .bs-page-sub) {
      display: none;
    }

    :global(html[data-studio-static-keyboard] .bs-page:has(.presets-grid + textarea.prompt-input) .bs-page-head) {
      min-height: 40px;
      padding-block: 8px;
    }

    :global(html[data-studio-keyboard-open]) .tabs {
      padding: 2px;
    }

    :global(html[data-studio-keyboard-open]) .tabs button {
      min-height: 32px;
      padding: 6px 4px;
    }

    :global(html[data-studio-keyboard-open]) .presets-grid {
      gap: 6px;
    }

    :global(html[data-studio-keyboard-open]) .preset-btn {
      min-height: 38px;
      padding: 6px 8px;
    }

    :global(html[data-studio-static-keyboard]) .tabs:has(+ .presets-grid + textarea) button {
      min-height: 30px;
      padding: 4px;
    }

    :global(html[data-studio-static-keyboard]) .presets-grid:has(+ textarea) {
      gap: 4px;
    }

    :global(html[data-studio-static-keyboard]) .presets-grid:has(+ textarea) .preset-btn {
      min-height: 32px;
      padding: 4px 8px;
    }

    /* A static form, not a scroll container for WebKit to move on focus.
       Use the actual sheet height, with scrolling only on unusually short screens. */
    :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions:has(textarea.prompt-input)) {
      container: assistant-page / size;
      overflow: clip;
      animation: none;
    }

    :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions .bs-body:has(> textarea.prompt-input)) {
      padding: 8px 16px;
      gap: 8px;
      overflow-anchor: none;
    }

    :global(html[data-studio-keyboard-open] .bs-page.lower-actions .bs-body) textarea.prompt-input {
      flex: 1 1 0px;
      height: auto;
      min-height: 72px;
      resize: none;
      overflow-y: auto;
    }

    @container assistant-page (min-height: 290px) {
      :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions .bs-body:has(> textarea.prompt-input)) {
        overflow: clip;
      }

      :global(html[data-studio-keyboard-open] .bs-page.lower-actions .bs-body) textarea.prompt-input {
        min-height: 0;
      }
    }

    @container assistant-page (min-height: 190px) {
      :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions .bs-body:not(:has(> .presets-grid)):has(> textarea.prompt-input)) {
        overflow: clip;
      }

      :global(html[data-studio-keyboard-open] .bs-page.lower-actions .bs-body:not(:has(> .presets-grid))) textarea.prompt-input {
        min-height: 0;
      }
    }
  }

  /* If the host has not restored its height yet, the blurred prompt field
     must make room for its action instead of growing over it. */
  :global(html[data-studio-keyboard-open] .bs-page.lower-actions .bs-body:has(> [data-studio-static-input]:not(:focus))) {
    overflow-y: auto;
  }

  :global(html[data-studio-keyboard-open] .bs-page.lower-actions .bs-body) textarea[data-studio-static-input]:not(:focus) {
    flex: none;
    height: auto;
    min-height: 0;
  }

  .prompt-input:focus {
    border-color: var(--wb-accent);
  }

  .prompt-send {
    border: 0;
    border-radius: 10px;
    background: var(--wb-accent);
    color: var(--wb-polish-accent-text, var(--wb-accent-text));
    padding: 0 14px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .prompt-send:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .thinking-box {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--wb-text) 5%, transparent);
    font-size: 13px;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  .spinner {
    width: 15px;
    height: 15px;
    border: 2px solid color-mix(in srgb, var(--wb-polish-muted, var(--wb-muted)) 30%, transparent);
    border-top-color: var(--wb-text);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
