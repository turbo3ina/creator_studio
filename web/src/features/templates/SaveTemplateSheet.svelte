<script lang="ts">
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";

  let {
    open = $bindable(false),
    onCreate,
    onClose,
  }: {
    open: boolean;
    onCreate: (input: {
      name: string;
      category: string;
      description: string;
    }) => Promise<boolean>;
    onClose?: () => void;
  } = $props();

  let name = $state("");
  let category = $state("Мой шаблон");
  let description = $state("");

  let saving = $state(false);

  async function handleSubmit(ev: SubmitEvent) {
    ev.preventDefault();
    if (!name.trim() || saving) return;
    saving = true;
    try {
      const saved = await onCreate({
      name: name.trim(),
      category: category.trim() || "Мой шаблон",
      description: description.trim(),
      });
      if (!saved) return;
      name = "";
      description = "";
      open = false;
      onClose?.();
    } finally { saving = false; }
  }
</script>

<BottomSheet polished bind:open title="Сохранить как шаблон" {onClose}>
  <form class="tpl-form" onsubmit={handleSubmit}>
    <label class="field-group">
      <span>Название</span>
      <input
        type="text"
        class="field"
        bind:value={name}
        required
        maxlength="60"
        placeholder="Например: Еженедельная подборка"
      />
    </label>

    <label class="field-group">
      <span>Категория</span>
      <input
        type="text"
        class="field"
        bind:value={category}
        maxlength="30"
        placeholder="Промо / Дайджест / Обзор"
      />
    </label>

    <label class="field-group">
      <span>Описание (необязательно)</span>
      <input
        type="text"
        class="field"
        bind:value={description}
        maxlength="120"
        placeholder="Короткая заметка, для чего этот шаблон"
      />
    </label>

    <div class="actions">
      <button type="button" class="btn-sec" disabled={saving} onclick={() => { open = false; onClose?.(); }}
        >Отмена</button
      >
      <button type="submit" class="btn-pri" disabled={!name.trim() || saving}
        >{saving ? "Сохраняем…" : "Сохранить шаблон"}</button
      >
    </div>
  </form>
</BottomSheet>

<style>
  .tpl-form {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--wb-muted);
  }

  .field {
    width: 100%;
    border: 1px solid var(--wb-sep);
    border-radius: 10px;
    background: var(--wb-bg);
    color: var(--wb-text);
    padding: 9px 11px;
    font-size: 13.5px;
    font-weight: 400;
    outline: none;
  }

  .field:focus {
    border-color: var(--wb-accent);
  }

  .actions {
    display: flex;
    gap: 8px;
    margin-top: 4px;
  }

  .btn-sec,
  .btn-pri {
    flex: 1;
    border-radius: 10px;
    padding: 10px 12px;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-sec {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-text);
  }

  .btn-pri {
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .btn-pri:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .tpl-form { gap: 12px; }
  .field-group { gap: 4px; color: var(--wb-polish-muted); }
  .field { min-height: 44px; padding: 12px; border-radius: 8px; font-size: 14px; }
  .btn-pri, .btn-sec { min-height: 44px; border-radius: 8px; font-size: 14px; }
  .btn-pri { color: var(--wb-polish-accent-text); }

</style>
