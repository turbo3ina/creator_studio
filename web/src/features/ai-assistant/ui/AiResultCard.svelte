<script lang="ts">
  import type { AiAssistResult } from "../assistant";
  import type { DiffSegment } from "../../diff/textDiff";
  import InlineDiffView from "../../diff/ui/InlineDiffView.svelte";

  let {
    result,
    segments,
    onOpenFullDiff,
    onRetry,
    onApply,
  }: {
    result: AiAssistResult;
    segments: DiffSegment[];
    onOpenFullDiff: () => void;
    onRetry: () => void;
    onApply: () => void;
  } = $props();
</script>

<div class="result-box">
  <div class="result-top">
    <strong>{result.actionLabel}</strong>
    <span class="len-delta">
      {result.originalText.length} → {result.adaptedText.length} UTF-16
    </span>
  </div>
  <div class="result-summary">{result.summary}</div>

  <InlineDiffView {segments} compact />

  <div class="result-actions">
    <button type="button" class="btn-sec" onclick={onOpenFullDiff}
      >Сравнить</button
    >
    <button type="button" class="btn-sec" onclick={onRetry}>Ещё вариант</button>
    <button type="button" class="btn-pri" onclick={onApply}
      >Применить в редактор</button
    >
  </div>
</div>

<style>
  .result-box {
    border: 1px solid color-mix(in srgb, var(--wb-accent) 32%, var(--wb-sep));
    border-radius: 14px;
    padding: 12px;
    background: color-mix(in srgb, var(--wb-bg-sec) 45%, var(--wb-surface));
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .result-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13px;
  }

  .len-delta {
    font-size: 11.5px;
    color: var(--wb-muted);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .result-summary {
    font-size: 12px;
    color: var(--wb-muted);
  }

  .result-actions {
    display: flex;
    gap: 7px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .btn-pri,
  .btn-sec {
    border-radius: 10px;
    padding: 8px 12px;
    font-size: 12.5px;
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
    background: var(--wb-surface);
    color: var(--wb-text);
  }
</style>
