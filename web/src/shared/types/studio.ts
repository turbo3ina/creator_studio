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
  username?: string;
  type: string;
  sign_messages?: boolean;
  member_count?: number;
  botCanPost: boolean;
  userCanPost: boolean;
  canPublish: boolean;
  userRole: string;
  reason: string | null;
}

export interface StudioUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

export interface StudioBot {
  id: number;
  username?: string;
  first_name: string;
  pages_granted?: boolean;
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
}

export interface PublishedPost {
  id: string;
  messageId: number;
  method?: string;
  mediaCount?: number;
  channelId: number;
  channelTitle: string;
  channelUsername?: string | null;
  signMessages?: boolean;
  userId: number;
  authorName?: string;
  text: string;
  entities: WbMessageEntity[];
  previewHtml?: string;
  options: PostOptions;
  button: PostButton | null;
  requestKey?: string;
  publishedAt: number;
}

export interface BootstrapResponse {
  ok: true;
  partial?: boolean;
  mode: "demo" | "live";
  bot: StudioBot;
  user: StudioUser;
  limits: { maxTextUtf16: number };
  channels: StudioChannel[];
  drafts: StudioDraft[];
  posts: PublishedPost[];
  templates?: import("../../features/templates/templatesStore").PostTemplate[];
}
