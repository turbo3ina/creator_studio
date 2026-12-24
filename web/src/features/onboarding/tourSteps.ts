import type { Placement } from "@floating-ui/dom";
import type { TourStep } from "./state";

export interface TourStepConfig {
  step: TourStep;
  title: string;
  text: string;
  /** Ordered selectors — the first visible element in the DOM wins (handles responsive layouts). */
  selectors: string[];
  placement: Placement;
  padding: number;
  radius: number;
  /** Fallback to a bottom-center virtual anchor when the real button is the native WB Chat MainButton. */
  virtualBottomFallback?: boolean;
}

export const TOUR_STEP_CONFIG: Record<TourStep, TourStepConfig> = {
  editor: {
    step: "editor",
    title: "Создайте пост",
    text: "Напишите текст в редакторе, добавьте форматирование, ссылки, фотографии и кнопку под постом.",
    selectors: ['[data-tour="editor"]'],
    placement: "bottom",
    padding: 4,
    radius: 12,
  },
  assistant: {
    step: "assistant",
    title: "Помощник автора",
    text: "Придумайте идеи, напишите пост с нуля или улучшите свой текст. Результат можно проверить перед применением.",
    selectors: ['[data-tour="assistant"]'],
    placement: "top-start",
    padding: 6,
    radius: 10,
  },
  preview: {
    step: "preview",
    title: "Проверьте, как выглядит пост",
    text: "Откройте «Превью», чтобы увидеть текст, фото и кнопки так, как их увидит читатель в WB Chat.",
    selectors: ['[data-tour="preview-tab"]', '[data-tour="preview-pane"]'],
    placement: "bottom",
    padding: 4,
    radius: 10,
  },
  publish: {
    step: "publish",
    title: "Публикуйте в удобное время",
    text: "Выберите канал и нажмите «Опубликовать». В подтверждении можно отправить пост сразу или запланировать на нужную дату.",
    selectors: ['[data-tour="publish"]'],
    placement: "top",
    padding: 5,
    radius: 14,
    virtualBottomFallback: true,
  },
  library: {
    step: "library",
    title: "Сохраняйте полезное",
    text: "Здесь хранятся черновики, шаблоны, история и отложенные публикации. Любой черновик можно сохранить как шаблон.",
    selectors: ['[data-tour="library"]'],
    placement: "bottom-end",
    padding: 5,
    radius: 11,
  },
};

export function findVisibleTourTarget(selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
}
