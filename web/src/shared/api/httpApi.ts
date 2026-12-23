import { getChatPage } from "../wb-chat/chatPage";
import { MAX_TEXT_UTF16, renderEntitiesToHtml } from "../wb-chat/serializer";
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
  StudioApiClient,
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
  canSend: boolean;
  userId: number;
  botId: number;
  botUsername?: string;
  canCorrect: boolean;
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
): Promise<T> {
  const launch = getChatPage()?.initData || "";
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ launch, ...payload }),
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
  return (chats || []).map((chat) => ({
    id: chat.id,
    title: chat.title || `Чат ${chat.id}`,
    type: chat.type || "supergroup",
    botCanPost: true,
    userCanPost: true,
    canPublish: true,
    userRole: "member",
    reason: null,
  }));
}

let sentOnce = false;
export async function authenticate() {
  session = await postGoJson<GoSessionResponse>("/session", {});
  window.studioAccount = session.botId + "_" + session.userId;
}
export function postPayload(p: PublishPostInput) {
  return {
    chatId: p.channelId,
    requestKey: p.requestKey,
    text: p.text,
    entities: p.entities,
    options: p.options,
    button: p.button,
    images: p.images.map(({ base64, spoiler }) => ({ base64, spoiler })),
  };
}
export async function consumeDraft(id?: string | null) {
  if (id) await httpApi.deleteDraft(id);
}
export const httpApi: StudioApiClient = {
  kind: "http",

  async bootstrap(): Promise<BootstrapResponse> {
    const { chats, partial } = await postGoJson<{
      chats: GoChatInfo[];
      partial: boolean;
    }>("/chats", {});
    if (session.canSend && !sentOnce)
      chats.push({ id: 0, title: "Личный чат с ботом", type: "personal" });
    const titles = chats.map((c) => c.title);
    for (const c of chats)
      if (titles.indexOf(c.title) !== titles.lastIndexOf(c.title))
        c.title += " · " + c.id;
    const cpUser = getChatPage()?.initDataUnsafe?.user;

    cachedUser = {
      id: session.userId,
      first_name: session.name || cpUser?.first_name || "Автор",
      username: cpUser?.username,
    };
    cachedChannels = mapGoChatsToChannels(chats);

    const local = loadLocalState();
    return {
      ok: true,
      mode: "live",
      partial,
      bot: {
        id: session.botId,
        username: session.botUsername,
        first_name: "WB Studio",
        pages_granted: true,
      },
      user: cachedUser,
      limits: { maxTextUtf16: MAX_TEXT_UTF16 },
      channels: cachedChannels,
      drafts: local.drafts,
      posts: local.posts,
    };
  },

  async saveDraft(
    input: SaveDraftInput,
  ): Promise<{ ok: true; draft: StudioDraft }> {
    const local = loadLocalState();
    const id = input.id || `draft_${Date.now().toString(36)}`;
    const draft: StudioDraft = {
      id,
      userId: cachedUser.id,
      channelId: input.channelId,
      contentJson: input.contentJson,
      text: input.text,
      entities: input.entities,
      options: { ...input.options },
      button: input.button ? { ...input.button } : null,
      updatedAt: Date.now(),
    };
    const idx = local.drafts.findIndex((d) => d.id === id);
    if (idx >= 0) local.drafts[idx] = draft;
    else local.drafts.unshift(draft);
    saveLocalState(local, true);
    return { ok: true, draft };
  },

  async deleteDraft(draftId: string): Promise<{ ok: true; deleted: boolean }> {
    const local = loadLocalState();
    const before = local.drafts.length;
    local.drafts = local.drafts.filter((d) => d.id !== draftId);
    saveLocalState(local);
    return { ok: true, deleted: local.drafts.length < before };
  },

  async publishPost(
    params: PublishPostInput,
  ): Promise<{ ok: true; post: PublishedPost }> {
    const personal = params.channelId === 0;
    let messageId = 0;
    if (personal) {
      if (sentOnce) throw new Error("Сообщение уже отправлено");
      await postGoJson("/send", {
        text: params.text,
        entities: params.entities,
      });
      sentOnce = true;
    } else {
      const data = await postGoJson<{ messageId: number }>(
        "/api/posts",
        postPayload(params),
      );
      if (!data.messageId)
        throw new Error("Нет подтверждения от WB Chat. Проверьте чат.");
      messageId = data.messageId;
    }
    const local = loadLocalState();
    const channel = cachedChannels.find((c) => c.id === params.channelId);
    const post: PublishedPost = {
      id: `go_p_${Date.now().toString(36)}`,
      messageId,
      method: personal
        ? "answerWebAppQuery"
        : params.images.length > 1
          ? "sendMediaGroup"
          : params.images.length
            ? "sendPhoto"
            : "sendMessage",
      mediaCount: params.images.length,
      channelId: params.channelId,
      channelTitle: channel?.title || `Чат ${params.channelId}`,
      channelUsername: channel?.username || null,
      signMessages: Boolean(channel?.sign_messages),
      userId: cachedUser.id,
      authorName: [cachedUser.first_name, cachedUser.last_name]
        .filter(Boolean)
        .join(" "),
      text: params.text,
      entities: params.entities,
      previewHtml: renderEntitiesToHtml(params.text, params.entities),
      options: { ...params.options },
      button: params.button ? { ...params.button } : null,
      requestKey: params.requestKey,
      publishedAt: Date.now(),
    };

    local.posts.unshift(post);
    if (local.posts.length > 50) local.posts.length = 50;
    if (params.draftId) {
      local.drafts = local.drafts.filter((d) => d.id !== params.draftId);
    }
    saveLocalState(local);

    return { ok: true, post };
  },
};
