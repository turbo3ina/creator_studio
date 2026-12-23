<script lang="ts">
  let {
    originalText = "",
    adaptedText = "",
  }: {
    originalText: string;
    adaptedText: string;
  } = $props();
</script>

<div class="split-grid">
  <div class="split-col">
    <div class="col-label col-orig">Оригинал</div>
    <div class="col-text">{originalText || "(пусто)"}</div>
  </div>
  <div class="split-col">
    <div class="col-label col-adapt">Адаптированный</div>
    <div class="col-text">{adaptedText || "(пусто)"}</div>
  </div>
</div>

<style>
  .split-grid {
    display: grid;
    gap: 10px;
    grid-template-columns: 1fr 1fr;
  }

  @media (max-width: 580px) {
    .split-grid {
      grid-template-columns: 1fr;
    }
  }

  .split-col {
    border: 1px solid var(--wb-sep);
    border-radius: 12px;
    overflow: hidden;
    background: var(--wb-bg);
  }

  .col-label {
    padding: 7px 11px;
    font-size: 11.5px;
    font-weight: 700;
    border-bottom: 1px solid var(--wb-sep);
  }

  .col-orig {
    background: color-mix(in srgb, var(--wb-danger) 8%, var(--wb-surface));
    color: var(--wb-danger);
  }

  .col-adapt {
    background: color-mix(in srgb, var(--wb-success) 10%, var(--wb-surface));
    color: var(--wb-success);
  }

  .col-text {
    padding: 10px 11px;
    font-size: 13.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
  }
</style>
