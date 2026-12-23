<script lang="ts">
  import type { AttachedImage, PostButton } from "../../../shared/types/studio";
  import { moveAttachedImage, reorderImages } from "../../../shared/lib/imageReorder";

  let {
    images = $bindable<AttachedImage[]>([]),
    button = null,
    onDirty,
  }: {
    images: AttachedImage[];
    button: PostButton | null;
    onDirty: () => void;
  } = $props();

  function removeImage(id: string) {
    images = images.filter((x) => x.id !== id);
    onDirty();
  }

  function toggleImageSpoiler(id: string) {
    images = images.map((x) =>
      x.id === id ? { ...x, spoiler: !x.spoiler } : x,
    );
    onDirty();
  }

  function moveImage(sourceId: string, targetId: string) {
    const next = moveAttachedImage(images, sourceId, targetId);
    if (next === images) return;
    images = next;
    onDirty();
  }
</script>

{#if images.length > 0}
  <div class="media-zone">
    <small>Фото не сохраняются в черновиках и шаблонах.</small>
    <div class="thumbs-strip" {@attach (node) => reorderImages(node, moveImage)}>
      {#each images as img, idx (img.id)}
        <div class={["thumb", img.spoiler && "is-spoiler"]} data-image-id={img.id}>
          <img src={img.dataUrl} alt={img.name} draggable="false" />
          <span class="thumb-idx">{idx + 1}</span>
          <button
            type="button"
            class="thumb-del"
            onclick={() => removeImage(img.id)}
            title="Удалить фото"
            aria-label="Удалить фото"
          >
            ✕
          </button>
          <div class="thumb-foot">
            {#if images.length > 1}
              <button
                type="button"
                class="thumb-mini"
                disabled={idx === 0}
                onclick={() => moveImage(img.id, images[idx - 1].id)}
                title="Влево"
              >
                ‹
              </button>
              <button
                type="button"
                class="thumb-mini"
                disabled={idx === images.length - 1}
                onclick={() => moveImage(img.id, images[idx + 1].id)}
                title="Вправо"
              >
                ›
              </button>
            {/if}
            <button
              type="button"
              class={["thumb-sp", img.spoiler && "on"]}
              onclick={() => toggleImageSpoiler(img.id)}
              title="Скрыть под спойлером"
            >
              {img.spoiler ? "Спойлер ✓" : "Спойлер"}
            </button>
          </div>
        </div>
      {/each}
    </div>

    {#if images.length >= 2 && button}
      <div class="album-warn">
        Для альбома WB Chat не поддерживает URL-кнопку под постом — кнопка будет
        пропущена.
      </div>
    {/if}
  </div>
{/if}

<style>
  .media-zone {
    padding: 0 12px 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .thumbs-strip {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
  }

  .thumbs-strip::-webkit-scrollbar {
    display: none;
  }

  .thumb {
    position: relative;
    width: 84px;
    height: 84px;
    flex-shrink: 0;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--wb-sep);
    background: var(--wb-bg);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: filter 0.2s;
  }

  .thumb.is-spoiler img {
    filter: blur(11px) brightness(0.76);
  }

  .thumb-idx {
    position: absolute;
    top: 4px;
    left: 4px;
    min-width: 17px;
    height: 17px;
    padding: 0 4px;
    border-radius: 99px;
    background: rgba(15, 14, 24, 0.72);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    display: grid;
    place-items: center;
  }

  .thumb-del {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 20px;
    height: 20px;
    border: 0;
    border-radius: 50%;
    background: rgba(15, 14, 24, 0.76);
    color: #fff;
    font-size: 10px;
    cursor: pointer;
    display: grid;
    place-items: center;
  }

  .thumb-foot {
    position: absolute;
    left: 3px;
    right: 3px;
    bottom: 3px;
    display: flex;
    gap: 2px;
    align-items: center;
  }

  .thumb-mini,
  .thumb-sp {
    border: 0;
    border-radius: 5px;
    background: rgba(15, 14, 24, 0.72);
    color: #fff;
    font-size: 9.5px;
    font-weight: 600;
    padding: 2px 4px;
    cursor: pointer;
  }

  .thumb-mini:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .thumb-sp {
    margin-left: auto;
  }

  .thumb-sp.on {
    background: var(--wb-accent);
  }

  .album-warn {
    font-size: 11.5px;
    padding: 6px 9px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--wb-warn) 12%, transparent);
    color: var(--wb-warn);
  }
</style>
