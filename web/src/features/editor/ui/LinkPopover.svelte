<script lang="ts">
  import { normalizeUrlField } from "../../../shared/wb-chat/urlInput";

  let {
    url = $bindable(""),
    hasActiveLink = false,
    onApply,
    onRemove,
    onCancel,
  }: {
    url: string;
    hasActiveLink: boolean;
    onApply: () => void;
    onRemove: () => void;
    onCancel: () => void;
  } = $props();
</script>

<form
  class="link-popover"
  onsubmit={(e) => {
    e.preventDefault();
    onApply();
  }}
>
  <input
    type="text"
    inputmode="url"
    autocapitalize="off"
    spellcheck={false}
    class="link-input"
    aria-label="Ссылка (URL)"
    value={url}
    oninput={(event) => (url = normalizeUrlField(event))}
    placeholder="https://..."
  />
  <button type="submit" class="link-apply">ОК</button>
  {#if hasActiveLink}
    <button type="button" class="link-remove" onclick={onRemove}>Убрать</button>
  {/if}
  <button
    type="button"
    class="link-cancel"
    onclick={onCancel}
    aria-label="Закрыть">✕</button
  >
</form>

<style>
  .link-popover {
    display: flex;
    gap: 6px;
    align-items: center;
    padding: 7px 10px;
    border-bottom: 1px solid var(--wb-sep);
    background: color-mix(in srgb, var(--wb-text) 3%, transparent);
  }

  .link-input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--wb-sep);
    border-radius: 8px;
    background: var(--wb-surface);
    padding: 6px 9px;
    font-size: 13px;
    outline: none;
  }

  .link-input:focus {
    border-color: var(--wb-accent);
  }

  .link-apply,
  .link-remove,
  .link-cancel {
    border: 0;
    border-radius: 7px;
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .link-apply {
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .link-remove {
    background: color-mix(in srgb, var(--wb-danger) 14%, transparent);
    color: var(--wb-danger);
  }

  .link-cancel {
    background: transparent;
    color: var(--wb-muted);
    padding: 6px;
  }
</style>
