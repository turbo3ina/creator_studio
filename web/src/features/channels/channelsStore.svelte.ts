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
  selectedIds = $state<number[]>([]);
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

  readonly verifiedSelectedItems = $derived(
    this.selectedIds
      .map(id => this.verified.find(c => c.id === id))
      .filter((c): c is StudioChannel => Boolean(c)),
  );

  refreshFailed(): void {
    this.verified = [];
    this.partial = true;
  }

  constructor(initialLoading: boolean) {
    this.loading = initialLoading;
  }

  readonly selectedItems = $derived(
    this.selectedIds
      .map((id) => this.items.find((c) => c.id === id))
      .filter((c): c is StudioChannel => Boolean(c)),
  );

  // The raw preference order: a primary recipient may temporarily point at a
  // chat missing from a partial list until a full refresh resolves it.
  readonly selectedId = $derived(this.selectedIds[0] ?? null);
  readonly selected = $derived(this.selectedItems[0] ?? null);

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
    // Unchecked IDs stay selected only as a preference, not as available
    // recipients: a full list drops vanished selections, a partial one
    // keeps them until the list is confirmed.
    if (!partial) {
      this.selectedIds = this.selectedIds.filter((id) =>
        this.items.some((c) => c.id === id));
    }
  }

  isSelected(id: number): boolean {
    return this.selectedIds.includes(id);
  }

  toggle(id: number): void {
    this.selectedIds = this.isSelected(id)
      ? this.selectedIds.filter((sid) => sid !== id)
      : [...this.selectedIds, id];
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
  }

  // Replaces the whole selection with one chat: opening a draft or a saved
  // post targets a single recipient.
  selectIfExists(id: number | null): void {
    this.selectedIds =
      id && (this.partial || this.items.some((c) => c.id === id)) ? [id] : [];
  }
}
