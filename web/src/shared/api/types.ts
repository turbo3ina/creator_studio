import type {
  AttachedImage,
  PostButtonRow,
  PostOptions,
  PublicationAttempt,
  WbMessageEntity,
} from "../types/studio";

export interface SaveDraftInput {
  id?: string | null;
  channelId: number | null;
  contentJson: Record<string, unknown> | null;
  text: string;
  entities: WbMessageEntity[];
  options: PostOptions;
  buttonRows: PostButtonRow[];
  publicationAttempt?: PublicationAttempt | null;
}

export interface PublishPostInput {
  channelId: number;
  text: string;
  entities: WbMessageEntity[];
  options: PostOptions;
  buttonRows: PostButtonRow[];
  images: AttachedImage[];
  draftId?: string | null;
  requestKey: string;
}
