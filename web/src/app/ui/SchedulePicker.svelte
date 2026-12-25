<script lang="ts">
  import { MOBILE_QUERY, matchesMobileViewport } from "../../shared/wb-chat/viewport";
  import ScheduleWheel from "./ScheduleWheel.svelte";
  import ScheduleWebPicker from "./ScheduleWebPicker.svelte";

  let {
    when = $bindable(""),
    colorScheme,
  }: {
    when: string;
    colorScheme?: "light" | "dark";
  } = $props();

  let isMobile = $state(matchesMobileViewport());

  $effect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(MOBILE_QUERY);
    isMobile = mq.matches;
    const onChange = (ev: MediaQueryListEvent) => {
      isMobile = ev.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  });
</script>

{#if isMobile}
  <ScheduleWheel bind:when />
{:else}
  <ScheduleWebPicker bind:when {colorScheme} />
{/if}
