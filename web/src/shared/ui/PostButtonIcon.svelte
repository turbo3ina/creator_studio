<script lang="ts">
  import Copy from "@lucide/svelte/icons/copy";
  import Check from "@lucide/svelte/icons/check";
  import type { PostButtonMode } from "../types/studio";

  let {
    mode = "url",
    copied = false,
  }: {
    mode: PostButtonMode;
    copied?: boolean;
  } = $props();
</script>

{#if mode === "copy_text"}
  {#if copied}
    <Check size={13} strokeWidth={2.2} class="wb-post-btn-ico" aria-hidden="true" />
  {:else}
    <Copy size={13} strokeWidth={1.8} class="wb-post-btn-ico" aria-hidden="true" />
  {/if}
{:else}
  <svg
    class="wb-post-btn-ico"
    viewBox="0 0 16 16"
    fill="none"
    width="13"
    height="13"
    aria-hidden="true"
  >
    <path
      d="M5 11L11 5M6.5 5H11V9.5"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
{/if}
