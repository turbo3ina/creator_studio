<script lang="ts">
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import type { AiAssistResult } from "./assistant";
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
    ["corrector", "Исправить ошибки"],
    ["shortener", "Сократить"],
    ["style", "Изменить стиль"],
    ["structure", "Структурировать"],
    ["hook", "Хук + призыв"],
    ["format", "Оформить под WB Chat"],
    ["custom", "Своя задача"],
  ];
  let selected = $state(0);
  let group = $state(0);
  let brief = $state(["", ""]);
  let customPrompt = $state("");
  let tone = $state("Дружелюбный");
  let busy = $state(false);
  let error = $state("");
  let result = $state<AiAssistResult | null>(null);
  const inlineDiff = $derived(
    result ? computeTextDiff(result.originalText, result.adaptedText) : null,
  );
  const key = $derived(presets[selected][0]);
  const source = $derived(
    (selected < 2 && brief[selected].trim()) || currentText,
  );
  let revision = 0;
  function clear() {
    revision++;
    busy = false;
    error = "";
    result = null;
  }
  $effect(() => {
    if (!open) clear();
  });
  async function trigger() {
    clear();
    const id = revision;
    busy = true;
    const instruction =
      key === "hook"
        ? "Начни с яркого вопроса и закончи призывом к действию."
        : key === "format"
          ? "Оформи пост для WB Chat. Выдели главное жирным и цитатой в Markdown."
          : customPrompt.trim();
    const agent = ["format", "hook"].includes(key) ? "custom" : key;
    try {
      const data = await postGoJson<{ text: string }>("/api/ai/correct", {
        text: source,
        agent,
        style: key === "style" ? tone : undefined,
        instruction: agent === "custom" ? instruction : undefined,
      });
      if (id !== revision) return;
      if (data.text === currentText) {
        error = "Помощник не предложил изменений.";
        return;
      }
      const adapted = analyzeAndAdaptPaste(data.text);
      result = {
        actionLabel: presets[selected][1],
        summary: "Проверьте текст перед заменой",
        originalText: currentText,
        adaptedText: adapted.adaptedText,
        adaptedHtml: adapted.adaptedHtml,
      };
    } catch (e) {
      if (id === revision)
        error = e instanceof Error ? e.message : "Ошибка сети";
    } finally {
      if (id === revision) busy = false;
    }
  }
</script>

<BottomSheet
  {open}
  title="ИИ-помощник"
  subtitle={currentText.trim()
    ? "Улучшение, сокращение и адаптация текста"
    : "Сгенерировать черновик по теме или тезисам"}
  {onClose}
>
  <div class="tabs">
    {#each ["Создать", "Редактировать", "Своя задача"] as title, i}
      <button
        class={{ chosen: group === i }}
        onclick={() => {
          clear();
          group = i;
          selected = [0, 4, 11][i];
        }}>{title}</button
      >
    {/each}
  </div>
  {#if group !== 2}
    <div class="presets-grid">
      {#each presets as p, i}
        {#if group === 0 ? i < 4 : i >= 4 && i < 11}
          <button
            class={["preset-btn", selected === i && "active"]}
            onclick={() => {
              clear();
              selected = i;
            }}><span class="p-lbl">{p[1]}</span></button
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
      oninput={clear}
      placeholder={selected === 0
        ? "Тема, аудитория и пожелания. По умолчанию текст редактора"
        : "Тематика канала и интересы читателей"}
    ></textarea>
  {:else if key === "style"}
    <select
      aria-label="Стиль текста"
      class="prompt-input"
      bind:value={tone}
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
      oninput={clear}
      placeholder="Что сделать с текстом?"
    ></textarea>
  {/if}
  {#if !source.trim() && selected >= 2}<small
      >Сначала добавьте текст в редактор.</small
    >{/if}
  <small>Текст и настройки передаются в ИИ-сервис.</small>
  <button
    class="prompt-send"
    disabled={busy ||
      !source.trim() ||
      (key === "custom" && !customPrompt.trim())}
    onclick={trigger}
    >{key === "custom" ? "Выполнить задачу" : presets[selected][1]}</button
  >
  {#if error}<span role="alert">{error}</span>{/if}
  {#if busy}
    <div class="thinking-box">
      <span class="spinner"></span>
      <span>Готовлю вариант текста…</span>
    </div>
  {:else if result && inlineDiff}
    <AiResultCard
      {result}
      segments={inlineDiff.segments}
      onOpenFullDiff={() => result && onOpenFullDiff(result)}
      onRetry={trigger}
      onApply={() => {
        if (result) {
          onApplyResult(result);
          onClose();
        }
      }}
    />
  {/if}
</BottomSheet>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    padding: 3px;
    background: var(--wb-bg-sec);
    border-radius: 11px;
  }
  .tabs button {
    flex: 1;
    background: none;
    color: inherit;
    border: none;
    border-radius: 8px;
    font-size: 12px;
    padding: 9px 2px;
  }
  .tabs .chosen {
    background: var(--wb-surface);
    color: var(--wb-link);
  }
  small {
    color: var(--wb-muted);
  }
  .prompt-send {
    min-height: 42px;
  }

  .presets-grid {
    display: grid;
    gap: 7px;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }

  .preset-btn {
    border: 1px solid var(--wb-sep);
    background: var(--wb-bg);
    border-radius: 10px;
    padding: 9px 10px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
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

  .p-lbl {
    font-weight: 600;
    font-size: 12.5px;
  }

  .prompt-input {
    flex: none;
    width: 100%;
    min-width: 0;
    border: 1px solid var(--wb-sep);
    border-radius: 10px;
    background: var(--wb-bg);
    padding: 9px 11px;
    font-size: 13px;
    outline: none;
  }

  .prompt-input:focus {
    border-color: var(--wb-accent);
  }

  .prompt-send {
    border: 0;
    border-radius: 10px;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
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
    color: var(--wb-muted);
  }

  .spinner {
    width: 15px;
    height: 15px;
    border: 2px solid color-mix(in srgb, var(--wb-muted) 30%, transparent);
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
