<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import { untrack, onDestroy } from "svelte";
  import { requestChatConnection, waitForConnectionReceipt, alreadyConnectedMessage, type ConnectKind } from "../connectChat";
  import BottomSheet from "../../../shared/ui/BottomSheet.svelte";
  import { getInitials } from "../../../shared/lib/format";
  import type { StudioChannel } from "../../../shared/types/studio";

  let {
    open = false,
    channels = [],
    selectedChannelIds = [],
    loading = false,
    partial = false,
    authError = "",
    onToggle,
    onRefresh,
    onConnected,
    onClose,
  }: {
    open: boolean;
    channels: StudioChannel[];
    selectedChannelIds?: number[];
    loading?: boolean;
    partial?: boolean;
    authError?: string;
    onToggle: (id: number) => void;
    onRefresh: () => Promise<StudioChannel[]>;
    onConnected: (chatId?: number) => void;
    onClose: () => void;
  } = $props();
  let connecting = $state<ConnectKind | null>(null);
  let status = $state("");
  let controller: AbortController | null = null;

  const selectedCount = $derived(selectedChannelIds.length);

  function reset() {
    controller?.abort();
    controller = null;
    connecting = null;
    status = "";
  }

  $effect(() => {
    if (open) untrack(() => { void onRefresh().catch(() => {}); });
    else untrack(reset);
  });
  onDestroy(() => controller?.abort());

  async function connect(kind: ConnectKind) {
    if (connecting) return;
    controller?.abort();
    const current = new AbortController();
    controller = current;
    connecting = kind;
    status = "";
    const active = () => open && !current.signal.aborted;
    try {
      const requestId = await requestChatConnection(kind, current.signal);
      if (!active() || requestId === null) return;
      // The native picker is closed. Do not block or replace the list while checking.
      connecting = null;
      const refresh = onRefresh().catch(() => []);
      const receipt = await waitForConnectionReceipt(requestId, current.signal);
      if (!active()) return;
      if (receipt && receipt.alreadyConnected) {
        status = alreadyConnectedMessage(kind);
        void refresh;
        return;
      }
      const first = await refresh;
      if (!active()) return;
      const latest = receipt && !first.some(c => c.id === receipt.chatId)
        ? await onRefresh().catch(() => first) : first;
      if (!active()) return;
      if (receipt && latest.some(c => c.id === receipt.chatId)) {
        onConnected(receipt.chatId);
      } else if (!receipt) {
        // A delayed or missing event is not proof that a particular chat is connected.
        void onRefresh().catch(() => {});
      } else {
        status = "Получатель пока не появился в списке.";
      }
    } catch {
      if (active()) status = "Не удалось открыть список WB Chat.";
    } finally {
      if (controller === current) {
        connecting = null;
        controller = null;
      }
    }
  }
</script>

<BottomSheet polished {open} title="Выбор получателей" {onClose}>
  <div class="sheet-list">
    {#if !channels.length && loading}
      <div class="empty-channels">Загрузка…</div>
    {:else if !channels.length && authError}
      <div class="empty-channels" role="status">{authError}. Откройте список повторно.</div>
    {:else if channels.length === 0}
      <div class="empty-channels">{partial ? "Не удалось проверить права." : "Каналы и группы пока не подключены."}</div>
    {:else}
      {#each channels as ch (ch.id)}
        <button
          type="button"
          aria-pressed={selectedChannelIds.includes(ch.id)}
          class={["ch-item", selectedChannelIds.includes(ch.id) && "active"]}
          onclick={() => onToggle(ch.id)}
        >
          <div class="avatar">
            {getInitials(ch.title)}
          </div>
          <div class="meta">
            <div class="title-line">
              <span class="title">{ch.title}</span>
            </div>
            <div class="sub">
              {ch.type === "channel" ? "Канал" : "Группа"}
            </div>
          </div>
          <span
            class={["check", selectedChannelIds.includes(ch.id) && "checked"]}
            aria-hidden="true"
          >
            {#if selectedChannelIds.includes(ch.id)}
              <Check size={15} strokeWidth={2.6} />
            {/if}
          </span>
        </button>
      {/each}
    {/if}
  </div>

  {#if partial && !loading && !authError}<p class="connect-status" role="status">Список неполный. Откройте его повторно.</p>{/if}
  {#if status}<p class="connect-status" role="status">{status}</p>{/if}

  {#snippet footer()}
    <div class="sheet-foot">
      <button type="button" class="btn-done" onclick={onClose} disabled={selectedCount === 0}>
        Готово{selectedCount > 0 ? ` · ${selectedCount}` : ""}
      </button>
      <div class="connect-row">
        <button type="button" class="btn-connect" disabled={!!connecting} onclick={() => connect("channel")}>
          {connecting === "channel" ? "Подключаем…" : "Подключить канал"}
        </button>
        <button type="button" class="btn-connect" disabled={!!connecting} onclick={() => connect("supergroup")}>
          {connecting === "supergroup" ? "Подключаем…" : "Подключить группу"}
        </button>
      </div>
    </div>
  {/snippet}
</BottomSheet>

<style>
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


  .check {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 1.5px solid var(--wb-sep);
    color: var(--wb-accent-text);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    transition: background 0.14s, border-color 0.14s;
  }

  .check.checked {
    background: var(--wb-accent);
    border-color: var(--wb-accent);
  }

  .sheet-foot {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .btn-done {
    width: 100%; border: 0; background: var(--wb-accent);
    color: var(--wb-polish-accent-text); font-weight: 600; font-size: 13px;
    padding: 10px 4px; border-radius: 8px; cursor: pointer;
    min-height: 44px;
    transition: background-color 140ms ease;
  }
  .btn-done:disabled { opacity: .5; cursor: not-allowed; }

  .connect-row {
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
  .sheet-list { margin: 0; }
  .ch-item { min-height: 56px; padding: 8px 0; gap: 8px; }
  .ch-item.active { border-radius: 8px; padding-left: 8px; padding-right: 8px; }
  .title-line { gap: 4px; }
  .sub, .empty-channels { color: var(--wb-polish-muted); }
  .btn-connect { color: var(--wb-polish-accent-text); min-height: 44px; border-radius: 8px; }
  .btn-connect:disabled { opacity: .5; cursor: wait; }
  @media (any-hover: hover) {
    .btn-connect:not(:disabled):hover, .btn-done:not(:disabled):hover { background: color-mix(in srgb, var(--wb-accent) 90%, #000); }
  }
  @media (any-hover: hover) and (prefers-color-scheme: dark) {
    .btn-connect:not(:disabled):hover, .btn-done:not(:disabled):hover { background: color-mix(in srgb, var(--wb-accent) 90%, #fff); }
  }

</style>
