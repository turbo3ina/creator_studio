<script lang="ts">
  import { getInitials } from "../../../shared/lib/format";

  export type PreviewThemeMode = "auto" | "light" | "dark";

  let {
    channelTitle = "Ваш канал",
    memberCount = 0,
    theme = $bindable<PreviewThemeMode>("auto"),
  }: {
    channelTitle: string;
    memberCount?: number;
    theme: PreviewThemeMode;
  } = $props();
</script>

<div class="pv-topbar">
  <div class="pv-ch-info">
    <div class="pv-avatar">{getInitials(channelTitle)}</div>
    <div class="pv-ch-meta">
      <div class="pv-ch-name">{channelTitle}</div>
      <div class="pv-ch-sub">
        {memberCount
          ? `${memberCount.toLocaleString("ru-RU")} подп.`
          : "Предпросмотр"}
      </div>
    </div>
  </div>

  <div class="pv-theme-seg" role="group" aria-label="Тема предпросмотра">
    <button
      type="button"
      class={theme === "auto" ? "active" : ""}
      onclick={() => (theme = "auto")}
      title="Как в мессенджере"
    >
      Авто
    </button>
    <button
      type="button"
      class={theme === "light" ? "active" : ""}
      onclick={() => (theme = "light")}
      title="Светлая тема"
    >
      ☀
    </button>
    <button
      type="button"
      class={theme === "dark" ? "active" : ""}
      onclick={() => (theme = "dark")}
      title="Тёмная тема"
    >
      ☾
    </button>
  </div>
</div>

<style>
  .pv-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 11px;
    background: var(--pv-top);
    border-bottom: 1px solid var(--pv-border);
  }

  .pv-ch-info {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .pv-avatar {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    flex-shrink: 0;
    background: color-mix(in srgb, var(--pv-text) 12%, transparent);
    color: var(--pv-text);
    font-weight: 650;
    font-size: 11px;
    display: grid;
    place-items: center;
  }

  .pv-ch-meta {
    min-width: 0;
  }

  .pv-ch-name {
    font-weight: 650;
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pv-ch-sub {
    font-size: 11px;
    color: var(--pv-muted);
  }

  .pv-theme-seg {
    display: inline-flex;
    background: color-mix(in srgb, var(--pv-text) 7%, transparent);
    padding: 2px;
    border-radius: 8px;
    gap: 2px;
    flex-shrink: 0;
  }

  .pv-theme-seg button {
    border: 0;
    background: transparent;
    color: var(--pv-muted);
    padding: 3px 7px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .pv-theme-seg button.active {
    background: var(--pv-bubble);
    color: var(--pv-text);
  }
</style>
