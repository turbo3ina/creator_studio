import type {
  AttachedImage,
  BootstrapResponse,
  PostButton,
  PostOptions,
  PublishedPost,
  StudioDraft,
  WbMessageEntity,
} from "../types/studio";

export interface SaveDraftInput {
  id?: string | null;
  channelId: number | null;
  contentJson: Record<string, unknown> | null;
  text: string;
  entities: WbMessageEntity[];
  options: PostOptions;
  button: PostButton | null;
}

export interface PublishPostInput {
  channelId: number;
  text: string;
  entities: WbMessageEntity[];
  options: PostOptions;
  button: PostButton | null;
  images: AttachedImage[];
  draftId?: string | null;
  requestKey: string;
}

export interface StudioApiClient {
  readonly kind: "http";
  bootstrap(): Promise<BootstrapResponse>;
  saveDraft(draft: SaveDraftInput): Promise<{ ok: true; draft: StudioDraft }>;
  deleteDraft(draftId: string): Promise<{ ok: true; deleted: boolean }>;
  publishPost(
    params: PublishPostInput,
  ): Promise<{ ok: true; post: PublishedPost }>;
}
