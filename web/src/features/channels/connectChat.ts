import { postGoJson } from "../../shared/api/httpApi";
import { withRequestDeadline } from "../../shared/api/requestDeadline";
import { getChatPage } from "../../shared/wb-chat/chatPage";

export type ConnectKind = "channel" | "supergroup";
export type ConnectionReceipt = { pending: false; chatId: number; alreadyConnected: boolean };

export async function requestChatConnection(kind: ConnectKind, signal?: AbortSignal): Promise<number | null> {
  const bridge = getChatPage();
  if (typeof bridge?.requestChat !== "function") throw new Error("Нативный выбор недоступен");
  const { id, requestId } = await postGoJson<{ id: string; requestId: number }>("/api/connect-chat", { connectType: kind });
  if (signal?.aborted) return null;
  if (!id || !requestId) throw new Error("Не удалось подготовить выбор чата");
  return new Promise<number | null>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
    function finish(ok: boolean) { cleanup(); resolve(ok ? requestId : null); }
    function cancel() { finish(false); }
    timer = setTimeout(cancel, 120000);
    signal?.addEventListener("abort", cancel, { once: true });
    try { bridge.requestChat!(id, finish); }
    catch (err) { cleanup(); reject(err); }
  });
}

// A true native callback says the user selected something, not which chat.
// Use the matching event from the bot to distinguish a repeat from a new chat.
export async function waitForConnectionReceipt(requestId: number, parent: AbortSignal): Promise<ConnectionReceipt | null> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  parent.addEventListener("abort", cancel, { once: true });
  try {
    if (parent.aborted) return null;
    return await withRequestDeadline(async signal => {
      for (const delay of [0, 250, 500, 1000, 1500, 2000, 2500]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (signal.aborted) return null;
        try {
          const receipt = await postGoJson<ConnectionReceipt | { pending: true }>("/api/connect-status", { requestId }, false, signal);
          if (!receipt.pending && receipt.chatId) return receipt;
        } catch { if (signal.aborted) return null; }
      }
      return null;
    }, controller, 8000, "Выбор ещё не поступил в Студию.", "Выбор отменён.");
  } catch { return null; }
  finally { parent.removeEventListener("abort", cancel); }
}

export function alreadyConnectedMessage(kind: ConnectKind): string {
  return kind === "channel" ? "Бот уже подключён к этому каналу." : "Бот уже подключён к этой группе.";
}
