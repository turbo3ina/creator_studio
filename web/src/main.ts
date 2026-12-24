import { mount } from "svelte";
import "./shared/styles/theme.css";
import { authenticate } from "./shared/api/httpApi";
import { getChatPage } from "./shared/wb-chat/chatPage";
import { installIOSViewport } from "./shared/wb-chat/iosViewport";

async function start(target: HTMLElement) {
  target.textContent = "Подключение к WB Chat…";
  try {
    const bridge = getChatPage();
    bridge?.ready();
    if (!bridge?.initData) throw new Error("Откройте Студию через WB Chat.");
    await authenticate();
    const { default: App } = await import("./app/App.svelte");
    target.replaceChildren();
    installIOSViewport();
    mount(App, { target });
  } catch (e) {
    target.textContent =
      (e instanceof Error ? e.message : "Не удалось подключиться.") + " ";
    const retry = document.createElement("button");
    retry.textContent = "Повторить";
    retry.onclick = () => location.reload();
    target.append(retry);
  }
}
void start(document.getElementById("app")!);
