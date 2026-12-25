<script lang="ts">
  let { message = "" }: { message: string } = $props();
</script>

{#if message}
  <div class="toast" role="status" aria-live="polite">{message}</div>
{/if}

<style>
  .toast {
    position: fixed;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    background: rgba(24, 20, 36, 0.94);
    color: #fff;
    padding: 9px 15px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 550;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
    backdrop-filter: blur(8px);
    z-index: 90;
    pointer-events: none;
    max-width: 92vw;
    text-align: center;
  }
</style>
