import type { AttachedImage } from "../../shared/types/studio";

export const MAX_POST_IMAGES = 10;
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

export function extractClipboardImages(
  items?: DataTransferItemList | null,
): File[] {
  if (!items) return [];
  const files: File[] = [];
  for (const item of items) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
}

export async function readImageFiles(
  fileList: FileList | File[],
  existing: readonly Pick<AttachedImage, "size">[],
  onWarn: (msg: string) => void,
): Promise<AttachedImage[]> {
  const files = [...fileList].filter((f) => f && f.type.startsWith("image/"));
  if (files.length === 0) return [];

  const existingCount = existing.length;
  const remaining = MAX_POST_IMAGES - existingCount;
  if (remaining <= 0) {
    onWarn("Максимум 10 картинок в одном посте (лимит WB Chat)");
    return [];
  }

  const accepted = files.slice(0, remaining).filter(file => {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      onWarn("Используйте JPEG, PNG, GIF или WebP");
      return false;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      onWarn(`Файл ${file.name || "фото"} больше 50 МиБ — пропущен`);
      return false;
    }
    return true;
  });
  const bytes = existing.reduce((sum, img) => sum + img.size, 0)
    + accepted.reduce((sum, file) => sum + file.size, 0);
  if (bytes > MAX_IMAGE_BYTES) {
    onWarn("Общий размер фото превышает 50 МиБ");
    return [];
  }

  const added: AttachedImage[] = [];
  for (const file of accepted) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Ошибка чтения файла"));
      reader.readAsDataURL(file);
    });
    const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    const ext = (file.type.split("/")[1] || "png").replace(/[^a-z0-9]/gi, "");
    added.push({
      id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name || `pasted_${existingCount + added.length + 1}.${ext}`,
      mimeType: file.type || "image/png",
      dataUrl,
      base64,
      size: file.size,
      spoiler: false,
    });
  }

  return added;
}
