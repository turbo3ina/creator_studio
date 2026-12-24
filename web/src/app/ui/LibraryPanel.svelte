<script lang="ts">
  import { postGoJson } from "../../shared/api/httpApi";
  type Job = {
    key: string;
    chat: number;
    due: number;
    text: string;
    photos: number;
    state: string;
    message?: number;
    reason?: string;
    finished?: number;
    mediaExpired?: boolean;
  };
  let jobs = $state<Job[]>([]);
  let error = $state("");
  let waiting = $state(true);
  let cancelingKey = $state<string | null>(null);
  let version = 0;
  let activeRefresh: Promise<void> | null = null;
  function refresh(): Promise<void> {
    if (activeRefresh) return activeRefresh;
    const token = ++version;
    const run = async () => {
      try {
        const data = await postGoJson<{ items: Job[] }>("/api/scheduled", {});
        if (token === version) {
          jobs = data.items;
          error = "";
        }
      } catch (e) {
        if (token === version) error = String(e);
      } finally {
        if (token === version) waiting = false;
      }
    };
    activeRefresh = run().finally(() => { activeRefresh = null; });
    return activeRefresh;
  }
  async function cancel(job: Job) {
    if (cancelingKey) return;
    cancelingKey = job.key;
    try {
      if (await onCancelScheduled(job.key)) {
        version++;
        jobs = jobs.filter(j => j.key !== job.key);
        if (activeRefresh) await activeRefresh;
        await refresh();
      }
    } catch (e) {
      await refresh();
      error = e instanceof Error ? e.message : String(e);
    } finally { cancelingKey = null; }
  }
  $effect(() => {
    if (section !== "scheduled" && section !== "history") return;
    if (activeRefresh) void activeRefresh.then(() => refresh());
    else void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    return () => {
      clearInterval(timer);
      version++;
    };
  });
  import type { LibrarySection } from "../model/studioStore.svelte";
  import type {
    PublishedPost,
    StudioChannel,
    StudioDraft,
  } from "../../shared/types/studio";
  import type { PostTemplate } from "../../features/templates/templatesStore";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import FilePenLine from "@lucide/svelte/icons/file-pen-line";
  import LayoutGrid from "@lucide/svelte/icons/layout-grid";
  import History from "@lucide/svelte/icons/history";
  import CalendarClock from "@lucide/svelte/icons/calendar-clock";
  import TemplatesPanel from "../../features/templates/TemplatesPanel.svelte";
  import SaveTemplateSheet from "../../features/templates/SaveTemplateSheet.svelte";

  let {
    section = $bindable<LibrarySection>("drafts"),
    drafts = [],
    posts = [],
    channels = [],
    templates = [],
    openingSavedPost = false,
    onOpenHistoryPost,
    onOpenScheduled,
    onCancelScheduled,
    onClose,
    onNewPost,
    onOpenDraft,
    onDeleteDraft,
    onUseTemplate,
    onDeleteTemplate,
    onCreateTemplate,
  }: {
    section: LibrarySection;
    drafts: StudioDraft[];
    posts: PublishedPost[];
    channels: StudioChannel[];
    templates: PostTemplate[];
    openingSavedPost: boolean;
    onOpenHistoryPost: (post: PublishedPost) => void;
    onOpenScheduled: (job: Job) => void;
    onCancelScheduled: (jobKey: string) => Promise<boolean>;
    onClose: () => void;
    onNewPost: () => void;
    onOpenDraft: (draft: StudioDraft) => void;
    onDeleteDraft: (id: string) => void;
    onUseTemplate: (tpl: PostTemplate) => void;
    onDeleteTemplate: (id: string) => void;
    onCreateTemplate: (draft: StudioDraft, input: {
      name: string;
      category: string;
      description: string;
    }) => Promise<boolean>;
  } = $props();

  let templateDraft = $state<StudioDraft | null>(null);

  const sortedDrafts = $derived([...drafts].sort((a,b) => b.updatedAt - a.updatedAt));

  function channelName(id: number | null): string {
    if (id === null) return "Без канала";
    return channels.find((c) => c.id === id)?.title || `Канал ${id}`;
  }

  function fmtDate(ts: number): string {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      ...(new Date(ts).getFullYear() === new Date().getFullYear() ? {} : {year:"numeric" as const}),
      hour: "2-digit",
      minute: "2-digit",
    });
  }
</script>

<div class="lib-wrap polished-ui">
  <div class="lib-head">
    <button type="button" class="back-btn" onclick={onClose}>
      ← К редактору
    </button>
  </div>

  <div class="lib-seg" role="tablist" aria-label="Разделы библиотеки">
    <button
      type="button"
      role="tab"
      aria-selected={section === "drafts"}
      aria-label={drafts.length ? `Черновики · ${drafts.length}` : "Черновики"}
      class={["seg-btn", section === "drafts" && "active"]}
      onclick={() => (section = "drafts")}
    >
      <FilePenLine size={20} strokeWidth={section === "drafts" ? 2 : 1.8} />
      <span>Черновики</span>
      {#if drafts.length > 0}
        <span class="seg-count" aria-hidden="true">{drafts.length > 99 ? "99+" : drafts.length}</span>
      {/if}
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={section === "templates"}
      class={["seg-btn", section === "templates" && "active"]}
      onclick={() => (section = "templates")}
    >
      <LayoutGrid size={20} strokeWidth={section === "templates" ? 2 : 1.8} />
      <span>Шаблоны</span>
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={section === "history"}
      class={["seg-btn", section === "history" && "active"]}
      onclick={() => (section = "history")}
    >
      <History size={20} strokeWidth={section === "history" ? 2 : 1.8} />
      <span>История</span>
    </button>
    <button
      type="button"
      role="tab"
      class={["seg-btn", section === "scheduled" && "active"]}
      aria-selected={section === "scheduled"}
      onclick={() => (section = "scheduled")}
    >
      <CalendarClock size={20} strokeWidth={section === "scheduled" ? 2 : 1.8} />
      <span>Отложенные</span>
    </button>
  </div>

  {#if error && (section === "scheduled" || section === "history")}<div
      role="alert"
    >
      {error}
    </div>{/if}
  {#if section === "scheduled"}
    <div class="list">
      {#each jobs.filter((j) => j.state !== "sent") as j (j.key)}
        <article class="card">
          <div class="card-top">
            <strong>{channelName(j.chat)}</strong>{new Date(
              j.due,
            ).toLocaleString("ru-RU")}
          </div>
          <div class="card-text">
            {j.text}
            {j.photos ? (j.mediaExpired ? " · Вложения недоступны" : " · Фото " + j.photos) : ""}
          </div>
          <button type="button" class="btn-open" disabled={openingSavedPost || !!cancelingKey || j.state === "sending"} onclick={() => onOpenScheduled(j)}>Открыть</button>
          {#if j.state === "pending"}<button
              type="button"
              class="btn-del"
              disabled={!!cancelingKey}
              onclick={() => cancel(j)}>{cancelingKey === j.key ? "Отменяем…" : "Отменить публикацию"}</button
            >
          {:else if j.state === "sending"}Отправляем…
          {:else if j.state === "uncertain"}<span role="alert">{j.reason || "Отправка не подтверждена. Проверьте чат."}</span>
          {:else}<span role="alert">Не отправлено · {j.reason}</span>{/if}
        </article>
      {:else}<div class="empty">
          {waiting ? "Загрузка…" : "Нет отложенных постов"}
        </div>{/each}
      <button class="btn-open" onclick={refresh}>Обновить</button>
    </div>
  {:else if section === "drafts"}
    <button type="button" class="new-btn" onclick={onNewPost} disabled={openingSavedPost}>Создать новый пост</button>
    <div class="list">
      {#if drafts.length === 0}
        <div class="empty">Сохранённых черновиков пока нет.</div>
      {:else}
        {#each sortedDrafts as d, i (d.id)}
          <article class="card">
            <div class="card-top">
              <span class="ch-tag">{#if i === 0}<strong>Последний черновик</strong> · {/if}{channelName(d.channelId)}</span>
              <span>{fmtDate(d.updatedAt)}</span>
            </div>
            <div class="card-text">
              {d.text || d.markup || "(пустой черновик)"}
            </div>
            <div class="card-actions">
              <button
                type="button"
                class="btn-open"
                onclick={() => onOpenDraft(d)}
              >
                Открыть
              </button>
              <button
                type="button"
                class="btn-save"
                disabled={!((d.text || d.markup || "").trim())}
                onclick={() => templateDraft = d}
              >
                Сохранить шаблон
              </button>
              <button
                type="button"
                class="btn-del draft-delete"
                aria-label="Удалить черновик"
                title="Удалить черновик"
                onclick={() => onDeleteDraft(d.id)}
              >
                <Trash2 size={16} strokeWidth={1.75} />
              </button>
            </div>
          </article>
        {/each}
      {/if}
    </div>
  {:else if section === "templates"}
    <TemplatesPanel
      {templates}
      {onUseTemplate}
      {onDeleteTemplate}
      onOpenDrafts={() => section = "drafts"}
    />
  {:else}
    <div class="list">
      {#each jobs.filter((j) => j.state === "sent").reverse() as j (j.key)}
        <article class="card">
          <div class="card-top">
            <strong>{channelName(j.chat)} · #{j.message}</strong>{fmtDate(
              j.finished || j.due,
            )}
          </div>
          <div class="card-text">{j.text || "Фото"} · По расписанию{j.mediaExpired ? " · Вложения недоступны" : ""}</div>
          <button type="button" class="btn-open" disabled={openingSavedPost} onclick={() => onOpenScheduled(j)}>Открыть</button>
        </article>
      {/each}
      {#if posts.length === 0 && !jobs.some((j) => j.state === "sent")}
        <div class="empty">Опубликованных постов пока нет.</div>
      {:else}
        {#each posts as p (p.id)}
          <article class="card">
            <div class="card-top">
              <span class="ch-tag">
                <strong>{p.channelTitle}</strong>{#if p.messageId}
                  · #{p.messageId}{/if}
                {#if p.mediaCount}
                  · {p.mediaCount} фото
                {/if}
              </span>
              <span>{fmtDate(p.publishedAt)}</span>
            </div>
            <div class="card-text">
              {p.text || `(медиа-пост: ${p.mediaCount || 1} фото)`}
            </div>
            <button type="button" class="btn-open" disabled={openingSavedPost} onclick={() => onOpenHistoryPost(p)}>Открыть</button>
          </article>
        {/each}
      {/if}
    </div>
  {/if}
</div>

{#if templateDraft}
  <SaveTemplateSheet
    open={true}
    onCreate={(input) => templateDraft ? onCreateTemplate(templateDraft, input) : Promise.resolve(false)}
    onClose={() => templateDraft = null}
  />
{/if}

<style>
  .lib-wrap {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .lib-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .back-btn {
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--wb-muted);
    font-size: 13px;
    font-weight: 600;
    padding: 5px 4px;
    cursor: pointer;
  }

  .new-btn {
    width: 100%;
    border: 0;
    background: color-mix(in srgb, var(--wb-accent) 15%, transparent);
    color: var(--wb-accent);
    border-radius: 9px;
    padding: 9px 12px;
    font-size: 13px;
    font-weight: 650;
    cursor: pointer;
  }

  .new-btn:disabled { opacity: .45; cursor: not-allowed; }

  .lib-seg {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 3px;
    padding: 4px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--wb-text) 6%, transparent);
  }

  .seg-btn {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    min-height: 49px;
    border: 0;
    background: transparent;
    color: var(--wb-muted);
    font-weight: 550;
    font-size: 10px;
    line-height: 1.2;
    letter-spacing: -0.12px;
    white-space: nowrap;
    padding: 3px 1px;
    border-radius: 8px;
    cursor: pointer;
  }

  .seg-btn.active {
    background: var(--wb-surface);
    color: var(--wb-accent);
    font-weight: 650;
  }

  .seg-count {
    position: absolute;
    top: 3px;
    right: 3px;
    min-width: 14px;
    padding: 2px 3px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--wb-accent) 15%, var(--wb-surface));
    color: var(--wb-accent);
    font-size: 9px;
    font-weight: 650;
  }

  @media (max-width: 350px) {
    .seg-btn { font-size: 9.5px; }
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .empty {
    background: var(--wb-surface);
    border: 1px solid var(--wb-sep);
    border-radius: var(--wb-radius-md);
    padding: 22px 14px;
    text-align: center;
    color: var(--wb-muted);
    font-size: 13px;
  }

  .card {
    background: var(--wb-surface);
    border: 1px solid var(--wb-sep);
    border-radius: var(--wb-radius-md);
    padding: 11px 13px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .card-top {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11.5px;
    color: var(--wb-muted);
  }

  .ch-tag strong {
    color: var(--wb-text);
  }

  .card-text {
    font-size: 13.5px;
    line-height: 1.45;
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: pre-wrap;
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-top: 2px;
  }

  .btn-open,
  .btn-save,
  .btn-del {
    border-radius: 8px;
    padding: 6px 11px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-open {
    border: 0;
    background: color-mix(in srgb, var(--wb-accent) 15%, transparent);
    color: var(--wb-accent);
  }

  .btn-save:disabled, .btn-del:disabled, .btn-open:disabled { opacity: .45; cursor: not-allowed; }

  .btn-save {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-text);
  }

  .btn-del {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-muted);
  }

  .lib-wrap { gap: 12px; }
  .new-btn { min-height: 40px; padding: 8px 12px; border-radius: 8px; background: var(--wb-accent); color: var(--wb-polish-accent-text); }
  .card { padding: 12px; gap: 8px; border-radius: 12px; }
  .card-top { font-size: 12px; color: var(--wb-polish-muted); font-variant-numeric: tabular-nums; align-items: flex-start; }
  .card-top > :last-child { flex-shrink: 0; }
  .card-text { font-size: 14px; }
  .card-actions { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.65fr) 40px; gap: 4px; margin: 0; }
  .card-actions .btn-open, .card-actions .btn-save, .card-actions .btn-del { min-height: 40px; padding: 6px 4px; }
  .card-actions .btn-open { background: var(--wb-surface); border: 1px solid var(--wb-sep); color: var(--wb-text); }
  .draft-delete { display: grid; place-items: center; }
  .btn-open, .btn-save, .btn-del { min-height: 36px; }
  .btn-del { color: var(--wb-polish-muted); }
  .back-btn, .empty { color: var(--wb-polish-muted); }

</style>
