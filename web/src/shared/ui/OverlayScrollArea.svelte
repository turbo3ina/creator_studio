<script lang="ts">
  import type { Snippet } from "svelte";
  import ScrollThumb from "./ScrollThumb.svelte";

  let { id, label, children }: { id: string; label: string; children: Snippet } = $props();
  let viewport = $state<HTMLDivElement | null>(null);
  let content = $state<HTMLDivElement | null>(null);
</script>

<div class="overlay-scroll-area">
  <div {id} class="overlay-scroll-viewport" bind:this={viewport}>
    <div class="overlay-scroll-content" bind:this={content}>
      {@render children()}
    </div>
  </div>
  <ScrollThumb target={viewport} {content} {label} controls={id} outside />
</div>

<style>
  .overlay-scroll-area {
    position: relative;
    flex: 1;
    min-height: 0;
    min-width: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
  }
  .overlay-scroll-viewport {
    flex: 1;
    min-height: 0;
    min-width: 0;
    width: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior-y: contain;
    scrollbar-width: none;
    scrollbar-gutter: auto;
  }
  .overlay-scroll-viewport::-webkit-scrollbar {
    display: none;
  }
  .overlay-scroll-content {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    min-width: 0;
  }
</style>
