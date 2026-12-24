import { withRequestDeadline } from "../../shared/api/requestDeadline.ts";

export interface AiAssistResult {
  actionLabel: string;
  summary: string;
  originalText: string;
  adaptedText: string;
  adaptedHtml: string;
}

export function withAiDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  controller: AbortController,
  timeoutMs = 45_000,
): Promise<T> {
  return withRequestDeadline(request, controller, timeoutMs,
    "ИИ не ответил за 45 секунд. Попробуйте ещё раз.", "Генерация отменена.");
}
