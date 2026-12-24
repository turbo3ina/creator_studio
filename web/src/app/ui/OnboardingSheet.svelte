<script lang="ts">
  import { onDestroy } from "svelte";
  import { onboardingSteps } from "../../features/onboarding/state";
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import { requestChatConnection, waitForConnectionReceipt, alreadyConnectedMessage, type ConnectKind } from "../../features/channels/connectChat";
  import { getChatPage } from "../../shared/wb-chat/chatPage";
  import type { StudioBot, StudioChannel } from "../../shared/types/studio";
  import Check from "@lucide/svelte/icons/check";
  import Plus from "@lucide/svelte/icons/plus";

  let {
    bot,
    channels,
    loading,
    authError,
    canCorrect,
    saving,
    onRefresh,
    onConnected,
    onClose,
    onContinue,
  }: {
    bot: StudioBot | null;
    channels: StudioChannel[];
    loading: boolean;
    authError: string;
    canCorrect: boolean;
    saving: boolean;
    onRefresh: () => Promise<StudioChannel[]>;
    onConnected: () => void;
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

  const connected = $derived(channels);
  const userName = $derived(bot?.username && /^[a-zA-Z0-9_]+$/.test(bot.username) ? bot.username : "");
  const botUrl = $derived(userName ? "https://chat.wb.ru/" + userName : "");
  const total = $derived(onboardingSteps(canCorrect).length);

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
      if (receipt && latest.some(c => c.id === receipt.chatId)) onConnected();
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

<BottomSheet polished open={true} title="Знакомство со студией автора" subtitle={`Шаг 1 из ${total}`} {onClose}>
  <div class="progress" aria-label={`Шаг 1 из ${total}`}>
    {#each Array(total) as _, i}<span class={{ filled: i === 0 }}></span>{/each}
  </div>

  <div class="hero-icon"><Plus size={27} strokeWidth={1.9} /></div>
  <h2>Подключите канал или группу</h2>
  <p>Выберите, куда Студия будет публиковать ваши посты. WB Chat попросит подтвердить добавление бота.</p>
  {#if connected.length}
    <div class="status success"><Check size={17} /> Доступно для публикации: {connected.length}</div>
  {/if}
  <div class="choice" aria-label="Тип чата">
    <button type="button" disabled={connecting || checking} onclick={() => connect("channel")}>{connecting && kind === "channel" ? "Подключаем…" : "Канал"}</button>
    <button type="button" disabled={connecting || checking} onclick={() => connect("supergroup")}>{connecting && kind === "supergroup" ? "Подключаем…" : "Группа"}</button>
  </div>
  {#if attempted && !manual && !connecting}
    <button type="button" class="secondary" onclick={() => manual = true}>Подключить вручную</button>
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
        <button class="secondary" type="button" onclick={openBot}>Открыть бота</button>
        <a class="bot-link" href={botUrl} target="_blank" rel="noopener noreferrer">@{userName}</a>
      {/if}
    </div>
  {/if}
  {#if attempted && !loading && !connecting && !connected.length && !authError && !error}
    <p class="small">Список обновится автоматически после подключения бота.</p>
  {/if}
  {#if error || authError}<p class="small" role="status">{authError || error}</p>{/if}

  {#snippet footer()}
    <div class="actions">
      <button type="button" class="secondary" disabled={saving} onclick={onClose}>Пропустить</button>
      <button type="button" class="primary" onclick={onContinue} disabled={connecting || saving}>
        {saving ? "Сохраняем…" : connected.length ? "Далее" : "Подключить позже"}
      </button>
    </div>
  {/snippet}
</BottomSheet>

<style>
  .progress { display:flex; gap:4px; }
  .progress span { height:4px; flex:1; border-radius:99px; background:var(--wb-sep); }
  .progress .filled { background:var(--wb-accent); }
  .hero-icon { flex:0 0 32px; width:32px; height:32px; display:grid; place-items:center; border-radius:8px; background:none; color:var(--wb-polish-muted); }
  .hero-icon :global(svg) { width:24px; height:24px; }
  h2 { margin:0; font-size:20px; line-height:1.22; font-weight:600; letter-spacing:0; }
  p { margin:0; font-size:14px; color:var(--wb-polish-muted); line-height:1.5; }
  .small { font-size:12px; }
  .choice { display:grid; grid-template-columns:1fr 1fr; gap:4px; padding:4px; background:var(--wb-bg-sec); border-radius:10px; }
  .choice button { border:0; background:var(--wb-surface); color:var(--wb-text); border-radius:8px; min-height:44px; padding:8px; cursor:pointer; font-weight:600; }
  @media (any-hover: hover) { .choice button:not(:disabled):hover { background: color-mix(in srgb, var(--wb-accent) 10%, var(--wb-surface)); color: var(--wb-accent); } }
  .primary,.secondary { border-radius:8px; min-height:44px; font-weight:600; padding:8px 12px; cursor:pointer; }
  .primary { border:0; background:var(--wb-accent); color:var(--wb-polish-accent-text); }
  .secondary { border:1px solid var(--wb-sep); background:var(--wb-surface); color:var(--wb-text); }
  button:disabled { opacity:.5; cursor:not-allowed; }
  .status { display:flex; align-items:center; gap:7px; font-size:13px; font-weight:600; }
  .success { color:var(--wb-success); }
  .manual { display:flex; flex-direction:column; gap:8px; padding:12px; border:1px solid var(--wb-sep); border-radius:12px; }
  ol { padding-left:20px; margin:0; color:var(--wb-polish-muted); font-size:13px; }
  li+li { margin-top:5px; }
  .bot-link { color:var(--wb-link); text-align:center; font-size:13px; overflow-wrap:anywhere; }
  .actions { display:flex; gap:8px; }
  .actions button { flex:1; }
</style>
