import { safeCall } from "../../shared/wb-chat/chatPage";
import type {
  StudioBot,
  StudioChannel,
} from "../../shared/types/studio";

export class ChannelsStore {
  loading = $state(false);
  authError = $state("");
  partial = $state(false);
  bot = $state<StudioBot | null>(null);
  items = $state<StudioChannel[]>([]);
  selectedId = $state<number | null>(null);
  private verified = $state<StudioChannel[]>([]);

  private cacheKey(): string | null {
    const account = globalThis.window?.studioAccount;
    return account ? "studio_channels_v1_" + account : null;
  }

  restoreCache(): void {
    const key = this.cacheKey();
    if (!key) return;
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(raw)) this.items = raw.filter(c =>
        c && Number.isSafeInteger(c.id) && c.id !== 0 &&
        typeof c.title === "string" && ["channel", "group", "supergroup"].includes(c.type));
      this.partial = this.items.length > 0;
    } catch { /* Cache is optional. */ }
  }

  readonly verifiedSelected = $derived(
    this.verified.find(c => c.id === this.selectedId) || null,
  );

  refreshFailed(): void {
    this.verified = [];
    this.partial = true;
  }

  constructor(initialLoading: boolean) {
    this.loading = initialLoading;
  }

  readonly selected = $derived(
    this.items.find((c) => c.id === this.selectedId) || null,
  );

  applyBootstrap(data: {
    bot: StudioBot;
    channels: StudioChannel[];
    partial?: boolean;
  }): void {
    this.bot = data.bot;
    this.applyChannels(data.channels, data.partial);
  }

  applyChannels(channels: StudioChannel[], partial = false): void {
    const next = channels || [];
    // Preserve the rendered list when IDs, titles and kinds did not change.
    const same = this.items.length === next.length && this.items.every((c, i) =>
      c.id === next[i].id && c.title === next[i].title && c.type === next[i].type);
    if (!same) this.items = next;
    this.verified = next;
    this.partial = partial;
    const key = this.cacheKey();
    if (key) try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* optional */ }
    // An unchecked ID stays selected only as a preference, not as an available recipient.
    if (!partial && !this.items.some((c) => c.id === this.selectedId)) {
      this.selectedId = null;
    }
  }

  select(id: number): void {
    this.selectedId = id;
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
  }

  selectIfExists(id: number | null): void {
    this.selectedId = this.partial || this.items.some((c) => c.id === id) ? id : null;
  }
}
