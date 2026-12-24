import type {
  AttachedImage,
  PostButton,
  PostOptions,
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
