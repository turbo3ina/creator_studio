<script lang="ts">
  let {
    onCreate,
    onCancel,
  }: {
    onCreate: (input: {
      name: string;
      category: string;
      description: string;
    }) => void;
    onCancel: () => void;
  } = $props();

  let name = $state("");
  let category = $state("Мой шаблон");
  let description = $state("");

  function handleSubmit(ev: SubmitEvent) {
    ev.preventDefault();
    if (!name.trim()) return;
    onCreate({
      name: name.trim(),
      category: category.trim() || "Мой шаблон",
      description: description.trim(),
    });
    name = "";
    description = "";
  }
</script>

<form class="create-card" onsubmit={handleSubmit}>
  <div class="create-title">Новый шаблон из редактора</div>
  <div class="create-grid">
    <input
      type="text"
      class="c-input"
      bind:value={name}
      maxlength="64"
      placeholder="Название шаблона, напр. Пятничная подборка"
      required
    />
    <input
      type="text"
      class="c-input"
      bind:value={category}
      maxlength="28"
      placeholder="Категория (Подборка, Анонс...)"
    />
  </div>
  <input
    type="text"
    class="c-input"
    bind:value={description}
    maxlength="120"
    placeholder="Короткое описание (необязательно)"
  />
  <div class="create-actions">
    <button type="button" class="btn-sec" onclick={onCancel}>Отмена</button>
    <button type="submit" class="btn-pri">Сохранить шаблон</button>
  </div>
</form>

<style>
  .create-card {
    background: var(--wb-surface);
    border: 1px solid color-mix(in srgb, var(--wb-accent) 40%, var(--wb-sep));
    border-radius: var(--wb-radius-md);
    padding: 13px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-shadow: var(--wb-shadow-sm);
  }

  .create-title {
    font-weight: 700;
    font-size: 13.5px;
  }

  .create-grid {
    display: grid;
    gap: 8px;
    grid-template-columns: 1.5fr 1fr;
  }

  @media (max-width: 520px) {
    .create-grid {
      grid-template-columns: 1fr;
    }
  }

  .c-input {
    width: 100%;
    border: 1px solid var(--wb-sep);
    border-radius: 10px;
    background: var(--wb-bg);
    padding: 8px 10px;
    font-size: 13px;
    outline: none;
  }

  .c-input:focus {
    border-color: var(--wb-accent);
  }

  .create-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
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
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .btn-sec {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-muted);
  }
</style>
