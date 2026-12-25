<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Copy from "@lucide/svelte/icons/copy";
  import BottomSheet from "../../../shared/ui/BottomSheet.svelte";
  import { keyboardVisible } from "../../../shared/wb-chat/viewport";
  import { createButtonId } from "../../../shared/lib/postButtons";
  import { isSafeHttpUrl } from "../../../shared/wb-chat/serializer";
  import { normalizeUrlField, normalizeUrlInput } from "../../../shared/wb-chat/urlInput";
  import type {
    PostButton,
    PostButtonMode,
    PostButtonStyle,
  } from "../../../shared/types/studio";

  const CTA_MODES: Array<{ id: PostButtonMode; label: string; hint: string }> = [
    { id: "url", label: "Ссылка", hint: "Откроет веб-страницу по нажатию" },
    { id: "copy_text", label: "Копировать", hint: "Скопирует промокод или текст в буфер" },
  ];

  const CTA_STYLES: Array<{ id: PostButtonStyle; label: string }> = [
    { id: "primary", label: "Основная" },
    { id: "success", label: "Зелёная" },
    { id: "danger", label: "Красная" },
    { id: "", label: "Обычная" },
  ];

  const MAX_COPY_TEXT = 256;

  let {
    open = $bindable(false),
    editingButton = null,
    onSave,
    onRemove,
  }: {
    open: boolean;
    editingButton: PostButton | null;
    onSave: (button: PostButton) => void;
    onRemove?: (id: string) => void;
  } = $props();

  let ctaMode = $state<PostButtonMode>("url");
  let ctaText = $state("");
  let ctaUrl = $state("");
  let ctaCopyText = $state("");
  let ctaStyle = $state<PostButtonStyle>("primary");
  let errorMsg = $state("");

  // Sync draft form fields whenever the sheet opens
  $effect(() => {
    if (open) {
      ctaMode = editingButton?.mode ?? "url";
      ctaText = editingButton?.text || "";
      ctaUrl = editingButton?.url || "";
      ctaCopyText = editingButton?.copyText || "";
      ctaStyle = editingButton?.style ?? "primary";
      errorMsg = "";
    }
  });

  const canSubmit = $derived.by(() => {
    if (!ctaText.trim()) return false;
    if (ctaMode === "copy_text") {
      const c = ctaCopyText.trim();
      return c.length > 0 && c.length <= MAX_COPY_TEXT;
    }
    return Boolean(ctaUrl.trim());
  });

  const activeModeHint = $derived(
    CTA_MODES.find((m) => m.id === ctaMode)?.hint || "",
  );

  const activeStyleLabel = $derived(
    CTA_STYLES.find((st) => st.id === (ctaStyle || ""))?.label || "Обычная",
  );

  function handleSave(ev: SubmitEvent) {
    ev.preventDefault();
    if ($keyboardVisible) return;
    const t = ctaText.trim();
    if (!t) {
      errorMsg = "Введите текст кнопки";
      return;
    }
    if (ctaMode === "copy_text") {
      const c = ctaCopyText.trim();
      if (!c) {
        errorMsg = "Введите текст, который скопируется по нажатию";
        return;
      }
      if (c.length > MAX_COPY_TEXT) {
        errorMsg = `Текст для копирования не должен превышать ${MAX_COPY_TEXT} символов`;
        return;
      }
      onSave({
        id: editingButton?.id || createButtonId(),
        text: t,
        mode: "copy_text",
        url: "",
        copyText: c,
        style: ctaStyle,
      });
      open = false;
      return;
    }

    const u = normalizeUrlInput(ctaUrl.trim());
    if (!u) {
      errorMsg = "Введите ссылку для кнопки";
      return;
    }
    if (!isSafeHttpUrl(u)) {
      errorMsg = "Ссылка должна начинаться с http:// или https://";
      return;
    }
    onSave({
      id: editingButton?.id || createButtonId(),
      text: t,
      mode: "url",
      url: u,
      copyText: "",
      style: ctaStyle,
    });
    open = false;
  }

  function handleRemove() {
    if (editingButton && onRemove) {
      onRemove(editingButton.id);
    }
    open = false;
  }
</script>

<BottomSheet
  polished
  lowerActions
  bind:open
  title={editingButton ? "Редактировать кнопку" : "Новая кнопка под постом"}
>
  <form class="cta-form" onsubmit={handleSave}>
    <div class="field-group">
      <span>Режим кнопки</span>
      <div class="mode-pills" role="group" aria-label="Режим кнопки">
        {#each CTA_MODES as m (m.id)}
          <button
            type="button"
            aria-pressed={ctaMode === m.id}
            class={["mode-btn", ctaMode === m.id && "active"]}
            onclick={() => {
              ctaMode = m.id;
              errorMsg = "";
            }}
          >
            {#if m.id === "copy_text"}
              <Copy size={14} strokeWidth={2} />
            {:else}
              <ExternalLink size={14} strokeWidth={2} />
            {/if}
            <span>{m.label}</span>
          </button>
        {/each}
      </div>
      <span class="field-hint">{activeModeHint}</span>
    </div>

    <label class="field-group">
      <span>Текст кнопки</span>
      <input
        type="text"
        data-studio-static-input
        class="field"
        maxlength="64"
        bind:value={ctaText}
        oninput={() => (errorMsg = "")}
        placeholder={ctaMode === "copy_text"
          ? "Например: Скопировать промокод"
          : "Например: Открыть подборку"}
      />
    </label>

    {#if ctaMode === "url"}
      <label class="field-group">
        <span>Ссылка (URL)</span>
        <input
          type="text"
          data-studio-static-input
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
    {:else}
      <label class="field-group">
        <span class="field-label-row">
          <span>Текст для копирования</span>
          <span class="field-counter">{ctaCopyText.length} / {MAX_COPY_TEXT}</span>
        </span>
        <input
          type="text"
          data-studio-static-input
          class="field"
          maxlength={MAX_COPY_TEXT}
          bind:value={ctaCopyText}
          oninput={() => (errorMsg = "")}
          placeholder="Например: PROMO2026"
        />
      </label>
    {/if}

    <div class="field-group style-group">
      <span class="field-label-row">
        <span>Стиль</span>
        <span class="field-counter">{activeStyleLabel}</span>
      </span>
      <div class="style-pills" role="group" aria-label="Стиль кнопки">
        {#each CTA_STYLES as st (st.id)}
          <button
            type="button"
            aria-pressed={(ctaStyle || "") === st.id}
            aria-label={st.label}
            title={st.label}
            class={[
              "sp-btn",
              st.id ? `st-${st.id}` : "st-default",
              (ctaStyle || "") === st.id && "active",
            ]}
            onpointerdown={(event) => {
            if ($keyboardVisible) event.preventDefault();
          }}
          onclick={() => (ctaStyle = st.id)}
          >
            {#if (ctaStyle || "") === st.id}
              <Check size={16} strokeWidth={2.5} />
            {:else}
              <span class="sp-mini-bar" aria-hidden="true"></span>
              {#if ctaMode === "copy_text"}
                <Copy size={12} strokeWidth={2.2} />
              {:else}
                <ExternalLink size={12} strokeWidth={2.2} />
              {/if}
            {/if}
          </button>
        {/each}
      </div>
    </div>

    {#if !$keyboardVisible}
      {@render preview()}

      {#if errorMsg}
        <div class="err-note" role="alert">{errorMsg}</div>
      {/if}

      <div class="actions">
        {#if editingButton}
          <button type="button" class="btn-del" onclick={handleRemove}>
            Удалить
          </button>
        {:else}
          <button type="button" class="btn-sec" onclick={() => (open = false)}>
            Отмена
          </button>
        {/if}
        <button type="submit" class="btn-pri" disabled={!canSubmit}>
          {editingButton ? "Сохранить" : "Добавить кнопку"}
        </button>
      </div>
    {/if}
  </form>
  {#snippet footer()}
    {#if $keyboardVisible}
      {@render preview()}
    {/if}
  {/snippet}
</BottomSheet>

{#snippet preview()}
  <div class="live-preview-wrap" aria-hidden="true">
    <div class={["live-preview-btn", ctaStyle ? `st-${ctaStyle}` : ""]}>
      <span class="live-preview-text">
        {ctaText.trim() || (ctaMode === "copy_text" ? "Скопировать промокод" : "Текст кнопки")}
      </span>
      {#if ctaMode === "copy_text"}
        <Copy size={13} strokeWidth={2} />
      {:else}
        <ExternalLink size={13} strokeWidth={2} />
      {/if}
    </div>
  </div>
{/snippet}

<style>
  .cta-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  /* shortcut: reserve enough space for both inputs and preview on tall
     portrait iPhones even when the host reports a double-shrunk viewport. */
  @media (pointer: coarse) and (min-device-height: 810px) and (max-device-width: 480px) {
    :global(html[data-studio-static-keyboard] .studio-shell:has(.bs-page .cta-form)) {
      min-height: 320px;
    }
  }

  @media (pointer: coarse) and (min-device-height: 840px) and (max-device-width: 480px) {
    :global(html[data-studio-static-keyboard] .studio-shell:has(.bs-page .cta-form)) {
      min-height: 336px;
    }
  }

  @media (pointer: coarse) {
    :global(html[data-studio-static-keyboard] .bs-page:has(.cta-form) .bs-page-head) {
      min-height: 40px;
      padding-block: 8px;
    }

    :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions:has(.cta-form)) {
      container: cta-page / size;
      overflow: clip;
      animation: none;
    }

    :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions .bs-body:has(.cta-form)) {
      padding: 8px 16px;
      container: cta-body / size;
      overflow-anchor: none;
    }

    :global(html[data-studio-keyboard-open]) .cta-form {
      gap: 4px;
    }

    :global(html[data-studio-keyboard-open]) .field-group {
      line-height: 16px;
    }

    @container cta-page (min-width: 280px) and (min-height: 320px) {
      :global(html[data-studio-keyboard-open] .bs-page.polished-ui.lower-actions .bs-body:has(.cta-form)) {
        overflow: clip;
      }
    }

    :global(html[data-studio-keyboard-open]) .mode-btn {
      min-height: 36px;
    }

    :global(html[data-studio-keyboard-open]) .field {
      padding: 8px 12px;
    }
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--wb-polish-muted);
  }

  .field-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .field-counter {
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    opacity: 0.78;
  }

  .field-hint {
    font-size: 11.5px;
    font-weight: 400;
    opacity: 0.8;
  }

  :global(html[data-studio-keyboard-open]) :is(.field-hint, .style-group) {
    display: none;
  }

  /* The container measures space above the keyboard and preview, not screen height. */
  @container cta-body (min-width: 280px) and (min-height: 210px) {
    :global(html[data-studio-keyboard-open]) .field-hint {
      display: block;
      line-height: 14px;
    }

    /* Use spare space to restore the normal 12px group gap. */
    :global(html[data-studio-keyboard-open]) .cta-form {
      gap: clamp(4px, calc((100cqh - 202px) / 2), 12px);
    }
  }

  @container cta-body (min-width: 280px) and (min-height: 304px) {
    :global(html[data-studio-keyboard-open]) .style-group {
      display: flex;
    }
  }

  .mode-pills {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  .mode-btn {
    min-height: 40px;
    border: 1px solid var(--wb-sep);
    border-radius: 8px;
    background: var(--wb-surface);
    color: var(--wb-polish-muted);
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
  }

  .mode-btn.active {
    border-color: var(--wb-accent);
    background: color-mix(in srgb, var(--wb-accent) 14%, var(--wb-surface));
    color: var(--wb-accent);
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
    gap: 8px;
    padding: 2px;
  }

  .sp-btn {
    --sp-ring: var(--wb-accent);
    min-height: 40px;
    min-width: 0;
    border: 1px solid transparent;
    border-radius: 10px;
    padding: 6px 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    cursor: pointer;
    transition:
      transform 120ms ease,
      box-shadow 140ms ease,
      filter 140ms ease;
  }

  .sp-btn.st-primary {
    --sp-ring: var(--wb-accent);
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .sp-btn.st-success {
    --sp-ring: var(--wb-success);
    background: var(--wb-success);
    color: #fff;
  }

  .sp-btn.st-danger {
    --sp-ring: var(--wb-danger);
    background: var(--wb-danger);
    color: #fff;
  }

  .sp-btn.st-default {
    --sp-ring: var(--wb-accent);
    border-color: var(--wb-sep);
    background: var(--wb-bg);
    color: var(--wb-accent);
  }

  .sp-mini-bar {
    width: 24px;
    height: 4px;
    border-radius: 99px;
    background: currentColor;
    opacity: 0.72;
  }

  .sp-btn.active {
    box-shadow:
      0 0 0 2px var(--wb-surface),
      0 0 0 4px var(--sp-ring);
  }

  .sp-btn:active {
    transform: scale(0.97);
  }

  @media (any-hover: hover) {
    .sp-btn:hover {
      filter: brightness(1.07);
    }
  }

  @media (max-width: 280px) {
    .style-pills {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .live-preview-wrap {
    padding-top: 2px;
  }

  :global(html[data-studio-keyboard-open] :is(.bs-page, .bs-content).polished-ui.lower-actions .bs-footer:has(.live-preview-wrap)) {
    padding: 6px 16px 8px;
    border-top: 0;
    touch-action: none;
    overscroll-behavior: none;
  }

  .live-preview-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 38px;
    padding: 8px 12px;
    border-radius: 10px;
    border: 1px solid var(--wb-sep);
    background: var(--wb-bg);
    color: var(--wb-accent);
    font-size: 13.5px;
    font-weight: 600;
  }

  .live-preview-btn.st-primary {
    border-color: transparent;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .live-preview-btn.st-success {
    border-color: transparent;
    background: var(--wb-success);
    color: #fff;
  }

  .live-preview-btn.st-danger {
    border-color: transparent;
    background: var(--wb-danger);
    color: #fff;
  }

  .live-preview-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
