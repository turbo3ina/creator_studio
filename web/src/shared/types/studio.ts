export type WbEntityType =
  | "bold"
  | "italic"
  | "underline"
  | "strikethrough"
  | "spoiler"
  | "code"
  | "pre"
  | "blockquote"
  | "expandable_blockquote"
  | "text_link";

export interface WbMessageEntity {
  type: WbEntityType;
  offset: number;
  length: number;
  url?: string;
  language?: string;
}

export interface StudioChannel {
  id: number;
  title: string;
  type: string;
}

export interface StudioUser {
  id: number;
  first_name: string;
}

export interface StudioBot {
  id: number;
  username?: string;
  first_name: string;
}

export interface PostOptions {
  disable_notification: boolean;
  protect_content: boolean;
  disable_web_page_preview: boolean;
}

export interface PostButton {
  text: string;
  url: string;
  style?: "primary" | "success" | "danger" | "";
}

export interface AttachedImage {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  base64: string;
  size: number;
  spoiler: boolean;
}

export interface PublicationAttempt {
  key: string;
  channelId: number;
  due: number;
  mediaCount: number;
}

export interface StudioDraft {
  id: string;
  userId: number;
  channelId: number | null;
  title?: string;
  markup?: string;
  contentJson?: Record<string, unknown> | null;
  text?: string;
  entities?: WbMessageEntity[];
  options: PostOptions;
  button: PostButton | null;
  updatedAt: number;
  publicationAttempt?: PublicationAttempt | null;
}

export interface PublishedPost {
  id: string;
  messageId: number;
  method?: string;
  mediaCount?: number;
  channelId: number;
  channelTitle: string;
  userId: number;
  authorName?: string;
  text: string;
  entities: WbMessageEntity[];
  options: PostOptions;
  button: PostButton | null;
  requestKey?: string;
  publishedAt: number;
}

export interface BootstrapResponse {
  partial?: boolean;
  bot: StudioBot;
  channels: StudioChannel[];
  drafts: StudioDraft[];
  posts: PublishedPost[];
  templates?: import("../../features/templates/templatesStore").PostTemplate[];
}
