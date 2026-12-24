export interface AiAssistResult {
  actionLabel: string;
  summary: string;
  originalText: string;
  adaptedText: string;
  adaptedHtml: string;
}

// Bound the entire generation, even if the embedded browser stalls on fetch or JSON.
export async function withAiDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  controller: AbortController,
  timeoutMs = 45_000,
): Promise<T> {
  const { signal } = controller;
  let rejectAbort!: (reason: Error) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  let timedOut = false;
  const onAbort = () => rejectAbort(new Error(timedOut
    ? "ИИ не ответил за 45 секунд. Попробуйте ещё раз."
    : "Генерация отменена."));
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    if (signal.aborted) throw new Error("Генерация отменена.");
    return await Promise.race([aborted, request(signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}
