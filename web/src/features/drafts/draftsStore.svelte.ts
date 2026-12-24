import { httpApi } from "../../shared/api/httpApi";
import type { SaveDraftInput } from "../../shared/api/types";
import type { PublishedPost, StudioDraft } from "../../shared/types/studio";

export class DraftsStore {
  items = $state<StudioDraft[]>([]);
  posts = $state<PublishedPost[]>([]);
  lastPublished = $state<PublishedPost[]>([]);

  setInitial(drafts: StudioDraft[], posts: PublishedPost[]): void {
    this.items = drafts || [];
    this.posts = posts || [];
  }

  upsert(draft: StudioDraft): void {
    const idx = this.items.findIndex((d) => d.id === draft.id);
    if (idx >= 0) {
      this.items = this.items.map((d, i) => (i === idx ? draft : d));
    } else {
      this.items = [draft, ...this.items];
    }
  }

  async save(input: SaveDraftInput): Promise<StudioDraft> {
    const res = await httpApi.saveDraft(input);
    this.upsert(res.draft);
    return res.draft;
  }

  async remove(id: string): Promise<void> {
    await httpApi.deleteDraft(id);
    this.items = this.items.filter((d) => d.id !== id);
  }

  recordPublished(posts: PublishedPost[], consumedDraftId: string | null): void {
    if (!posts.length) return;
    this.posts = [...posts, ...this.posts];
    this.lastPublished = posts;
    if (consumedDraftId) {
      this.items = this.items.filter((d) => d.id !== consumedDraftId);
    }
  }
}
