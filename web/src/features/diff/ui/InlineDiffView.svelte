<script lang="ts">
  import type { DiffSegment } from "../textDiff";

  let {
    segments = [],
    compact = false,
  }: {
    segments: DiffSegment[];
    compact?: boolean;
  } = $props();
</script>

<div class={["inline-pane", compact && "compact"]}>
  {#each segments as seg, idx (idx)}
    {#if seg.type === "added"}
      <ins class="d-add">{seg.value}</ins>
    {:else if seg.type === "removed"}
      <del class="d-del">{seg.value}</del>
    {:else}
      <span>{seg.value}</span>
    {/if}
  {/each}
</div>

<style>
  .inline-pane {
    font-size: 14px;
    line-height: 1.65;
    white-space: pre-wrap;
    word-break: break-word;
    padding: 12px;
    border-radius: 12px;
    border: 1px solid var(--wb-sep);
    background: var(--wb-bg);
  }

  .inline-pane.compact {
    font-size: 13.5px;
    line-height: 1.55;
    padding: 10px 12px;
    border-radius: 10px;
    max-height: 200px;
    overflow-y: auto;
  }

  .d-add {
    text-decoration: none;
    background: color-mix(in srgb, var(--wb-success) 22%, transparent);
    color: color-mix(in srgb, var(--wb-success) 88%, var(--wb-text));
    border-radius: 4px;
    padding: 0 2px;
  }

  .d-del {
    background: color-mix(in srgb, var(--wb-danger) 18%, transparent);
    color: var(--wb-danger);
    border-radius: 4px;
    padding: 0 2px;
  }
</style>
