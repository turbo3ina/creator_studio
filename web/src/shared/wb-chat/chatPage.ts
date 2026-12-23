export interface ChatPageBridge {
  initData: string;
  initDataUnsafe: {
    user?: { id: string | number; first_name?: string; username?: string };
    query_id?: string;
    start_param?: string;
  };
  colorScheme: "light" | "dark";
  themeParams: Record<string, string>;
  ready: () => void;
  expand: () => void;
  close: () => void;
  requestChat?: (id: string, callback: (ok: boolean) => void) => void;
  openChatLink?: (url: string) => void;
  enableClosingConfirmation: () => void;
  disableClosingConfirmation: () => void;
  showAlert: (message: string, cb?: () => void) => void;
  showConfirm: (message: string, cb?: (ok: boolean) => void) => void;
  onEvent: (name: string, cb: (...args: unknown[]) => void) => void;
  offEvent: (name: string, cb: (...args: unknown[]) => void) => void;
  MainButton: {
    setParams: (params: {
      text?: string;
      is_visible?: boolean;
      is_active?: boolean;
      is_progress_visible?: boolean;
    }) => unknown;
    show: () => unknown;
    hide: () => unknown;
    onClick: (cb: () => void) => unknown;
    offClick: (cb: () => void) => unknown;
  };
  BackButton: {
    show: () => unknown;
    hide: () => unknown;
    onClick: (cb: () => void) => unknown;
    offClick: (cb: () => void) => unknown;
  };
  HapticFeedback: {
    impactOccurred: (
      style: "light" | "medium" | "heavy" | "rigid" | "soft",
    ) => unknown;
    notificationOccurred: (type: "error" | "success" | "warning") => unknown;
    selectionChanged: () => unknown;
  };
}

declare global {
  interface Window {
    studioAccount?: string;
    ChatPage?: ChatPageBridge;
    demo?: boolean;
  }
}

export function getChatPage(): ChatPageBridge | null {
  return typeof window !== "undefined" && window.ChatPage
    ? window.ChatPage
    : null;
}

export function isServerDemoMode(): boolean {
  return Boolean(typeof window !== "undefined" && window.demo);
}

export function hasHostBridge(): boolean {
  const cp = getChatPage();
  return Boolean(cp && cp.initData);
}

export function safeCall(fn: (cp: ChatPageBridge) => void): void {
  const cp = getChatPage();
  if (!cp) return;
  try {
    fn(cp);
  } catch (err) {
    console.debug("[ChatPage]", err);
  }
}
