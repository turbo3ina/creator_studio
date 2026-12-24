<script lang="ts">
  import { Tabs } from "bits-ui";
  import type { StudioTab } from "../model/studioStore.svelte";

  let {
    activeTab,
    onSelect,
  }: {
    activeTab: StudioTab;
    onSelect: (tab: "editor" | "preview") => void;
  } = $props();

  const tabValue = $derived(activeTab === "preview" ? "preview" : "editor");
</script>

<div class="seg-wrap">
  <Tabs.Root
    value={tabValue}
    onValueChange={(v) => {
      if (v === "editor" || v === "preview") onSelect(v);
    }}
  >
    <Tabs.List class="seg-nav" aria-label="Режим работы">
      <Tabs.Trigger value="editor" class="seg-btn">Редактор</Tabs.Trigger>
      <Tabs.Trigger value="preview" class="seg-btn" data-tour="preview-tab">Превью</Tabs.Trigger>
    </Tabs.List>
  </Tabs.Root>
</div>

<style>
  .seg-wrap {
    display: block;
  }

  :global(.seg-nav) {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 3px;
    padding: 3px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--wb-text) 6%, transparent);
  }

  :global(.seg-btn) {
    border: 0;
    background: transparent;
    color: var(--wb-muted);
    font-weight: 600;
    font-size: 13px;
    padding: 6.5px 8px;
    border-radius: 8px;
    cursor: pointer;
    transition:
      background 0.14s,
      color 0.14s;
  }

  :global(.seg-btn[data-state="active"]) {
    background: var(--wb-surface);
    color: var(--wb-text);
  }

  @media (min-width: 820px) {
    .seg-wrap {
      display: none;
    }
  }
</style>
