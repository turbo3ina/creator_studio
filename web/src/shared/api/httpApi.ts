import { deletedDefaultsStorageKey, readDeletedDefaultTemplateIds, isDefaultTemplate } from "../../features/templates/templatesStore";
import { NEW_ONBOARDING, parseOnboarding, reconcileOnboarding, terminal, type OnboardingState } from "../../features/onboarding/state";
import { cloneButtonRows, flattenButtonRows, toApiButtonRows } from "../lib/postButtons";
import { getChatPage } from "../wb-chat/chatPage";
import { withRequestDeadline } from "./requestDeadline";
import type {
  BootstrapResponse,
  PublishedPost,
  StudioChannel,
  StudioDraft,
  StudioUser,
} from "../types/studio";
import type {
  PublishPostInput,
  SaveDraftInput,
} from "./types";

export let session: GoSessionResponse;
function storageKey() {
  return "studio_posts_" + window.studioAccount;
}

interface GoChatInfo {
  id: number;
  title: string;
  type: string;
}

interface GoSessionResponse {
  name: string;
  userId: number;
  botId: number;
  botUsername?: string;
  botName?: string;
  canCorrect: boolean;
  libraryDB?: boolean;
  onboarding?: OnboardingState;
}

interface LocalGoState {
  drafts: StudioDraft[];
  posts: PublishedPost[];
}

let cachedUser: StudioUser = { id: 0, first_name: "Автор" };
let cachedChannels: StudioChannel[] = [];

function loadLocalState(): LocalGoState {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return { drafts: [], posts: [] };
    const parsed = JSON.parse(raw) as Partial<LocalGoState>;
    return {
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
      posts: Array.isArray(parsed.posts) ? parsed.posts : [],
    };
  } catch {
    return { drafts: [], posts: [] };
  }
}

function saveLocalState(state: LocalGoState, required = false): void {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(state));
  } catch {
    if (required) throw new Error("Нет места для черновика");
  }
}

export async function postGoJson<T>(
  path: string,
  payload: Record<string, unknown>,
  keepalive = false,
  signal?: AbortSignal,
): Promise<T> {
  // AI requests already have a caller-owned deadline and cancellation.
  if (signal) return requestGoJson<T>(path, payload, keepalive, signal);
  const isPublish = path === "/api/posts";
  const timeoutMs = isPublish ? 150_000 : path === "/api/reopen" ? 90_000 : 45_000;
  return withRequestDeadline(
    activeSignal => requestGoJson<T>(path, payload, keepalive, activeSignal),
    new AbortController(), timeoutMs,
    isPublish
      ? "Нет подтверждения публикации. Проверьте чат или отложенные перед повторной отправкой."
      : "Сервер не ответил вовремя. Попробуйте ещё раз.",
    "Запрос отменён.",
  );
}

async function requestGoJson<T>(
  path: string,
  payload: Record<string, unknown>,
  keepalive: boolean,
  signal: AbortSignal,
): Promise<T> {
  const launch = getChatPage()?.initData || "";
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(path === "/api/posts" ? { "X-Studio-Launch": encodeURIComponent(launch) } : {}),
    },
    body: JSON.stringify({ launch, ...payload }),
    keepalive,
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const reason =
      typeof data.reason === "string" && data.reason
        ? data.reason
        : typeof data.error === "string" && data.error
          ? data.error
          : res.status === 401
            ? "Данные запуска не подтверждены или устарели"
            : res.status === 403
              ? "Проверьте права на публикацию"
              : res.status === 413
                ? "Слишком большой размер запроса"
                : res.status === 422
                  ? "Проверьте текст поста и выбранный чат"
                  : `Ошибка сервера (${res.status})`;
    throw new Error(reason);
  }
  return data as T;
}

function mapGoChatsToChannels(chats: GoChatInfo[]): StudioChannel[] {
  return (chats || []).filter(chat => chat.id !== 0 && ["channel", "group", "supergroup"].includes(chat.type)).map((chat) => ({
    id: chat.id,
    title: chat.title || `Чат ${chat.id}`,
    type: chat.type || "supergroup",
  }));
}

export function usesLibraryDB(): boolean {
  return Boolean(session?.libraryDB);
}
type LibraryKind = "draft" | "template" | "post";
export type LibraryItems = {
  draft: StudioDraft[];
  post: PublishedPost[];
  template: import("../../features/templates/templatesStore").PostTemplate[];
};
let libraryWrites: Promise<unknown> = Promise.resolve();
export async function libraryChange(kind: LibraryKind, action: "save" | "delete" | "import", id: string, item?: unknown) {
  const snapshot = JSON.parse(JSON.stringify({kind, action, id, item}));
  const task = libraryWrites.then(() => postGoJson("/api/library", snapshot));
  libraryWrites = task.catch(() => undefined);
  await task;
}
export async function libraryList(): Promise<LibraryItems> {
  if (!usesLibraryDB()) return {draft: [], post: [], template: []};
  let localRaw: string | null = null;
  let localValid = false;
  try { localRaw = localStorage.getItem(storageKey()); const v = JSON.parse(localRaw || "{}"); localValid = !!v && typeof v === "object" && (!v.drafts || Array.isArray(v.drafts)) && (!v.posts || Array.isArray(v.posts)); } catch { /* unavailable */ }
  const local = loadLocalState();
  const key = window.studioAccount + "_wb_author_studio_templates_v1";
  let templates: LibraryItems["template"] = [];
  let templatesRaw: string | null = null;
  let templatesValid = false;
  let deletedRaw: string | null = null;
  try { deletedRaw=localStorage.getItem(deletedDefaultsStorageKey()); } catch { /* unavailable */ }
  try {
    templatesRaw = localStorage.getItem(key);
    const raw = JSON.parse(templatesRaw || "[]");
    if (Array.isArray(raw)) { templates = raw; templatesValid = true; }
  } catch { /* leave unreadable local data untouched */ }
  for (const [kind, items] of [["draft", local.drafts], ["post", local.posts], ["template", templates]] as const) {
    for (const item of items) {
      if (!item?.id || (kind === "template" && isDefaultTemplate(item.id))) continue;
      await libraryChange(kind, "import", item.id, item);
    }
  }
  for (const id of readDeletedDefaultTemplateIds()) await libraryChange("template","delete",id);
  await libraryWrites;
  const result = await postGoJson<LibraryItems>("/api/library", {action: "list"});
  // Cleanup only after every import and a confirmed read. Do not retain
  // stale copies that might later be re-imported after deletion.
  try {
    if (localValid && localStorage.getItem(storageKey()) === localRaw) localStorage.removeItem(storageKey());
    if (templatesValid && localStorage.getItem(key) === templatesRaw) localStorage.removeItem(key);
    if (localStorage.getItem(deletedDefaultsStorageKey()) === deletedRaw) localStorage.removeItem(deletedDefaultsStorageKey());
  } catch { /* repeat imports are idempotent */ }
  result.draft.sort((a,b) => b.updatedAt-a.updatedAt);
  result.post.sort((a,b) => b.publishedAt-a.publishedAt);
  result.template.sort((a,b) => Number(!!a.builtin)-Number(!!b.builtin) || (a.builtin && b.builtin ? a.createdAt-b.createdAt : b.createdAt-a.createdAt));
  return result;
}

function onboardingKey() { return "studio_onboarding_v1_" + window.studioAccount; }
function readLocalOnboarding(): OnboardingState {
  try { return parseOnboarding(localStorage.getItem(onboardingKey())); }
  catch { return {...NEW_ONBOARDING}; }
}
function cacheOnboarding(state: OnboardingState) {
  try { localStorage.setItem(onboardingKey(),JSON.stringify(state)); } catch { /* storage unavailable */ }
}
let onboardingWrites: Promise<unknown> = Promise.resolve();
export function currentOnboarding(): OnboardingState {
  return session.onboarding || {...NEW_ONBOARDING};
}
export async function saveOnboarding(state: OnboardingState): Promise<void> {
  const prior=currentOnboarding();
  // Never downgrade completion, even while the user is revisiting help.
  if (prior.status === "completed" || (terminal(prior) && state.status !== "completed")) return;
  session.onboarding=state;
  cacheOnboarding(state);
  if (!session.libraryDB) return;
  const run=onboardingWrites.catch(()=>{}).then(async()=>{
    const saved=await postGoJson<OnboardingState>("/api/onboarding",{...state},true);
    if(session.onboarding===state || saved.status==="completed") {
      session.onboarding=saved;cacheOnboarding(saved);
    }
  });
  onboardingWrites=run;
  await run;
}
export async function authenticate() {
  session = await postGoJson<GoSessionResponse>("/session", {});
  window.studioAccount = session.botId + "_" + session.userId;
  const local=readLocalOnboarding();
  if (!session.libraryDB) { session.onboarding=local;return; }
  const remote=session.onboarding || {...NEW_ONBOARDING};
  const pending=reconcileOnboarding(remote,local);
  if (pending) {
    // Migrate old local completion and retry a failed terminal write. Retain
    // local completion if the network fails rather than displaying the tour again.
    try { session.onboarding=await postGoJson<OnboardingState>("/api/onboarding",{...pending},true); }
    catch { session.onboarding=pending; }
  } else session.onboarding=remote;
  cacheOnboarding(session.onboarding);
}
export function postPayload(p: PublishPostInput) {
  const buttonRows = toApiButtonRows(p.buttonRows || []);
  return {
    chatId: p.channelId,
    channelTitle: cachedChannels.find(c => c.id === p.channelId)?.title || "",
    requestKey: p.requestKey,
    text: p.text,
    entities: p.entities,
    options: p.options,
    buttonRows,
    images: p.images.map(({ base64, spoiler }) => ({ base64, spoiler })),
  };
}
export async function consumeDraft(id?: string | null) {
  if (id) await httpApi.deleteDraft(id);
}
// Refresh only publication targets, without reloading or importing the library.
export async function fetchPublishChannels(): Promise<{ channels: StudioChannel[]; partial: boolean }> {
  // Never keep previously authorized recipients after a failed rights refresh.
  cachedChannels = [];
  const { chats, partial } = await postGoJson<{ chats: GoChatInfo[]; partial: boolean }>("/chats", {});
  const channels = mapGoChatsToChannels(chats);
  const titles = channels.map(c => c.title);
  for (const c of channels)
    if (titles.indexOf(c.title) !== titles.lastIndexOf(c.title)) c.title += " · " + c.id;
  cachedChannels = channels;
  return { channels, partial };
}

export const httpApi = {
  async bootstrap(): Promise<BootstrapResponse> {
    const { channels, partial } = await fetchPublishChannels();
    const botName = session.botName?.trim() || session.botUsername || "Бот";
    const cpUser = getChatPage()?.initDataUnsafe?.user;

    cachedUser = {
      id: session.userId,
      first_name: session.name || cpUser?.first_name || "Автор",
    };

    const local = usesLibraryDB() ? await libraryList() : null;
    const fallback = local ? null : loadLocalState();
    return {
      partial,
      bot: {
        id: session.botId,
        username: session.botUsername,
        first_name: botName,
      },
      channels,
      drafts: local?.draft ?? fallback!.drafts,
      posts: local?.post ?? fallback!.posts,
      templates: local?.template,
    };
  },

  async saveDraft(
    input: SaveDraftInput,
  ): Promise<{ ok: true; draft: StudioDraft }> {
    const local = loadLocalState();
    const id = input.id || `draft_${crypto.randomUUID()}`;
    const buttonRows = cloneButtonRows(input.buttonRows);
    const flatButtons = flattenButtonRows(buttonRows);
    const draft: StudioDraft = {
      id,
      userId: cachedUser.id,
      channelId: input.channelId,
      contentJson: input.contentJson,
      text: input.text,
      entities: input.entities,
      options: { ...input.options },
      button: flatButtons[0] ? { ...flatButtons[0] } : null,
      buttons: flatButtons,
      buttonRows,
      updatedAt: Date.now(),
      publicationAttempt: input.publicationAttempt,
    };
    if (usesLibraryDB()) {
      await libraryChange("draft", "save", id, draft);
      return {ok: true, draft};
    }
    const idx = local.drafts.findIndex((d) => d.id === id);
    if (idx >= 0) local.drafts[idx] = draft;
    else local.drafts.unshift(draft);
    saveLocalState(local, true);
    return { ok: true, draft };
  },

  async deleteDraft(draftId: string): Promise<{ ok: true; deleted: boolean }> {
    const local = loadLocalState();
    if (usesLibraryDB()) {
      await libraryChange("draft", "delete", draftId);
      return {ok: true, deleted: true};
    }
    const before = local.drafts.length;
    local.drafts = local.drafts.filter((d) => d.id !== draftId);
    saveLocalState(local);
    return { ok: true, deleted: local.drafts.length < before };
  },

  async publishPost(
    params: PublishPostInput,
  ): Promise<{ ok: true; post: PublishedPost }> {
    if (!cachedChannels.some(c => c.id === params.channelId))
      throw new Error("Выберите канал или группу.");
    const data = await postGoJson<{ messageId: number }>(
      "/api/posts",
      postPayload(params),
    );
    if (!data.messageId)
      throw new Error("Нет подтверждения от WB Chat. Проверьте чат.");
    const messageId = data.messageId;
    const local = loadLocalState();
    const channel = cachedChannels.find((c) => c.id === params.channelId);
    const buttonRows = cloneButtonRows(params.buttonRows);
    const flatButtons = flattenButtonRows(buttonRows);
    const post: PublishedPost = {
      id: `go_p_${params.requestKey}`,
      messageId,
      method: params.images.length > 1
        ? "sendMediaGroup"
        : params.images.length ? "sendPhoto" : "sendMessage",
      mediaCount: params.images.length,
      channelId: params.channelId,
      channelTitle: channel?.title || `Чат ${params.channelId}`,
      userId: cachedUser.id,
      authorName: cachedUser.first_name,
      text: params.text,
      entities: params.entities,
      options: { ...params.options },
      button: flatButtons[0] ? { ...flatButtons[0] } : null,
      buttons: flatButtons,
      buttonRows,
      requestKey: params.requestKey,
      publishedAt: Date.now(),
    };

    if (usesLibraryDB()) {
      // WB has already confirmed publication. A transient library error
      // must not turn a successful publication into a retry of the send.
      try {
        await libraryChange("post", "import", post.id, post);
      } catch {
        local.posts.unshift(post);
        saveLocalState(local);
      }
      if (params.draftId) {
        try { await httpApi.deleteDraft(params.draftId); } catch { /* keep draft on failed cleanup */ }
      }
      return {ok: true, post};
    }
    local.posts.unshift(post);
    if (local.posts.length > 50) local.posts.length = 50;
    if (params.draftId) {
      local.drafts = local.drafts.filter((d) => d.id !== params.draftId);
    }
    saveLocalState(local);

    return { ok: true, post };
  },
};
