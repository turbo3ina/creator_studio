<script lang="ts">
  import type { PostTemplate } from "./templatesStore";

  let {
    templates = [],
    onUseTemplate,
    onDeleteTemplate,
    onOpenDrafts,
  }: {
    templates: PostTemplate[];
    onUseTemplate: (tpl: PostTemplate) => void;
    onDeleteTemplate: (id: string) => void;
    onOpenDrafts: () => void;
  } = $props();

  let selectedCat = $state("Все");

  const categories = $derived.by(() => {
    const set = new Set<string>(["Все"]);
    for (const t of templates) set.add(t.category);
    return [...set];
  });

  $effect(() => { if (!categories.includes(selectedCat)) selectedCat = "Все"; });

  const filtered = $derived(
    selectedCat === "Все"
      ? templates
      : templates.filter((t) => t.category === selectedCat),
  );
</script>

<div class="tpl-wrap">
  <div class="tpl-head">
    <div class="cat-pills" role="group" aria-label="Категории шаблонов">
      {#each categories as cat (cat)}
        <button
          type="button"
          aria-pressed={selectedCat === cat}
          class={["cat-pill", selectedCat === cat && "active"]}
          onclick={() => (selectedCat = cat)}
        >
          {cat}
        </button>
      {/each}
    </div>
  </div>

  <div class="tpl-grid">
    {#each filtered as tpl (tpl.id)}
      <article class="tpl-card">
        <div class="tpl-card-top">
          <span class={["tpl-cat", !tpl.builtin && "custom"]}
            >{tpl.category}</span
          >
          {#if tpl.button}
            <span class="tpl-meta-chip">+ URL-кнопка</span>
          {/if}
        </div>
        <div class="tpl-name">{tpl.name}</div>
        {#if tpl.description}
          <div class="tpl-desc">{tpl.description}</div>
        {/if}
        <div class="tpl-preview">{tpl.previewText}</div>
        <div class="tpl-actions">
          <button
            type="button"
            class="btn-pri"
            onclick={() => onUseTemplate(tpl)}
          >
            Использовать
          </button>
          <button type="button" class="btn-sec btn-del" onclick={() => onDeleteTemplate(tpl.id)}>
            Удалить шаблон
          </button>
        </div>
      </article>
    {:else}
      <div class="tpl-empty">Шаблонов пока нет<br><button type="button" class="btn-sec" onclick={onOpenDrafts}>Перейти к черновикам</button></div>
    {/each}
  </div>
</div>

<style>
  .tpl-wrap {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .tpl-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cat-pills {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .cat-pill {
    border: 1px solid var(--wb-sep);
    background: var(--wb-surface);
    color: var(--wb-muted);
    padding: 5px 11px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .cat-pill.active {
    border-color: var(--wb-accent);
    background: color-mix(in srgb, var(--wb-accent) 14%, var(--wb-surface));
    color: var(--wb-accent);
  }

  .tpl-grid {
    display: grid;
    gap: 10px;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  }

  .tpl-card {
    background: var(--wb-surface);
    border: 1px solid var(--wb-sep);
    border-radius: var(--wb-radius-md);
    padding: 13px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    box-shadow: var(--wb-shadow-sm);
  }

  .tpl-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .tpl-cat {
    font-size: 11px;
    font-weight: 650;
    padding: 2px 8px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--wb-text) 7%, transparent);
    color: var(--wb-muted);
  }

  .tpl-cat.custom {
    background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
    color: var(--wb-accent);
  }

  .tpl-meta-chip {
    font-size: 11px;
    color: var(--wb-muted);
  }

  .tpl-name {
    font-weight: 700;
    font-size: 14.5px;
  }

  .tpl-desc {
    font-size: 12px;
    color: var(--wb-muted);
  }

  .tpl-preview {
    font-size: 12.5px;
    line-height: 1.4;
    padding: 8px 10px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--wb-bg-sec) 70%, var(--wb-surface));
    color: var(--wb-text);
    white-space: pre-line;
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    flex: 1;
  }

  .tpl-actions {
    display: flex;
    gap: 7px;
    margin-top: 3px;
  }

  .btn-pri,
  .btn-sec {
    border-radius: 10px;
    padding: 7.5px 12px;
    font-size: 12.5px;
    font-weight: 650;
    cursor: pointer;
  }

  .btn-pri {
    border: 0;
    background: color-mix(in srgb, var(--wb-accent) 15%, transparent);
    color: var(--wb-accent);
    flex: 1;
  }

  .btn-sec {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-muted);
  }

  .tpl-wrap { gap: 12px; }
  .tpl-grid { gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); }
  .cat-pills { gap: 4px; }
  .cat-pill { min-height: 36px; border-radius: 8px; padding: 8px 12px; color: var(--wb-polish-muted); }
  .tpl-card { gap: 8px; padding: 12px; border-radius: 12px; }
  .tpl-cat, .tpl-cat.custom { padding: 0; border-radius: 0; background: none; color: var(--wb-polish-muted); font-size: 12px; font-weight: 500; }
  .tpl-name { font-size: 16px; font-weight: 600; }
  .tpl-desc, .tpl-meta-chip { color: var(--wb-polish-muted); font-size: 12px; }
  .tpl-preview { font-size: 14px; padding: 8px; border-radius: 8px; }
  .tpl-actions { gap: 8px; }
  .btn-pri, .btn-sec { min-height: 40px; padding: 8px; border-radius: 8px; font-size: 13px; font-weight: 600; }
  .btn-sec { color: var(--wb-polish-muted); }
  .tpl-empty { grid-column: 1 / -1; border: 1px solid var(--wb-sep); border-radius: 12px; background: var(--wb-surface); text-align: center; padding: 24px 12px; color: var(--wb-polish-muted); }
  .tpl-empty button { margin-top: 12px; cursor: pointer; }

</style>
