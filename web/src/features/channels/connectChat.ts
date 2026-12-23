import { postGoJson } from "../../shared/api/httpApi";
import { getChatPage } from "../../shared/wb-chat/chatPage";
import type { StudioChannel } from "../../shared/types/studio";

export type ConnectKind = "channel" | "supergroup";

export async function requestChatConnection(kind: ConnectKind, signal?: AbortSignal): Promise<boolean> {
  const bridge = getChatPage();
  if (typeof bridge?.requestChat !== "function") throw new Error("Нативный выбор недоступен");
  const { id } = await postGoJson<{ id: string }>("/api/connect-chat", { connectType: kind });
  if (signal?.aborted) return false;
  if (!id) throw new Error("Не удалось подготовить выбор чата");
  return new Promise<boolean>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
    function finish(ok: boolean) { cleanup(); resolve(ok); }
    function cancel() { finish(false); }
    timer = setTimeout(cancel, 120000);
    signal?.addEventListener("abort", cancel, { once: true });
    try { bridge.requestChat!(id, finish); }
    catch (err) { cleanup(); reject(err); }
  });
}

export async function waitForConnectedChat(
  kind: ConnectKind,
  previous: ReadonlySet<number>,
  refresh: () => Promise<StudioChannel[]>,
  active: () => boolean,
): Promise<boolean> {
  for (const delay of [0, 1000, 2000, 4000, 6000, 8000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (!active()) return false;
    try {
      const latest = await refresh();
      if (!active()) return false;
      if (latest.some(c => c.canPublish && !previous.has(c.id) &&
        (kind === "channel" ? c.type === "channel" : ["group", "supergroup"].includes(c.type)))) return true;
    } catch { /* transient rights/network check: retry */ }
  }
  return false;
}
