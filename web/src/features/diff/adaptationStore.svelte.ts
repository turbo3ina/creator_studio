import type { AdaptedPasteResult, PasteIssue } from "../editor/pasteAdapter";
import type { AiAssistResult } from "../ai-assistant/assistant";

export interface AdaptationRecord {
  title: string;
  subtitle: string;
  originalText: string;
  adaptedText: string;
  adaptedHtml: string;
  issues: PasteIssue[];
  alreadyApplied: boolean;
}

function plainTextToHtml(text: string): string {
  return text
    .split(/\n+/)
    .map(
      (line) =>
        `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
    )
    .join("");
}

export class AdaptationStore {
  aiModalOpen = $state(false);
  diffModalOpen = $state(false);
  current = $state<AdaptationRecord | null>(null);

  recordPaste(res: AdaptedPasteResult): void {
    this.current = {
      title: `Адаптация вставки (${res.sourceLabel})`,
      subtitle:
        res.issues.length > 0
          ? `Выполнено проверок и правок: ${res.issues.length}`
          : "Контент приведён к формату WB Chat",
      originalText: res.originalText,
      adaptedText: res.adaptedText,
      adaptedHtml: res.adaptedHtml,
      issues: res.issues,
      alreadyApplied: true,
    };
  }

  recordAiResult(res: AiAssistResult, alreadyApplied: boolean): void {
    this.current = {
      title: `ИИ-помощник: ${res.actionLabel}`,
      subtitle: res.summary,
      originalText: res.originalText,
      adaptedText: res.adaptedText,
      adaptedHtml: res.adaptedHtml,
      issues: [],
      alreadyApplied,
    };
    if (!alreadyApplied) {
      this.aiModalOpen = false;
      this.diffModalOpen = true;
    }
  }

  takeAdaptedHtmlToApply(): string | null {
    this.diffModalOpen = false;
    if (!this.current || this.current.alreadyApplied) return null;
    const html = this.current.adaptedHtml;
    this.current = { ...this.current, alreadyApplied: true };
    return html;
  }

  takeOriginalHtmlToRevert(): string | null {
    this.diffModalOpen = false;
    if (!this.current) return null;
    const html = plainTextToHtml(this.current.originalText);
    this.current = null;
    return html || null;
  }

  clear(): void {
    this.current = null;
  }
}
