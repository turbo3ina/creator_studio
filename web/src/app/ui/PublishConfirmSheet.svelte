<script lang="ts">
  import { Switch } from "bits-ui";
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import type {
    PostButton,
    PostOptions,
    StudioChannel,
  } from "../../shared/types/studio";

  let {
    open = $bindable(false),
    when = $bindable(""),
    text = "",
    channel = null,
    imagesCount = 0,
    button = null,
    options = $bindable<PostOptions>({
      disable_notification: false,
      protect_content: false,
      disable_web_page_preview: false,
    }),
    publishing = false,
    onDirty,
    onConfirm,
  }: {
    open: boolean;
    when: string;
    text: string;
    channel: StudioChannel | null;
    imagesCount: number;
    button: PostButton | null;
    options: PostOptions;
    publishing: boolean;
    onDirty: () => void;
    onConfirm: () => void;
  } = $props();

  function setOption(key: keyof PostOptions, val: boolean) {
    options = { ...options, [key]: val };
    onDirty();
  }

  let later = $state(false);
  $effect(() => {
    if (!open) later = false;
  });
  const summaryParts = $derived.by(() => {
    const parts: string[] = [];
    if (imagesCount === 1) parts.push("1 фото");
    else if (imagesCount > 1) parts.push(`альбом · ${imagesCount} фото`);
    if (button && imagesCount <= 1) parts.push(`кнопка «${button.text}»`);
    return parts.join(" · ");
  });
</script>

<BottomSheet
  bind:open
  title="Публикация поста"
  subtitle={channel
    ? `Получатель «${channel.title}»${summaryParts ? ` · ${summaryParts}` : ""}`
    : ""}
>
  {#if text}<div class="excerpt">{text}</div>{/if}
  {#if channel?.type === "personal"}
    <p>Только текст, один раз за запуск.</p>
  {:else}
    <div class="switch-list">
      <div class="switch-row">
        <label class="sw-title" for="pub-later">Отложить публикацию</label>
        <Switch.Root
          id="pub-later"
          class="bits-switch"
          checked={later}
          onCheckedChange={(v) => {
            later = v;
            if (!v) when = "";
          }}
        >
          <Switch.Thumb class="bits-switch-thumb" />
        </Switch.Root>
      </div>
      {#if later}
        <label
          >Местное время · {Intl.DateTimeFormat().resolvedOptions().timeZone}
          <input
            aria-label="Дата и время"
            type="datetime-local"
            bind:value={when}
          />
        </label>
      {/if}
      <div class="switch-row">
        <label class="sw-meta" for="pub-silent">
          <span class="sw-title">Отправить без звука</span>
          <span class="sw-sub">Без пуш-уведомления подписчикам</span>
        </label>
        <Switch.Root
          id="pub-silent"
          class="bits-switch"
          checked={options.disable_notification}
          onCheckedChange={(v) => setOption("disable_notification", v)}
        >
          <Switch.Thumb class="bits-switch-thumb" />
        </Switch.Root>
      </div>

      <div class="switch-row">
        <label class="sw-meta" for="pub-protect">
          <span class="sw-title">Запретить пересылку и копирование</span>
          <span class="sw-sub">Защита контента от сохранения</span>
        </label>
        <Switch.Root
          id="pub-protect"
          class="bits-switch"
          checked={options.protect_content}
          onCheckedChange={(v) => setOption("protect_content", v)}
        >
          <Switch.Thumb class="bits-switch-thumb" />
        </Switch.Root>
      </div>

      <div class="switch-row">
        <label class="sw-meta" for="pub-preview">
          <span class="sw-title">Скрыть превью ссылок</span>
          <span class="sw-sub">Для текстовых постов без медиа</span>
        </label>
        <Switch.Root
          id="pub-preview"
          class="bits-switch"
          checked={options.disable_web_page_preview}
          onCheckedChange={(v) => setOption("disable_web_page_preview", v)}
        >
          <Switch.Thumb class="bits-switch-thumb" />
        </Switch.Root>
      </div>
    </div>
  {/if}
  {#if imagesCount >= 2 && button}
    <div class="warn-note">
      У альбома из нескольких фото WB Chat не поддерживает URL-кнопку под постом
      — кнопка будет пропущена.
    </div>
  {/if}

  {#snippet footer()}
    <div class="pub-actions">
      <button
        type="button"
        class="btn-sec"
        disabled={publishing}
        onclick={() => (open = false)}
      >
        Отмена
      </button>
      <button
        type="button"
        class="btn-pri"
        disabled={publishing || (later && !when)}
        onclick={onConfirm}
      >
        {publishing
          ? "Сохраняем…"
          : later
            ? "Запланировать"
            : "Отправить сейчас"}
      </button>
    </div>
  {/snippet}
</BottomSheet>

<style>
  .excerpt {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 17vh;
    overflow: auto;
    background: var(--wb-bg-sec);
    border-radius: 12px;
    padding: 12px;
    margin-bottom: 8px;
  }
  input[type="datetime-local"] {
    display: block;
    width: 100%;
    margin: 6px 0;
    padding: 10px;
    border: 1px solid var(--wb-sep);
    border-radius: 10px;
    color: inherit;
    background: var(--wb-bg);
  }

  .switch-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .sw-meta {
    display: flex;
    flex-direction: column;
    gap: 1px;
    cursor: pointer;
    min-width: 0;
  }

  .sw-title {
    font-size: 13.5px;
    font-weight: 550;
  }

  .sw-sub {
    font-size: 12px;
    color: var(--wb-muted);
  }

  :global(.bits-switch) {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 42px;
    height: 24px;
    padding: 2px;
    border: 0;
    border-radius: 999px;
    background: color-mix(in srgb, var(--wb-text) 18%, transparent);
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.16s ease;
  }

  :global(.bits-switch[data-state="checked"]) {
    background: var(--wb-accent);
  }

  :global(.bits-switch-thumb) {
    display: block;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
    transition: transform 0.16s ease;
  }

  :global(.bits-switch[data-state="checked"] .bits-switch-thumb) {
    transform: translateX(18px);
  }

  .warn-note {
    font-size: 12px;
    line-height: 1.4;
    padding: 8px 10px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--wb-warn) 12%, transparent);
    color: var(--wb-warn);
  }

  .pub-actions {
    display: flex;
    gap: 8px;
  }

  .btn-sec,
  .btn-pri {
    border-radius: 11px;
    padding: 11px 14px;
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
    flex: 1;
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .btn-pri:disabled,
  .btn-sec:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
