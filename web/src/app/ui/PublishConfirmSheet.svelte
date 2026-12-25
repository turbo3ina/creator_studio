<script lang="ts">
  import { tick, untrack } from "svelte";
  import { Switch } from "bits-ui";
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import SchedulePicker from "./SchedulePicker.svelte";
  import { getInitials } from "../../shared/lib/format";
  import { countButtons, formatButtonRowsSummary } from "../../shared/lib/postButtons";
  import type {
    PostButtonRow,
    PostOptions,
    StudioChannel,
  } from "../../shared/types/studio";

  let {
    open = $bindable(false),
    when = $bindable(""),
    channels = [],
    imagesCount = 0,
    buttonRows = [],
    options = $bindable<PostOptions>({
      disable_notification: false,
      protect_content: false,
      disable_web_page_preview: false,
    }),
    publishing = false,
    hostColorScheme,
    onDirty,
    onConfirm,
  }: {
    open: boolean;
    when: string;
    channels: StudioChannel[];
    imagesCount: number;
    buttonRows: PostButtonRow[];
    options: PostOptions;
    publishing: boolean;
    hostColorScheme?: "light" | "dark";
    onDirty: () => void;
    onConfirm: () => void;
  } = $props();

  function recipientsWord(n: number): string {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return "получатель";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "получателя";
    return "получателей";
  }

  function setOption(key: keyof PostOptions, val: boolean) {
    options = { ...options, [key]: val };
    onDirty();
  }

  let later = $state(false);
  let scheduleArea: HTMLDivElement | undefined = $state();
  async function setLater(value: boolean) {
    later = value;
    if (!value) {
      when = "";
      return;
    }
    await tick();
    if (!later || !open) return;
    const scroller = scheduleArea?.closest<HTMLElement>(".bs-body");
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }
  $effect(() => {
    later = open && untrack(() => Boolean(when));
  });
  const buttonsCount = $derived(countButtons(buttonRows));
  const summaryParts = $derived.by(() => {
    const parts: string[] = [];
    if (imagesCount === 1) parts.push("1 фото");
    else if (imagesCount > 1) parts.push(`альбом · ${imagesCount} фото`);
    if (buttonsCount > 0 && imagesCount <= 1) {
      parts.push(formatButtonRowsSummary(buttonRows));
    }
    return parts.join(" · ");
  });
  const subtitle = $derived.by(() => {
    if (channels.length === 0) return "";
    const dest =
      channels.length === 1
        ? `Получатель «${channels[0].title}»`
        : `${channels.length} ${recipientsWord(channels.length)}`;
    return `${dest}${summaryParts ? ` · ${summaryParts}` : ""}`;
  });
</script>

<BottomSheet
  lowerActions
  polished
  bind:open
  title="Публикация поста"
  {subtitle}
>
  {#if channels.length > 1}
    <div class="dest-list">
      {#each channels as ch (ch.id)}
        <div class="dest-row">
          <span class="dest-avatar" aria-hidden="true">{getInitials(ch.title)}</span>
          <span class="dest-title">{ch.title}</span>
          <span class="dest-kind">{ch.type === "channel" ? "Канал" : "Группа"}</span>
        </div>
      {/each}
    </div>
  {/if}
    <div class="switch-list">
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

      <div class="switch-row">
        <label class="sw-title" for="pub-later">Отложить публикацию</label>
        <Switch.Root
          id="pub-later"
          class="bits-switch"
          checked={later}
          onCheckedChange={setLater}
        >
          <Switch.Thumb class="bits-switch-thumb" />
        </Switch.Root>
      </div>
      {#if later}
        <div bind:this={scheduleArea}>
          <SchedulePicker bind:when colorScheme={hostColorScheme} />
        </div>
      {/if}
    </div>
  {#if imagesCount >= 2 && buttonsCount > 0}
    <div class="warn-note">
      У альбома из нескольких фото WB Chat не поддерживает кнопки под постом
      — кнопки будут пропущены.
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
  .dest-list {
    margin: 0 0 16px;
    border: 1px solid var(--wb-sep);
    border-radius: 8px;
    overflow-y: auto;
    max-height: 168px;
  }

  .dest-row {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 7px 10px;
  }

  .dest-row + .dest-row {
    border-top: 1px solid var(--wb-sep);
  }

  .dest-avatar {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    flex-shrink: 0;
    background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
    color: var(--wb-accent);
    font-weight: 650;
    font-size: 9px;
    display: grid;
    place-items: center;
    letter-spacing: 0.02em;
  }

  .dest-title {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dest-kind {
    flex-shrink: 0;
    font-size: 11.5px;
    color: var(--wb-polish-muted);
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

  .switch-list { gap: 16px; }
  .sw-title { font-size: 14px; font-weight: 500; }
  .sw-sub { color: var(--wb-polish-muted); }
  .btn-sec, .btn-pri { min-height: 44px; border-radius: 8px; padding: 8px 12px; font-size: 14px; }
  .btn-pri { color: var(--wb-polish-accent-text); }

</style>
