import { safeCall } from "../../shared/wb-chat/chatPage";
import type {
  StudioBot,
  StudioChannel,
  StudioUser,
} from "../../shared/types/studio";

export class ChannelsStore {
  loading = $state(false);
  authError = $state("");
  bot = $state<StudioBot | null>(null);
  user = $state<StudioUser | null>(null);
  items = $state<StudioChannel[]>([]);
  selectedId = $state<number | null>(null);

  constructor(initialLoading: boolean) {
    this.loading = initialLoading;
  }

  readonly selected = $derived(
    this.items.find((c) => c.id === this.selectedId) || null,
  );

  applyBootstrap(data: {
    bot: StudioBot;
    user: StudioUser;
    channels: StudioChannel[];
  }): void {
    this.bot = data.bot;
    this.user = data.user;
    this.applyChannels(data.channels);
  }

  applyChannels(channels: StudioChannel[]): void {
    this.items = channels || [];
    if (!this.items.some((c) => c.id === this.selectedId)) {
      this.selectedId = null;
    }
  }

  select(id: number): void {
    this.selectedId = id;
    safeCall((cp) => cp.HapticFeedback.selectionChanged());
  }

  selectIfExists(id: number | null): void {
    this.selectedId = this.items.some((c) => c.id === id) ? id : null;
  }
}
