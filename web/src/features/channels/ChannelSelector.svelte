<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import FileText from "@lucide/svelte/icons/file-text";
  import CircleHelp from "@lucide/svelte/icons/circle-help";
  import { getInitials } from "../../shared/lib/format";
  import type { StudioChannel } from "../../shared/types/studio";
  import ChannelPickerModal from "./ui/ChannelPickerModal.svelte";

  let {
    channels = [],
    selectedChannelIds = [],
    loading = false,
    authError = "",
    partial = false,
    hasBridge = false,
    draftsCount = 0,
    libraryOpen = false,
    tourActive = false,
    compact = false,
    modalOpen = $bindable(false),
    onToggle,
    onCloseModal,
    onRefresh,
    onToggleLibrary,
    onHelp,
    onConnected,
  }: {
    channels: StudioChannel[];
    selectedChannelIds?: number[];
    loading: boolean;
    authError: string;
    partial?: boolean;
    hasBridge: boolean;
    draftsCount: number;
    libraryOpen: boolean;
    tourActive?: boolean;
    compact?: boolean;
    modalOpen: boolean;
    onToggle: (id: number) => void;
    onCloseModal?: () => void;
    onRefresh: () => Promise<StudioChannel[]>;
    onToggleLibrary: () => void;
    onHelp: () => void;
    onConnected: (chatId?: number) => void;
  } = $props();

  const selectedItems = $derived(
    selectedChannelIds
      .map((id) => channels.find((c) => c.id === id))
      .filter((c): c is StudioChannel => Boolean(c)),
  );
  const first = $derived(selectedItems[0] ?? null);
  const hasError = $derived(Boolean(authError));

  function handleCloseModal() {
    modalOpen = false;
    onCloseModal?.();
  }
</script>

<header class={["topbar", compact && "compact-header"]}>
  <div class="topbar-row">
    <button
      type="button"
      class="channel-trigger"
      data-tour="channel-selector"
      onclick={() => (modalOpen = true)}
      aria-haspopup="dialog"
    >
      <div class={["avatar", hasError && "avatar-err"]}>
        {first ? getInitials(first.title) : authError ? "!" : "WB"}
      </div>
      <span class="title">
        {#if first && selectedItems.length > 1}
          {first.title}&nbsp;+{selectedItems.length - 1}
        {:else if first}
          {first.title}
        {:else if authError && !channels.length}
          Ошибка загрузки
        {:else if loading && !channels.length}
          Загрузка…
        {:else if hasBridge}
          Выбрать получателей
        {:else}
          Получатели не выбраны
        {/if}
      </span>
      {#if hasError}
        <span class="err-dot" aria-hidden="true"></span>
      {/if}
      <span class="chev" aria-hidden="true">
        <ChevronDown size={16} strokeWidth={1.9} />
      </span>
    </button>

    <button
      type="button"
      class={["lib-btn", libraryOpen && "active"]}
      data-tour="library"
      onclick={onToggleLibrary}
      aria-pressed={libraryOpen}
      aria-label={compact ? `Шаблоны${draftsCount ? " " + draftsCount : ""}` : undefined}
    >
      <FileText size={14} strokeWidth={1.9} />
      <span class="lib-label">Шаблоны</span>
      {#if draftsCount > 0}
        <span class="lib-count">{draftsCount}</span>
      {/if}
    </button>
    <button
      type="button"
      class={["help-btn", tourActive && "active"]}
      aria-label="Как пользоваться Студией"
      aria-pressed={tourActive}
      title="Как пользоваться Студией"
      onclick={onHelp}
    >
      <CircleHelp size={19} strokeWidth={1.9} />
    </button>
  </div>

  {#if authError}
    <div class="inline-alert">{authError}</div>
  {/if}
</header>

<ChannelPickerModal
  open={modalOpen}
  {channels}
  {selectedChannelIds}
  {loading}
  {partial}
  {authError}
  onToggle={onToggle}
  {onRefresh}
  {onConnected}
  onClose={handleCloseModal}
/>

<style>
  .help-btn {
    flex-shrink: 0; width: 32px; height: 32px; border: 0;
    border-radius: 10px; background: var(--wb-surface); color: var(--wb-muted);
    display: grid; place-items: center; cursor: pointer;
  }
  .help-btn { transition: background-color 140ms ease, color 140ms ease; }
  .help-btn:hover { background: color-mix(in srgb, var(--wb-text) 8%, var(--wb-surface)); color: var(--wb-text); }
  .help-btn.active { background: color-mix(in srgb, var(--wb-accent) 16%, var(--wb-surface)); color: var(--wb-accent); }

  .topbar {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .topbar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .channel-trigger {
    flex: 1;
    min-width: 0;
    height: 36px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    padding: 0 6px 0 2px;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    cursor: pointer;
    transition: background 0.14s;
  }

  .channel-trigger:hover {
    background: color-mix(in srgb, var(--wb-text) 5%, transparent);
  }

  .avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    flex-shrink: 0;
    background: color-mix(in srgb, var(--wb-text) 11%, transparent);
    color: var(--wb-text);
    font-weight: 650;
    font-size: 11px;
    display: grid;
    place-items: center;
    letter-spacing: 0.02em;
  }

  .avatar.avatar-err {
    background: color-mix(in srgb, var(--wb-danger) 16%, transparent);
    color: var(--wb-danger);
  }

  .title {
    font-weight: 650;
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .err-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--wb-danger);
    flex-shrink: 0;
  }

  .chev {
    color: var(--wb-muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .lib-btn {
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--wb-sep);
    border-radius: 9px;
    background: var(--wb-surface);
    color: var(--wb-muted);
    font-size: 12.5px;
    font-weight: 550;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    cursor: pointer;
    flex-shrink: 0;
    white-space: nowrap;
    transition:
      color 0.14s,
      background 0.14s,
      border-color 0.14s;
  }

  .lib-btn:hover {
    background: color-mix(in srgb, var(--wb-text) 8%, var(--wb-surface));
    color: var(--wb-text);
  }

  .lib-btn.active {
    color: var(--wb-accent);
    border-color: color-mix(in srgb, var(--wb-accent) 40%, transparent);
    background: color-mix(in srgb, var(--wb-accent) 10%, var(--wb-surface));
  }

  .lib-btn.active:hover { background: color-mix(in srgb, var(--wb-accent) 18%, var(--wb-surface)); }

  .lib-count {
    font-size: 11px;
    font-weight: 650;
    padding: 1px 5px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--wb-text) 8%, transparent);
    color: var(--wb-text);
    font-variant-numeric: tabular-nums;
  }

  .inline-alert {
    padding: 8px 11px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--wb-danger) 10%, var(--wb-surface));
    border: 1px solid color-mix(in srgb, var(--wb-danger) 24%, transparent);
    color: var(--wb-danger);
    font-size: 12px;
    line-height: 1.4;
  }

  @media (max-width: 390px) {
    .compact-header .lib-label { display: none; }
    .compact-header .lib-btn { height: 40px; min-width: 40px; padding: 0 8px; gap: 4px; }
    .compact-header .help-btn { width: 40px; height: 40px; }
    .compact-header .channel-trigger { height: 40px; }
    .compact-header .lib-count { background: none; padding: 0; font-size: 12px; font-weight: 500; }
  }

</style>
