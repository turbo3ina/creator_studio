// Bound fetch and response parsing, even if a WebView ignores AbortSignal.
export async function withRequestDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  controller: AbortController,
  timeoutMs: number,
  timeoutMessage: string,
  cancelMessage: string,
): Promise<T> {
  const { signal } = controller;
  if (signal.aborted) throw new Error(cancelMessage);
  let rejectAbort!: (reason: Error) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  let timedOut = false;
  const onAbort = () => rejectAbort(new Error(timedOut ? timeoutMessage : cancelMessage));
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([aborted, request(signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}
