<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import { untrack, onDestroy } from "svelte";
  import { requestChatConnection, waitForConnectedChat, type ConnectKind } from "../connectChat";
  import BottomSheet from "../../../shared/ui/BottomSheet.svelte";
  import { getInitials } from "../../../shared/lib/format";
  import type { StudioChannel } from "../../../shared/types/studio";

  let {
    open = false,
    channels = [],
    selectedChannelId = null,
    loading = false,
    onPick,
    onRefresh,
    onConnected,
    onClose,
  }: {
    open: boolean;
    channels: StudioChannel[];
    selectedChannelId: number | null;
    loading?: boolean;
    onPick: (id: number) => void;
    onRefresh: () => Promise<StudioChannel[]>;
    onConnected: () => void;
    onClose: () => void;
  } = $props();
  let search = $state("");
  let connecting = $state<ConnectKind | null>(null);
  let status = $state("");
  let manual = $state(false);
  let controller: AbortController | null = null;
  let previous = new Set<number>();
  let attemptedKind: ConnectKind | null = null;

  function reset() {
    controller?.abort();
    controller = null;
    connecting = null;
    search = "";
    status = "";
    manual = false;
    attemptedKind = null;
  }

  $effect(() => {
    if (open) untrack(() => { void onRefresh().catch(() => {}); });
    else untrack(reset);
  });
  onDestroy(() => controller?.abort());

  async function connect(kind: ConnectKind) {
    if (connecting || loading) return;
    controller?.abort();
    const current = new AbortController();
    controller = current;
    connecting = attemptedKind = kind;
    previous = new Set(channels.map(c => c.id));
    status = "";
    manual = false;
    const active = () => open && !current.signal.aborted;
    try {
      const accepted = await requestChatConnection(kind, current.signal);
      if (!active()) return;
      if (!accepted) {
        // Closing the native picker without selecting a chat is not an error.
        attemptedKind = null;
        return;
      }
      status = "Проверяем подключение…";
      if (await waitForConnectedChat(kind, previous, onRefresh, active)) {
        search = "";
        status = "";
        attemptedKind = null;
        onConnected();
      } else if (active()) {
        status = "Получатель пока не появился. Проверьте права бота.";
        manual = true;
      }
    } catch {
      if (active()) {
        status = "Не удалось открыть список WB Chat.";
        manual = true;
      }
    } finally {
      if (controller === current) {
        connecting = null;
        controller = null;
      }
    }
  }

  async function refreshOnReturn() {
    if (!open || connecting || loading || !attemptedKind || document.visibilityState !== "visible") return;
    try {
      const latest = await onRefresh();
      if (!open || !attemptedKind) return;
      const kind = attemptedKind;
      if (latest.some(c => c.canPublish && !previous.has(c.id) && (kind === "channel" ? c.type === "channel" : c.type !== "channel"))) {
        search = "";
        status = "";
        manual = false;
        attemptedKind = null;
        onConnected();
      }
    } catch { /* next open will retry */ }
  }
  const matches = $derived(
    channels.filter((c) =>
      c.title.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
</script>

<svelte:window onfocus={refreshOnReturn} />
<svelte:document onvisibilitychange={refreshOnReturn} />

<BottomSheet polished {open} title="Выбор канала" {onClose}>
  <input
    type="search"
    aria-label="Найти канал или группу"
    placeholder="Найти канал или группу"
    bind:value={search}
    onkeydown={(e) => {
      if (e.key === "Enter" && matches.length) onPick(matches[0].id);
    }}
  />
  <div class="sheet-list">
    {#if channels.length === 0}
      <div class="empty-channels">{loading ? "Загрузка…" : "Каналы и группы пока не подключены."}</div>
    {:else}
      {#if !matches.length}<div class="empty-channels">Совпадений нет</div>{/if}
      {#each matches as ch (ch.id)}
        <button
          type="button"
          aria-pressed={ch.id === selectedChannelId}
          class={["ch-item", ch.id === selectedChannelId && "active"]}
          onclick={() => onPick(ch.id)}
        >
          <div class={["avatar", !ch.canPublish && "avatar-err"]}>
            {getInitials(ch.title)}
          </div>
          <div class="meta">
            <div class="title-line">
              <span class="title">{ch.title}</span>
              {#if !ch.canPublish}
                <span class="status-err">Нет прав</span>
              {/if}
            </div>
            <div class="sub">
              {ch.canPublish
                ? ch.type === "channel" ? "Канал" : "Группа"
                : ch.reason || "Нет прав на публикацию"}
            </div>
          </div>
          {#if ch.id === selectedChannelId}
            <span class="check" aria-hidden="true">
              <Check size={17} strokeWidth={2.2} />
            </span>
          {/if}
        </button>
      {/each}
    {/if}
  </div>

  {#if status}<p class="connect-status" role="status">{status}</p>{/if}
  {#if manual}<p class="connect-status">Добавьте бота администратором с правом публикации в WB Chat и вернитесь в Студию.</p>{/if}

  {#snippet footer()}
    <div class="sheet-foot">
      <button type="button" class="btn-connect" disabled={loading || !!connecting} onclick={() => connect("channel")}>
        {connecting === "channel" ? "Подключаем…" : "Подключить канал"}
      </button>
      <button type="button" class="btn-connect" disabled={loading || !!connecting} onclick={() => connect("supergroup")}>
        {connecting === "supergroup" ? "Подключаем…" : "Подключить группу"}
      </button>
    </div>
  {/snippet}
</BottomSheet>

<style>
  input {
    width: 100%;
    border: 1px solid var(--wb-sep);
    padding: 11px;
    border-radius: 10px;
    background: var(--wb-bg-sec);
    color: inherit;
    margin-bottom: 16px;
  }
  .sheet-list {
    display: flex;
    flex-direction: column;
    margin: -14px -16px -16px;
  }

  .empty-channels {
    padding: 24px 16px;
    text-align: center;
    color: var(--wb-muted);
    font-size: 13px;
  }

  .ch-item {
    border: 0;
    border-bottom: 1px solid var(--wb-sep);
    background: transparent;
    padding: 11px 16px;
    display: flex;
    align-items: center;
    gap: 11px;
    text-align: left;
    cursor: pointer;
    transition: background 0.12s;
  }

  .ch-item:last-child {
    border-bottom: 0;
  }

  .ch-item:hover {
    background: color-mix(in srgb, var(--wb-text) 4%, transparent);
  }

  .ch-item.active {
    background: color-mix(in srgb, var(--wb-accent) 8%, transparent);
  }

  .avatar {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    flex-shrink: 0;
    background: color-mix(in srgb, var(--wb-text) 10%, transparent);
    color: var(--wb-text);
    font-weight: 650;
    font-size: 11px;
    display: grid;
    place-items: center;
    letter-spacing: 0.02em;
  }

  .avatar.avatar-err {
    background: color-mix(in srgb, var(--wb-danger) 15%, transparent);
    color: var(--wb-danger);
  }

  .meta {
    flex: 1;
    min-width: 0;
  }

  .title-line {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .title {
    font-weight: 600;
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sub {
    font-size: 12px;
    color: var(--wb-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 1px;
  }

  .status-err {
    font-size: 11px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--wb-danger) 14%, transparent);
    color: var(--wb-danger);
    white-space: nowrap;
  }

  .check {
    color: var(--wb-accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .sheet-foot {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    align-items: stretch;
  }

  .btn-connect {
    width: 100%; border: 0; background: var(--wb-accent);
    color: var(--wb-accent-text); font-weight: 600; font-size: 13px;
    padding: 10px 4px; border-radius: 10px; cursor: pointer;
    transition: background-color 140ms ease;
  }
  .connect-status { margin: 0; font-size: 12px; color: var(--wb-polish-muted); line-height: 1.4; }
  input { padding: 12px; margin-bottom: 0; min-height: 44px; border-radius: 8px; }
  .sheet-list { margin: 0; }
  .ch-item { min-height: 56px; padding: 8px 0; gap: 8px; }
  .ch-item.active { border-radius: 8px; padding-left: 8px; padding-right: 8px; }
  .title-line { gap: 4px; }
  .sub, .empty-channels { color: var(--wb-polish-muted); }
  .status-err { font-weight: 500; background: none; padding: 0; }
  .btn-connect { color: var(--wb-polish-accent-text); min-height: 44px; border-radius: 8px; }
  .btn-connect:disabled { opacity: .5; cursor: wait; }
  @media (any-hover: hover) {
    .btn-connect:not(:disabled):hover { background: color-mix(in srgb, var(--wb-accent) 90%, #000); }
  }
  @media (any-hover: hover) and (prefers-color-scheme: dark) {
    .btn-connect:not(:disabled):hover { background: color-mix(in srgb, var(--wb-accent) 90%, #fff); }
  }

</style>
