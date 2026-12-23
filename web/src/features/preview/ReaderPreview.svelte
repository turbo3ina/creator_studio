<script lang="ts">
  import type {
    AttachedImage,
    PostButton,
    PostOptions,
    StudioChannel,
    StudioUser,
    WbMessageEntity,
  } from "../../shared/types/studio";
  import PreviewTopbar, {
    type PreviewThemeMode,
  } from "./ui/PreviewTopbar.svelte";
  import PreviewPostBubble from "./ui/PreviewPostBubble.svelte";

  let {
    channel = null,
    user = null,
    text = "",
    entities = [],
    images = [],
    onMoveImage,
    options,
    button = null,
    hostColorScheme = "light",
  }: {
    channel: StudioChannel | null;
    user: StudioUser | null;
    text: string;
    entities: WbMessageEntity[];
    images: AttachedImage[];
    onMoveImage: (sourceId: string, targetId: string) => void;
    options: PostOptions;
    button: PostButton | null;
    hostColorScheme: "light" | "dark";
  } = $props();

  let previewTheme = $state<PreviewThemeMode>("auto");

  const effectiveScheme = $derived(
    previewTheme === "auto" ? hostColorScheme : previewTheme,
  );
  const channelTitle = $derived(channel?.title || "Ваш канал");
  const authorSignature = $derived(
    channel?.sign_messages && user
      ? [user.first_name, user.last_name].filter(Boolean).join(" ")
      : "",
  );
</script>

<div class="preview-frame" data-scheme={effectiveScheme}>
  <PreviewTopbar
    {channelTitle}
    memberCount={channel?.member_count}
    bind:theme={previewTheme}
  />

  <div class="pv-canvas">
    <div class="pv-date-pill">Сегодня</div>

    <PreviewPostBubble
      {channelTitle}
      {authorSignature}
      {text}
      {entities}
      {images}
      {onMoveImage}
      {options}
      {button}
    />
  </div>
</div>

<style>
  .preview-frame {
    --pv-bg: #eeedf2;
    --pv-bubble: #ffffff;
    --pv-top: #f7f6fa;
    --pv-border: rgba(24, 20, 38, 0.08);
    --pv-text: #181620;
    --pv-muted: #7b768c;
    --pv-accent: var(--wb-accent);
    --pv-link: #7c3aed;

    flex: 1;
    display: flex;
    flex-direction: column;
    border-radius: var(--wb-radius-lg);
    overflow: hidden;
    border: 1px solid var(--wb-sep);
    color: var(--pv-text);
  }

  .preview-frame[data-scheme="dark"] {
    --pv-bg: #141219;
    --pv-bubble: #211e2a;
    --pv-top: #1b1923;
    --pv-border: rgba(255, 255, 255, 0.07);
    --pv-text: #f0edf6;
    --pv-muted: #8d869e;
    --pv-link: #c084fc;
  }

  .pv-canvas {
    flex: 1;
    padding: 14px 12px 20px;
    min-height: 280px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    background-color: var(--pv-bg);
  }

  .pv-date-pill {
    align-self: center;
    font-size: 11px;
    font-weight: 550;
    padding: 3px 10px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--pv-text) 8%, transparent);
    color: var(--pv-muted);
  }
</style>
