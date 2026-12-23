<script lang="ts">
  import BottomSheet from "../../../shared/ui/BottomSheet.svelte";
  import { isSafeHttpUrl } from "../../../shared/wb-chat/serializer";
  import { normalizeUrlField, normalizeUrlInput } from "../../../shared/wb-chat/urlInput";
  import type { PostButton } from "../../../shared/types/studio";

  const CTA_STYLES: Array<{ id: PostButton["style"]; label: string }> = [
    { id: "primary", label: "Основная" },
    { id: "success", label: "Зелёная" },
    { id: "danger", label: "Красная" },
    { id: "", label: "Обычная" },
  ];

  let {
    open = $bindable(false),
    button = $bindable<PostButton | null>(null),
    onDirty,
  }: {
    open: boolean;
    button: PostButton | null;
    onDirty: () => void;
  } = $props();

  let ctaText = $state("");
  let ctaUrl = $state("");
  let ctaStyle = $state<PostButton["style"]>("primary");
  let errorMsg = $state("");

  // Sync draft form fields whenever the sheet opens
  $effect(() => {
    if (open) {
      ctaText = button?.text || "";
      ctaUrl = button?.url || "";
      ctaStyle = button?.style ?? "primary";
      errorMsg = "";
    }
  });

  function handleSave(ev: SubmitEvent) {
    ev.preventDefault();
    const t = ctaText.trim();
    const u = normalizeUrlInput(ctaUrl.trim());
    if (!t || !u) {
      errorMsg = "Заполните текст кнопки и ссылку";
      return;
    }
    if (!isSafeHttpUrl(u)) {
      errorMsg = "Ссылка должна начинаться с http:// или https://";
      return;
    }
    button = { text: t, url: u, style: ctaStyle };
    onDirty();
    open = false;
  }

  function handleRemove() {
    button = null;
    onDirty();
    open = false;
  }
</script>

<BottomSheet
  polished
  lowerActions
  bind:open
  title={button ? "Редактировать кнопку" : "Кнопка под постом"}
>
  <form class="cta-form" onsubmit={handleSave}>
    <label class="field-group">
      <span>Текст кнопки</span>
      <input
        type="text"
        class="field"
        maxlength="64"
        bind:value={ctaText}
        oninput={() => (errorMsg = "")}
        placeholder="Например: Открыть подборку"
      />
    </label>

    <label class="field-group">
      <span>Ссылка (URL)</span>
      <input
        type="text"
        inputmode="url"
        autocapitalize="off"
        spellcheck={false}
        class="field"
        value={ctaUrl}
        oninput={(event) => {
          ctaUrl = normalizeUrlField(event);
          errorMsg = "";
        }}
        placeholder="https://..."
      />
    </label>

    <div class="field-group">
      <span>Стиль</span>
      <div class="style-pills" role="group" aria-label="Стиль кнопки">
        {#each CTA_STYLES as st (st.id)}
          <button
            type="button"
            aria-pressed={(ctaStyle || "") === st.id}
            class={["sp-btn", (ctaStyle || "") === st.id && "active"]}
            onclick={() => (ctaStyle = st.id)}
          >
            {st.label}
          </button>
        {/each}
      </div>
    </div>

    {#if errorMsg}
      <div class="err-note" role="alert">{errorMsg}</div>
    {/if}

    <div class="actions">
      {#if button}
        <button type="button" class="btn-del" onclick={handleRemove}>
          Убрать
        </button>
      {:else}
        <button type="button" class="btn-sec" onclick={() => (open = false)}>
          Отмена
        </button>
      {/if}
      <button
        type="submit"
        class="btn-pri"
        disabled={!ctaText.trim() || !ctaUrl.trim()}
      >
        {button ? "Сохранить" : "Добавить кнопку"}
      </button>
    </div>
  </form>
</BottomSheet>

<style>
  .cta-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--wb-polish-muted);
  }

  .field {
    width: 100%;
    min-height: 44px;
    border: 1px solid var(--wb-sep);
    border-radius: 8px;
    background: var(--wb-bg);
    color: var(--wb-text);
    padding: 12px;
    font-size: 14px;
    font-weight: 400;
    outline: none;
  }

  .field:focus {
    border-color: var(--wb-accent);
  }

  .style-pills {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    width: 100%;
    gap: 4px;
  }

  .sp-btn {
    min-height: 40px;
    min-width: 0;
    border: 1px solid var(--wb-sep);
    background: var(--wb-surface);
    color: var(--wb-polish-muted);
    padding: 6px 2px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  @media (max-width: 319px) {
    .sp-btn { font-size: 12px; }
  }
  @media (max-width: 280px) {
    .style-pills { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }

  .sp-btn.active {
    border-color: var(--wb-accent);
    background: color-mix(in srgb, var(--wb-accent) 14%, var(--wb-surface));
    color: var(--wb-accent);
  }

  .err-note {
    font-size: 12px;
    color: var(--wb-danger);
  }

  .actions {
    display: flex;
    gap: 8px;
    margin-top: 2px;
  }

  .btn-sec,
  .btn-del,
  .btn-pri {
    flex: 1;
    min-height: 44px;
    border-radius: 8px;
    padding: 8px 8px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-sec, .btn-del {
    border: 1px solid var(--wb-sep);
    background: var(--wb-surface);
    color: var(--wb-text);
  }

  .btn-del {
    color: var(--wb-danger);
  }

  .btn-pri {
    flex: 1.25;
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-polish-accent-text);
  }

  .btn-pri:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
