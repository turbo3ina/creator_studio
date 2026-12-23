<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { onboardingSteps, stepIndex, type OnboardingStep } from "../../features/onboarding/state";
  import BottomSheet from "../../shared/ui/BottomSheet.svelte";
  import { postGoJson } from "../../shared/api/httpApi";
  import { getChatPage } from "../../shared/wb-chat/chatPage";
  import type { StudioBot, StudioChannel } from "../../shared/types/studio";
  import Check from "@lucide/svelte/icons/check";
  import Plus from "@lucide/svelte/icons/plus";
  import FileText from "@lucide/svelte/icons/file-text";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import Eye from "@lucide/svelte/icons/eye";
  import Calendar from "@lucide/svelte/icons/calendar";
  import Library from "@lucide/svelte/icons/library";

  let { connectOnly, bot, channels, loading, authError, canCorrect, initialStep, saving, onProgress, onRefresh, onClose, onFinish }: {
    connectOnly: boolean; bot: StudioBot | null; channels: StudioChannel[];
    loading: boolean; authError: string; canCorrect: boolean;
    initialStep: OnboardingStep; saving: boolean; onProgress: (step: OnboardingStep) => void;
    onRefresh: () => Promise<void>; onClose: () => void; onFinish: () => void;
  } = $props();

  let step = $state(untrack(()=>connectOnly ? 0 : stepIndex(initialStep,canCorrect)));
  let kind = $state<"channel" | "supergroup">("channel");
  let connecting = $state(false);
  let attempted = $state(false);
  let error = $state("");
  let manual = $state(false);
  let alive = true;
  let checking = false;
  onDestroy(() => { alive = false; });

  async function refreshUntilConnected(previous: Set<number>) {
    if (checking) return;
    checking = true;
    try {
      for (const delay of [0, 1000, 2500]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (!alive || step !== 0) break;
        await onRefresh();
        if (connected.some(c => !previous.has(c.id))) break;
      }
    } finally { checking = false; }
  }
  const connected = $derived(channels.filter(c => c.type !== "personal" && c.canPublish));
  const userName = $derived(bot?.username && /^[a-zA-Z0-9_]+$/.test(bot.username) ? bot.username : "");
  const botUrl = $derived(userName ? "https://chat.wb.ru/" + userName : "");
  const pages = $derived([
    { title: "Создайте пост", text: "Напишите текст в редакторе, добавьте форматирование, ссылки, фотографии и кнопку.", icon: FileText, preview: ["Заголовок и текст", "Фото · Ссылка · Кнопка"] },
    ...(canCorrect ? [{ title: "Помощник автора", text: "Придумайте идеи, напишите пост с нуля или улучшите свой текст. Результат можно проверить перед применением.", icon: Sparkles, preview: ["Написать пост", "Улучшить текст · Сократить"] }] : []),
    { title: "Проверьте, как выглядит пост", text: "Откройте вкладку «Превью», чтобы увидеть текст, фото и кнопку так, как их увидит читатель.", icon: Eye, preview: ["Редактор", "Превью"] },
    { title: "Публикуйте в удобное время", text: "Выберите канал и нажмите «Опубликовать». В подтверждении можно отправить пост сразу или выбрать дату и время.", icon: Calendar, preview: ["Отложить публикацию", "Дата и время"] },
    { title: "Сохраняйте полезное", text: "В библиотеке находятся черновики, шаблоны, история и отложенные публикации. Откройте «Черновики» и нажмите «Сохранить шаблон» у нужного поста.", icon: Library, preview: ["Черновики · Шаблоны", "История · Запланированные"] }
  ]);
  const current = $derived(step > 0 ? pages[step - 1] : null);
  const total = $derived(connectOnly ? 1 : pages.length + 1);
  const last = $derived(step === total - 1);

  async function connect() {
    if (connecting) return;
    error = "";
    attempted = true;
    const bridge = getChatPage();
    if (typeof bridge?.requestChat !== "function") {
      manual = true;
      return;
    }
    const previous = new Set(connected.map(c => c.id));
    connecting = true;
    try {
      const { id } = await postGoJson<{ id: string }>("/api/connect-chat", { connectType: kind });
      if (!id) throw new Error("Не удалось подготовить выбор чата");
      const accepted = await new Promise<boolean>((resolve, reject) => {
        const timer = window.setTimeout(() => resolve(false), 120000);
        try {
          bridge.requestChat!(id, (ok) => {
            window.clearTimeout(timer);
            resolve(ok);
          });
        } catch (err) {
          window.clearTimeout(timer);
          reject(err);
        }
      });
      if (!accepted) {
        error = "Выбор не подтверждён. Попробуйте снова или подключите бота вручную.";
        manual = true;
        return;
      }
      // The picker can return before the bot receives its membership event.
      await refreshUntilConnected(previous);
    } catch {
      manual = true;
      error = "Если выбор чата не открылся, подключите бота через WB Chat.";
    } finally { connecting = false; }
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
    if (attempted && !connecting && !loading && step === 0 && document.visibilityState === "visible") {
      void refreshUntilConnected(new Set(connected.map(c => c.id)));
    }
  }
  function moveStep(nextStep: number) {
    step=nextStep;
    if(!connectOnly) onProgress(onboardingSteps(canCorrect)[step]);
  }
  function next() {
    if (last) onFinish();
    else moveStep(step+1);
  }
</script>

<svelte:window onfocus={refreshOnReturn} />
<svelte:document onvisibilitychange={refreshOnReturn} />

<BottomSheet polished open={true} title={connectOnly ? "Подключение" : "Знакомство со студией автора"} subtitle={connectOnly ? "Каналы и группы WB Chat" : `Шаг ${step + 1} из ${total}`} {onClose}>
  {#if !connectOnly}
    <div class="progress" aria-label={`Шаг ${step + 1} из ${total}`}>
      {#each Array(total) as _, i}<span class={{ filled: i <= step }}></span>{/each}
    </div>
  {/if}
  {#if step === 0}
    <div class="hero-icon"><Plus size={27} strokeWidth={1.9} /></div>
    <h2>Подключите канал или группу</h2>
    <p>Выберите, куда Студия будет публиковать ваши посты. WB Chat попросит подтвердить добавление бота и права на публикацию.</p>
    {#if connected.length}
      <div class="status success"><Check size={17} /> Доступно для публикации: {connected.length}</div>
    {/if}
    <div class="choice" aria-label="Тип чата">
      <button type="button" class={{ active: kind === "channel" }} aria-pressed={kind === "channel"} onclick={() => { kind = "channel"; error = ""; }}>Канал</button>
      <button type="button" class={{ active: kind === "supergroup" }} aria-pressed={kind === "supergroup"} onclick={() => { kind = "supergroup"; error = ""; }}>Группа</button>
    </div>
    <button type="button" class="primary" disabled={connecting || loading} onclick={connect}>
      {connecting ? "Подключение…" : "Добавить бота"}
    </button>
    {#if attempted && !manual && !connecting && !connected.length}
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
    {#if attempted && !loading && !connecting && !connected.length && !authError}
      <p class="small">Список обновится автоматически после подключения бота.</p>
    {/if}
    {#if error || authError}<p class="small" role="status">{authError || error}</p>{/if}
  {:else if current}
    
    <div class="hero-icon"><current.icon size={27} strokeWidth={1.8}/></div>
    <h2>{current.title}</h2>
    <p>{current.text}</p>
    <div class="example" aria-hidden="true">
      {#each current.preview as line, i}
        <div class={{ emphasis: i === 0 }}>{line}</div>
      {/each}
    </div>
  {/if}

  {#snippet footer()}
    <div class="actions">
      {#if step > 0}
        <button type="button" class="secondary" disabled={saving} onclick={() => moveStep(step-1)}>Назад</button>
      {:else if !connectOnly}
        <button type="button" class="secondary" disabled={saving} onclick={onClose}>Пропустить</button>
      {/if}
      <button type="button" class="primary" onclick={next} disabled={connecting || saving}>
        {saving ? "Сохраняем…" : last ? (connectOnly ? "Готово" : "Начать работу") : step === 0 && !connected.length ? "Подключить позже" : "Далее"}
      </button>
    </div>
  {/snippet}
</BottomSheet>

<style>
  .progress { display:flex; gap:5px; }
  .progress span { height:4px; flex:1; border-radius:99px; background:var(--wb-sep); }
  .progress .filled { background:var(--wb-accent); }
  .hero-icon { flex:0 0 48px; width:48px; height:48px; display:grid; place-items:center; border-radius:14px; background:color-mix(in srgb,var(--wb-accent) 12%,var(--wb-surface)); color:var(--wb-accent); }
  h2 { margin:0; font-size:20px; line-height:1.22; font-weight:650; letter-spacing:-.02em; }
  p { margin:0; font-size:14px; color:var(--wb-muted); line-height:1.5; }
  .small { font-size:12px; }
  .choice { display:grid; grid-template-columns:1fr 1fr; gap:3px; padding:3px; background:var(--wb-bg-sec); border-radius:11px; }
  .choice button { border:0; background:transparent; color:var(--wb-muted); border-radius:9px; padding:9px; cursor:pointer; font-weight:600; }
  .choice button.active { background:var(--wb-surface); color:var(--wb-text); }
  .primary,.secondary { border-radius:11px; min-height:42px; font-weight:600; padding:10px 12px; cursor:pointer; }
  .primary { border:0; background:var(--wb-accent); color:var(--wb-accent-text); }
  .secondary { border:1px solid var(--wb-sep); background:var(--wb-surface); color:var(--wb-text); }
  button:disabled { opacity:.5; cursor:not-allowed; }
  .status { display:flex; align-items:center; gap:7px; font-size:13px; font-weight:600; }
  .success { color:var(--wb-success); }
  .manual { display:flex; flex-direction:column; gap:8px; padding:12px; border:1px solid var(--wb-sep); border-radius:12px; }
  ol { padding-left:20px; margin:0; color:var(--wb-muted); font-size:13px; }
  li+li { margin-top:5px; }
  .bot-link { color:var(--wb-link); text-align:center; font-size:13px; overflow-wrap:anywhere; }
  .example { border:1px solid var(--wb-sep); border-radius:12px; background:var(--wb-bg-sec); padding:10px; display:grid; gap:6px; }
  .example div { padding:10px 12px; background:var(--wb-surface); border-radius:9px; color:var(--wb-muted); font-size:13px; }
  .example .emphasis { font-weight:600; color:var(--wb-accent); }
  .actions { display:flex; gap:8px; }
  .actions button { flex:1; }

  .progress { gap: 4px; }
  .hero-icon { flex: 0 0 32px; width: 32px; height: 32px; border-radius: 8px; background: none; color: var(--wb-polish-muted); }
  .hero-icon :global(svg) { width: 24px; height: 24px; }
  h2 { font-weight: 600; letter-spacing: 0; }
  p, ol { color: var(--wb-polish-muted); }
  .choice { gap: 4px; padding: 4px; border-radius: 10px; }
  .choice button { min-height: 40px; padding: 8px; border-radius: 8px; }
  .primary, .secondary { min-height: 44px; padding: 8px 12px; border-radius: 8px; }
  .primary { color: var(--wb-polish-accent-text); }
  .example { padding: 8px; gap: 4px; }
  .example div { padding: 8px 12px; border-radius: 8px; }

</style>
