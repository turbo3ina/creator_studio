<script lang="ts">
  import { onDestroy } from "svelte";
  import { onboardingSteps } from "../../features/onboarding/state";
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import { requestChatConnection, waitForConnectionReceipt, alreadyConnectedMessage, type ConnectKind } from "../../features/channels/connectChat";
  import { getChatPage } from "../../shared/wb-chat/chatPage";
  import { getInitials } from "../../shared/lib/format";
  import type { StudioBot, StudioChannel } from "../../shared/types/studio";
  import Check from "@lucide/svelte/icons/check";
  import Plus from "@lucide/svelte/icons/plus";
  import Megaphone from "@lucide/svelte/icons/megaphone";
  import Users from "@lucide/svelte/icons/users";

  let {
    bot,
    channels,
    selectedChannelIds = [],
    loading,
    authError,
    canCorrect,
    saving,
    onSelect,
    onRefresh,
    onConnected,
    onClose,
    onContinue,
  }: {
    bot: StudioBot | null;
    channels: StudioChannel[];
    selectedChannelIds?: number[];
    loading: boolean;
    authError: string;
    canCorrect: boolean;
    saving: boolean;
    onSelect: (id: number) => void;
    onRefresh: () => Promise<StudioChannel[]>;
    onConnected: (chatId?: number) => void;
    onClose: () => void;
    onContinue: () => void;
  } = $props();

  let kind = $state<ConnectKind | null>(null);
  let connecting = $state(false);
  let attempted = $state(false);
  let error = $state("");
  let manual = $state(false);
  let alive = true;
  let checking = $state(false);
  const controller = new AbortController();
  onDestroy(() => { alive = false; controller.abort(); });

  const hasChannels = $derived(channels.length > 0);
  const userName = $derived(bot?.username && /^[a-zA-Z0-9_]+$/.test(bot.username) ? bot.username : "");
  const botUrl = $derived(userName ? "https://chat.wb.ru/" + userName : "");
  const total = $derived(onboardingSteps(canCorrect).length);
  const sheetTitle = $derived(hasChannels ? "Куда публиковать посты" : "Подключите канал или группу");

  async function connect(type: "channel" | "supergroup") {
    if (connecting || checking) return;
    kind = type;
    error = "";
    manual = false;
    attempted = true;
    if (typeof getChatPage()?.requestChat !== "function") {
      manual = true;
      return;
    }
    connecting = true;
    try {
      const requestId = await requestChatConnection(type, controller.signal);
      if (!alive) return;
      if (requestId === null) {
        attempted = false;
        kind = null;
        return;
      }
      connecting = false;
      checking = true;
      const refresh = onRefresh().catch(() => []);
      const receipt = await waitForConnectionReceipt(requestId, controller.signal);
      if (!alive) return;
      if (receipt && receipt.alreadyConnected) {
        error = alreadyConnectedMessage(type);
        attempted = false;
        return;
      }
      const first = await refresh;
      if (!alive) return;
      const latest = receipt && !first.some(c => c.id === receipt.chatId)
        ? await onRefresh().catch(() => first) : first;
      if (!alive) return;
      if (receipt && latest.some(c => c.id === receipt.chatId)) onConnected(receipt.chatId);
      else if (!receipt) void onRefresh().catch(() => {});
      else error = "Получатель пока не появился в списке.";
      attempted = false;
    } catch {
      if (alive) {
        manual = true;
        error = "Если выбор чата не открылся, подключите бота через WB Chat.";
      }
    } finally { connecting = false; checking = false; }
  }

  function openBot() {
    if (!botUrl) return;
    try {
      const bridge = getChatPage();
      if (typeof bridge?.openChatLink !== "function") throw new Error();
      bridge.openChatLink(botUrl);
    } catch {
      error = "Откройте профиль бота по ссылке ниже.";
    }
  }

  function refreshOnReturn() {
    if (attempted && !connecting && !loading && document.visibilityState === "visible") {
      void onRefresh().catch(() => {});
    }
  }
</script>

<svelte:window onfocus={refreshOnReturn} />
<svelte:document onvisibilitychange={refreshOnReturn} />

<BottomSheet polished lowerActions open={true} title={sheetTitle} subtitle={`Шаг 1 из ${total}`} {onClose}>
  <div class="progress" aria-label={`Шаг 1 из ${total}`}>
    {#each Array(total) as _, i}<span class={{ filled: i === 0 }}></span>{/each}
  </div>

  {#if hasChannels}
    <p class="lead">Выберите каналы или группы для публикации — можно несколько.</p>

    <div class="channel-list" role="group" aria-label="Доступные каналы и группы">
      {#each channels as ch (ch.id)}
        <button
          type="button"
          class={["ch-item", selectedChannelIds.includes(ch.id) && "active"]}
          aria-pressed={selectedChannelIds.includes(ch.id)}
          onclick={() => onSelect(ch.id)}
        >
          <span class="avatar" aria-hidden="true">{getInitials(ch.title)}</span>
          <span class="meta">
            <span class="ch-title">{ch.title}</span>
            <span class="ch-sub">{ch.type === "channel" ? "Канал" : "Группа"}</span>
          </span>
          {#if selectedChannelIds.includes(ch.id)}
            <span class="check" aria-hidden="true">
              <Check size={17} strokeWidth={2.2} />
            </span>
          {/if}
        </button>
      {/each}
    </div>

    <div class="add-row" aria-label="Подключить ещё">
      <button type="button" class="add-btn" disabled={connecting || checking} onclick={() => connect("channel")}>
        <Plus size={15} strokeWidth={2.1} />
        <span>{connecting && kind === "channel" ? "Подключаем…" : checking && kind === "channel" ? "Проверяем…" : "Добавить канал"}</span>
      </button>
      <button type="button" class="add-btn" disabled={connecting || checking} onclick={() => connect("supergroup")}>
        <Plus size={15} strokeWidth={2.1} />
        <span>{connecting && kind === "supergroup" ? "Подключаем…" : checking && kind === "supergroup" ? "Проверяем…" : "Добавить группу"}</span>
      </button>
    </div>
  {:else}
    <p class="lead">WB Chat попросит добавить бота администратором с правом публикации.</p>

    <div class="connect-grid" aria-label="Подключить чат">
      <button type="button" class="connect-btn" disabled={connecting || checking} onclick={() => connect("channel")}>
        <Megaphone size={17} strokeWidth={1.9} />
        <span>{connecting && kind === "channel" ? "Подключаем…" : checking && kind === "channel" ? "Проверяем…" : "Канал"}</span>
      </button>
      <button type="button" class="connect-btn" disabled={connecting || checking} onclick={() => connect("supergroup")}>
        <Users size={17} strokeWidth={1.9} />
        <span>{connecting && kind === "supergroup" ? "Подключаем…" : checking && kind === "supergroup" ? "Проверяем…" : "Группа"}</span>
      </button>
    </div>
  {/if}

  {#if attempted && !manual && !connecting}
    <button type="button" class="ghost-btn" onclick={() => manual = true}>Подключить вручную</button>
  {/if}
  {#if manual}
    <div class="manual">
      <strong>Подключение вручную</strong>
      <ol>
        <li>Откройте сведения нужного канала или группы.</li>
        <li>Добавьте бота{userName ? " @" + userName : " Студии"} администратором с правом публикации.</li>
        <li>Вернитесь в Студию: список обновится автоматически.</li>
      </ol>
      {#if botUrl}
        <button class="ghost-btn" type="button" onclick={openBot}>Открыть бота</button>
        <a class="bot-link" href={botUrl} target="_blank" rel="noopener noreferrer">@{userName}</a>
      {/if}
    </div>
  {/if}
  {#if attempted && !loading && !connecting && !hasChannels && !authError && !error}
    <p class="note">Список обновится автоматически после подключения бота.</p>
  {/if}
  {#if error || authError}
    <p class="note" role="status">{authError || error}</p>
  {/if}

  {#snippet footer()}
    <div class="actions">
      <button
        type="button"
        class={hasChannels ? "primary" : "secondary"}
        onclick={onContinue}
        disabled={connecting || saving}
      >
        {saving ? "Сохраняем…" : hasChannels ? "Далее" : "Оставить на потом"}
      </button>
    </div>
  {/snippet}
</BottomSheet>

<style>
  .progress {
    display: flex;
    gap: 4px;
  }
  .progress span {
    height: 3px;
    flex: 1;
    border-radius: 99px;
    background: var(--wb-sep);
  }
  .progress .filled {
    background: var(--wb-accent);
  }

  .lead {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.45;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  .note {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.4;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  .channel-list {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--wb-sep);
    border-radius: 12px;
    overflow: hidden;
    background: color-mix(in srgb, var(--wb-text) 2%, transparent);
  }

  .ch-item {
    border: 0;
    border-bottom: 1px solid var(--wb-sep);
    background: transparent;
    min-height: 54px;
    padding: 9px 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
    cursor: pointer;
    transition: background-color 120ms ease;
  }

  .ch-item:last-child {
    border-bottom: 0;
  }

  .ch-item:hover {
    background: color-mix(in srgb, var(--wb-text) 4%, transparent);
  }

  .ch-item.active {
    background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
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
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .ch-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--wb-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ch-sub {
    font-size: 12px;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  .check {
    color: var(--wb-accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .connect-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .connect-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 46px;
    padding: 10px 12px;
    border: 0;
    border-radius: 10px;
    background: var(--wb-accent);
    color: var(--wb-polish-accent-text, var(--wb-accent-text));
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: filter 140ms ease, opacity 140ms ease;
  }

  @media (any-hover: hover) {
    .connect-btn:not(:disabled):hover {
      filter: brightness(1.06);
    }
  }

  .add-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .add-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 38px;
    padding: 6px 10px;
    border: 1px solid var(--wb-sep);
    border-radius: 9px;
    background: transparent;
    color: var(--wb-text);
    font-size: 13px;
    font-weight: 550;
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  @media (any-hover: hover) {
    .add-btn:not(:disabled):hover {
      background: color-mix(in srgb, var(--wb-text) 5%, transparent);
    }
  }

  .primary,
  .secondary,
  .ghost-btn {
    border-radius: 10px;
    min-height: 44px;
    font-size: 14px;
    font-weight: 600;
    padding: 8px 14px;
    cursor: pointer;
    transition: background-color 140ms ease, filter 140ms ease, opacity 140ms ease;
  }

  .primary {
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-polish-accent-text, var(--wb-accent-text));
  }

  @media (any-hover: hover) {
    .primary:not(:disabled):hover {
      filter: brightness(1.06);
    }
  }

  .secondary,
  .ghost-btn {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-text);
  }

  @media (any-hover: hover) {
    .secondary:not(:disabled):hover,
    .ghost-btn:not(:disabled):hover {
      background: color-mix(in srgb, var(--wb-text) 5%, transparent);
    }
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .manual {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--wb-sep);
    border-radius: 12px;
    font-size: 13px;
  }

  ol {
    padding-left: 18px;
    margin: 0;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  li + li {
    margin-top: 4px;
  }

  .bot-link {
    color: var(--wb-link);
    text-align: center;
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
  }

  .actions button {
    width: 100%;
  }
</style>
