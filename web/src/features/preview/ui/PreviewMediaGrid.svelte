<script lang="ts">
  import type { AttachedImage } from "../../../shared/types/studio";
  import { reorderImages } from "../../../shared/lib/imageReorder";

  let { images = [], onMoveImage }: {
    images: AttachedImage[];
    onMoveImage: (sourceId: string, targetId: string) => void;
  } = $props();

  let revealedPhotos = $state<Record<string, boolean>>({});

  function toggleSpoiler(img: AttachedImage) {
    if (img.spoiler) {
      revealedPhotos = { ...revealedPhotos, [img.id]: !revealedPhotos[img.id] };
    }
  }

  const gridClass = $derived(
    images.length === 1
      ? "g-1"
      : images.length === 2
        ? "g-2"
        : images.length === 3
          ? "g-3"
          : images.length === 4
            ? "g-4"
            : "g-many",
  );
</script>

{#if images.length > 0}
  <div class={`pv-media ${gridClass}`} {@attach (node) => reorderImages(node, onMoveImage)}>
    {#each images as img, idx (img.id)}
      <div
        class={["pv-tile", img.spoiler && !revealedPhotos[img.id] && "blurred"]}
        data-image-id={img.id}
        role="button"
        tabindex={images.length > 1 || img.spoiler ? 0 : -1}
        aria-label={`Фото ${idx + 1} из ${images.length}: ${img.name}`}
        onclick={() => toggleSpoiler(img)}
        onkeydown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggleSpoiler(img);
          }
        }}
      >
        <img src={img.dataUrl} alt={img.name} draggable="false" />
        {#if img.spoiler && !revealedPhotos[img.id]}
          <div class="pv-spoiler-cover">
            <span>Спойлер</span>
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .pv-media {
    margin: 2px -4px 8px;
    display: grid;
    gap: 3px;
    border-radius: 12px;
    overflow: hidden;
  }

  .pv-media.g-1 {
    grid-template-columns: 1fr;
  }

  .pv-media.g-2,
  .pv-media.g-4,
  .pv-media.g-3 {
    grid-template-columns: repeat(2, 1fr);
  }

  .pv-media.g-3 .pv-tile:first-child {
    grid-column: 1 / -1;
    aspect-ratio: 16 / 9;
  }

  .pv-media.g-many {
    grid-template-columns: repeat(3, 1fr);
  }

  .pv-tile {
    position: relative;
    overflow: hidden;
    background: rgba(128, 128, 150, 0.15);
  }

  .pv-media.g-1 .pv-tile {
    max-height: 310px;
  }

  .pv-media:not(.g-1) .pv-tile {
    aspect-ratio: 1 / 1;
  }

  .pv-tile img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: filter 0.25s ease;
  }

  .pv-tile.blurred {
    cursor: pointer;
  }

  .pv-tile.blurred img {
    filter: blur(22px) brightness(0.7);
    transform: scale(1.08);
  }

  .pv-spoiler-cover {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }

  .pv-spoiler-cover span {
    background: rgba(18, 14, 30, 0.65);
    color: #fff;
    padding: 5px 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 650;
    backdrop-filter: blur(6px);
  }
</style>
