<script lang="ts">
  import type { PostTemplate } from "./templatesStore";
  import CreateTemplateForm from "./ui/CreateTemplateForm.svelte";

  let {
    templates = [],
    canSaveCurrent = false,
    onUseTemplate,
    onDeleteTemplate,
    onCreateTemplate,
  }: {
    templates: PostTemplate[];
    canSaveCurrent: boolean;
    onUseTemplate: (tpl: PostTemplate) => void;
    onDeleteTemplate: (id: string) => void;
    onCreateTemplate: (input: {
      name: string;
      category: string;
      description: string;
    }) => void;
  } = $props();

  let selectedCat = $state("Все");
  let showCreateForm = $state(false);

  const categories = $derived.by(() => {
    const set = new Set<string>(["Все"]);
    for (const t of templates) set.add(t.category);
    return [...set];
  });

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
          class={["cat-pill", selectedCat === cat && "active"]}
          onclick={() => (selectedCat = cat)}
        >
          {cat}
        </button>
      {/each}
    </div>

    <button
      type="button"
      class="create-tpl-btn"
      disabled={!canSaveCurrent}
      title={canSaveCurrent
        ? "Сохранить текст из редактора как шаблон"
        : "Сначала напишите текст в редакторе"}
      onclick={() => (showCreateForm = !showCreateForm)}
    >
      + Из текущего поста
    </button>
  </div>

  {#if showCreateForm}
    <CreateTemplateForm
      onCreate={(input) => {
        onCreateTemplate(input);
        showCreateForm = false;
      }}
      onCancel={() => (showCreateForm = false)}
    />
  {/if}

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
          {#if !tpl.builtin}
            <button
              type="button"
              class="btn-sec"
              onclick={() => onDeleteTemplate(tpl.id)}
            >
              Удалить
            </button>
          {/if}
        </div>
      </article>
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

  .create-tpl-btn {
    border: 1px solid var(--wb-sep);
    background: var(--wb-surface);
    color: var(--wb-text);
    border-radius: 9px;
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .create-tpl-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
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
</style>
