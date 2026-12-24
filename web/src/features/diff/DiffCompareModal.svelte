<script lang="ts">
  import { computeTextDiff } from "./textDiff";
  import type { PasteIssue } from "../editor/pasteAdapter";
  import { overlayStack } from "../../shared/ui/overlayStack.svelte";
  import InlineDiffView from "./ui/InlineDiffView.svelte";
  import SplitDiffView from "./ui/SplitDiffView.svelte";

  let {
    open = false,
    title = "Сравнение текста",
    subtitle = "",
    originalText = "",
    adaptedText = "",
    issues = [],
    primaryLabel = "Оставить адаптированный",
    secondaryLabel = "Вернуть оригинал",
    onApplyAdapted,
    onRevertOriginal,
    onClose,
  }: {
    open: boolean;
    title: string;
    subtitle: string;
    originalText: string;
    adaptedText: string;
    issues: PasteIssue[];
    primaryLabel?: string;
    secondaryLabel?: string;
    onApplyAdapted: () => void;
    onRevertOriginal: () => void;
    onClose: () => void;
  } = $props();

  let viewMode = $state<"inline" | "split">("inline");
  const diff = $derived(computeTextDiff(originalText, adaptedText));

  $effect(() => {
    if (!open) return;
    return overlayStack.push(onClose);
  });
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="diff-backdrop"
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-label={title}
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div class="diff-modal">
      <div class="diff-head">
        <div>
          <div class="diff-title">{title}</div>
          {#if subtitle}
            <div class="diff-sub">{subtitle}</div>
          {/if}
        </div>
        <button
          type="button"
          class="close-x"
          onclick={onClose}
          aria-label="Закрыть">✕</button
        >
      </div>

      <div class="diff-stats-bar">
        <div class="stat-chips">
          <span class="chip chip-add">+{diff.addedWords} слов</span>
          <span class="chip chip-del">−{diff.removedWords} слов</span>
          <span class="chip chip-len"
            >{diff.originalLength} → {diff.adaptedLength} UTF-16</span
          >
        </div>

        <div class="mode-seg" role="group" aria-label="Режим сравнения">
          <button
            type="button"
            class={viewMode === "inline" ? "active" : ""}
            onclick={() => (viewMode = "inline")}
          >
            Вместе
          </button>
          <button
            type="button"
            class={viewMode === "split" ? "active" : ""}
            onclick={() => (viewMode = "split")}
          >
            Рядом
          </button>
        </div>
      </div>

      {#if issues.length > 0}
        <div class="issues-box">
          {#each issues as iss (iss.code)}
            <div class={["issue-row", iss.severity === "warning" && "warn"]}>
              <span>{iss.severity === "warning" ? "⚠" : "✓"}</span>
              <span>{iss.label}</span>
            </div>
          {/each}
        </div>
      {/if}

      <div class="diff-body">
        {#if !diff.hasChanges}
          <div class="no-diff">
            Текст полностью совпадает с оригиналом (изменено только
            форматирование).
          </div>
        {:else if viewMode === "inline"}
          <InlineDiffView segments={diff.segments} />
        {:else}
          <SplitDiffView {originalText} {adaptedText} />
        {/if}
      </div>

      <div class="diff-foot">
        <button type="button" class="btn-sec" onclick={onRevertOriginal}
          >{secondaryLabel}</button
        >
        <button type="button" class="btn-pri" onclick={onApplyAdapted}
          >{primaryLabel}</button
        >
      </div>
    </div>
  </div>
{/if}

<style>
  .diff-backdrop {
    position: fixed;
    top: var(--studio-viewport-top, 0px);
    left: 0;
    right: 0;
    height: var(--studio-viewport-height, 100dvh);
    background: rgba(12, 10, 22, 0.58);
    backdrop-filter: blur(4px);
    display: grid;
    place-items: center;
    padding: 12px;
    z-index: 85;
  }

  .diff-modal {
    width: 100%;
    max-width: 720px;
    max-height: min(86dvh, calc(var(--studio-viewport-height, 100dvh) - 24px));
    background: var(--wb-surface);
    border: 1px solid var(--wb-sep);
    border-radius: 20px;
    box-shadow: var(--wb-shadow-md);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  @media (max-width: 819px) and (pointer: coarse) {
    .diff-backdrop {
      padding: 0;
      background: var(--wb-surface);
      backdrop-filter: none;
    }

    .diff-modal {
      max-width: none;
      height: 100%;
      max-height: 100%;
      border: 0;
      border-radius: 0;
      box-shadow: none;
      padding-top: var(--chat-safe-area-inset-top, 0px);
      padding-bottom: var(--studio-safe-bottom);
    }
  }

  .diff-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 10px;
    padding: 14px 16px 10px;
    border-bottom: 1px solid var(--wb-sep);
  }

  .diff-title {
    font-weight: 700;
    font-size: 15.5px;
  }

  .diff-sub {
    font-size: 12px;
    color: var(--wb-muted);
    margin-top: 2px;
  }

  .close-x {
    border: 0;
    background: color-mix(in srgb, var(--wb-text) 7%, transparent);
    color: var(--wb-muted);
    width: 28px;
    height: 28px;
    border-radius: 50%;
    cursor: pointer;
  }

  .diff-stats-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 9px 16px;
    border-bottom: 1px solid var(--wb-sep);
    background: color-mix(in srgb, var(--wb-bg-sec) 55%, var(--wb-surface));
  }

  .stat-chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .chip {
    font-size: 11.5px;
    font-weight: 650;
    padding: 2px 8px;
    border-radius: 99px;
  }

  .chip-add {
    background: color-mix(in srgb, var(--wb-success) 16%, transparent);
    color: var(--wb-success);
  }

  .chip-del {
    background: color-mix(in srgb, var(--wb-danger) 15%, transparent);
    color: var(--wb-danger);
  }

  .chip-len {
    background: color-mix(in srgb, var(--wb-text) 8%, transparent);
    color: var(--wb-muted);
  }

  .mode-seg {
    display: inline-flex;
    padding: 2px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--wb-text) 8%, transparent);
    gap: 2px;
  }

  .mode-seg button {
    border: 0;
    background: transparent;
    color: var(--wb-muted);
    padding: 4px 10px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 650;
    cursor: pointer;
  }

  .mode-seg button.active {
    background: var(--wb-surface);
    color: var(--wb-text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
  }

  .issues-box {
    padding: 9px 16px;
    border-bottom: 1px solid var(--wb-sep);
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: color-mix(in srgb, var(--wb-accent) 4%, var(--wb-surface));
  }

  .issue-row {
    display: flex;
    gap: 7px;
    font-size: 12px;
    color: var(--wb-text);
  }

  .issue-row.warn {
    color: var(--wb-warn);
    font-weight: 550;
  }

  .diff-body {
    padding: 14px 16px;
    overflow-y: auto;
    flex: 1;
  }

  .no-diff {
    text-align: center;
    color: var(--wb-muted);
    padding: 16px;
    font-size: 13px;
  }

  .diff-foot {
    padding: 12px 16px;
    border-top: 1px solid var(--wb-sep);
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }

  .btn-pri,
  .btn-sec {
    border-radius: 11px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 650;
    cursor: pointer;
  }

  .btn-pri {
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .btn-sec {
    border: 1px solid var(--wb-sep);
    background: var(--wb-bg-sec);
    color: var(--wb-text);
  }
</style>
