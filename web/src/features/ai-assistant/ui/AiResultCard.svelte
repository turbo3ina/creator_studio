<script lang="ts">
  import type { AiAssistResult } from "../assistant";
  import type { DiffSegment } from "../../diff/textDiff";
  import InlineDiffView from "../../diff/ui/InlineDiffView.svelte";

  let {
    result,
    segments,
  }: {
    result: AiAssistResult;
    segments: DiffSegment[];
  } = $props();
</script>

<div class="result-box">
  <div class="result-top">
    <strong>{result.actionLabel}</strong>
    <span class="len-delta">
      {result.originalText.length} → {result.adaptedText.length} симв.
    </span>
  </div>
  <div class="result-summary">{result.summary}</div>

  <InlineDiffView {segments} compact />


</div>

<style>
  .result-box {
    border: 1px solid var(--wb-sep);
    border-radius: 12px;
    padding: 12px;
    background: color-mix(in srgb, var(--wb-bg-sec) 45%, var(--wb-surface));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .result-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13px;
  }

  .len-delta {
    font-size: 12px;
    color: var(--wb-polish-muted, var(--wb-muted));
    font-variant-numeric: tabular-nums;
  }

  .result-summary {
    font-size: 12px;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

</style>
