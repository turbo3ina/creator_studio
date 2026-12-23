const HTTPS_PREFIX = "https://";

// Preserve explicitly supplied protocols; bare hosts (including host:port)
// receive HTTPS. A protocol typed after the automatic prefix replaces it.
export function normalizeUrlInput(raw: string): string {
  const value = raw.trimStart();
  if (!value) return "";
  if (/^https:\/\/https?:\/\//i.test(value)) {
    return value.slice(HTTPS_PREFIX.length);
  }
  if (value.startsWith("//")) return "https:" + value;
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value);
  const hasPort = /^[^:/?#]+:\d+(?:[/?#]|$)/.test(value);
  if (hasScheme && !hasPort) return value;
  return HTTPS_PREFIX + value;
}

// URL inputmode retains the mobile URL keyboard, while text inputs allow
// restoring the caret after an automatic prefix (type=url does not).
export function normalizeUrlField(event: Event): string {
  const field = event.currentTarget as HTMLInputElement;
  const raw = field.value;
  const input = event as InputEvent;
  if (input.isComposing) return raw;

  const deleting = input.inputType?.startsWith("delete");
  const value = deleting && /^https?:\/\/$/i.test(raw)
    ? ""
    : normalizeUrlInput(raw);
  if (value !== raw) {
    const start = field.selectionStart ?? raw.length;
    const end = field.selectionEnd ?? start;
    const shift = value.length - raw.length;
    field.value = value;
    const clamp = (pos: number) => Math.max(0, Math.min(value.length, pos + shift));
    field.setSelectionRange(clamp(start), clamp(end));
  }
  return value;
}
