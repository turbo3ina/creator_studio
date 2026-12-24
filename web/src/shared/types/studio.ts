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

export type PostButtonMode = "url" | "copy_text";
export type PostButtonStyle = "primary" | "success" | "danger" | "";

export interface PostButton {
  id: string;
  text: string;
  mode: PostButtonMode;
  url?: string;
  copyText?: string;
  style?: PostButtonStyle;
}

export interface PostButtonRow {
  id: string;
  items: PostButton[];
}

export type LegacyOrCurrentButton =
  | PostButton
  | {
      id?: string;
      text: string;
      mode?: PostButtonMode;
      url?: string;
      copyText?: string;
      copy_text?: { text: string };
      style?: PostButtonStyle;
    };

export type StoredButtonRow = PostButtonRow | LegacyOrCurrentButton[];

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
  button?: LegacyOrCurrentButton | null;
  buttons?: PostButton[];
  buttonRows?: StoredButtonRow[];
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
  button?: LegacyOrCurrentButton | null;
  buttons?: PostButton[];
  buttonRows?: StoredButtonRow[];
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
