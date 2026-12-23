/**
 * Cross-platform paste checker & adapter for WB Chat.
 *
 * Detects and fixes common formatting issues when authors copy content from
 * Telegram, Notion, Google Docs, VK, websites, or ChatGPT/Markdown:
 *  - HTML headings (H1-H6) -> bold paragraphs (WB Chat sendMessage has no headings yet)
 *  - HTML/Markdown lists -> clean bullet/numbered paragraphs (`• `, `1. `)
 *  - HTML tables / embedded <img> / scripts -> stripped with clear warning
 *  - Markdown syntax (`**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `[text](url)`, `> quote`, `||spoiler||`)
 *    -> converted to native WB Chat TipTap formatting!
 *  - Tracking URL noise (`utm_*`, `fbclid`, `yclid`) -> cleaned automatically
 *  - Invisible characters (`\u200B`, `\uFEFF`, `\u00A0`) & 3+ blank lines -> normalized
 *  - Length > 4096 UTF-16 -> explicit warning
 */

import {
  MAX_TEXT_UTF16,
  isSafeHttpUrl,
} from "../../shared/wb-chat/serializer.ts";

export interface PasteIssue {
  code: string;
  severity: "info" | "warning";
  label: string;
}

export interface AdaptedPasteResult {
  originalDoc?: Record<string, unknown>;
  sourceLabel: string;
  originalText: string;
  adaptedText: string;
  adaptedHtml: string;
  issues: PasteIssue[];
  wasModified: boolean;
}

const TRACKING_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "yclid",
  "ysclid",
  "ref",
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanTrackingUrl(rawUrl: string): { url: string; cleaned: boolean } {
  try {
    const decoded = rawUrl.replace(/&amp;/g, "&").trim();
    const u = new URL(decoded);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return { url: "", cleaned: true };
    }
    let cleaned = false;
    for (const p of TRACKING_PARAMS) {
      if (u.searchParams.has(p)) {
        u.searchParams.delete(p);
        cleaned = true;
      }
    }
    return { url: u.toString(), cleaned };
  } catch {
    return { url: "", cleaned: true };
  }
}

function detectSourcePlatform(html: string, plain: string): string {
  if (/data-pm-slice|notion-/i.test(html)) return "Notion";
  if (/docs-internal-guid|google-docs/i.test(html)) return "Google Docs";
  if (/tg-spoiler|t\.me\//i.test(html) || /\|\|.+?\|\|/.test(plain))
    return "Telegram";
  if (/vk\.com|wall-/i.test(html)) return "ВКонтакте";
  if (/^#{1,6}\s|\*\*.+?\*\*|\[.+?\]\(https?:\/\//m.test(plain))
    return "Markdown / ИИ";
  if (/<[a-z][\s\S]*>/i.test(html)) return "Веб-страница / Документ";
  return "Внешний текст";
}

function inlineMarkdownToHtml(
  line: string,
  flags: { md: boolean; utm: boolean; badLinks: boolean },
): string {
  // Escape HTML first so raw `< >` are safe
  let out = escapeHtml(line);

  // Links: [text](url)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, rawUrl) => {
    const { url, cleaned } = cleanTrackingUrl(rawUrl);
    if (!url) {
      flags.badLinks = true;
      return label;
    }
    flags.md = true;
    if (cleaned) flags.utm = true;
    return `<a href="${escapeHtml(url)}">${label}</a>`;
  });

  // Inline code: `code`
  out = out.replace(/`([^`]+)`/g, (_m, code) => {
    flags.md = true;
    return `<code>${code}</code>`;
  });

  // Spoiler: ||secret||
  out = out.replace(/\|\|([^|]+)\|\|/g, (_m, inner) => {
    flags.md = true;
    return `<spoiler>${inner}</spoiler>`;
  });

  // Bold: **text** or __text__
  out = out.replace(/\*\*([^*]+)\*\*/g, (_m, inner) => {
    flags.md = true;
    return `<strong>${inner}</strong>`;
  });

  // Strikethrough: ~~text~~
  out = out.replace(/~~([^~]+)~~/g, (_m, inner) => {
    flags.md = true;
    return `<s>${inner}</s>`;
  });

  // Italic: *text* or _text_ (avoid matching bullets, math, or snake_case)
  out = out.replace(
    /(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g,
    (_m, pre, inner) => {
      flags.md = true;
      return `${pre}<em>${inner}</em>`;
    },
  );
  out = out.replace(
    /(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g,
    (_m, pre, inner) => {
      flags.md = true;
      return `${pre}<em>${inner}</em>`;
    },
  );

  // Clean bare URLs with utm params
  out = out.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, pre, rawUrl) => {
    const { url, cleaned } = cleanTrackingUrl(rawUrl);
    if (cleaned && url) {
      flags.utm = true;
      return `${pre}${escapeHtml(url)}`;
    }
    return `${pre}${rawUrl}`;
  });

  return out;
}

function stripTagsToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|blockquote|pre|h[1-6]|li|div|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Analyze and adapt pasted HTML or plain text from external platforms into
 * clean WB Chat-compatible HTML ready for TipTap (`insertContent`).
 */
export function analyzeAndAdaptPaste(
  plainText = "",
  html = "",
): AdaptedPasteResult {
  const sourceLabel = detectSourcePlatform(html, plainText);
  const issues: PasteIssue[] = [];
  const rawPlain = String(plainText || "").replace(/\r\n/g, "\n");
  const rawHtml = String(html || "");

  let headingsConverted = false;
  let listsConverted = false;
  let tablesRemoved = false;
  let imagesRemoved = false;
  let invisibleCleaned = false;
  let extraBreaksCleaned = false;
  let hrRemoved = false;
  const inlineFlags = { md: false, utm: false, badLinks: false };

  // Detect invisible / NBSP garbage in original
  if (/[\u200B-\u200D\uFEFF\u00A0]/.test(rawPlain)) {
    invisibleCleaned = true;
  }

  let adaptedHtml = "";
  let originalText = rawPlain.trim();

  // Branch A: Rich HTML pasted (Notion, Google Docs, Web, Telegram web)
  const hasRichHtml =
    /<(h[1-6]|ul|ol|table|img|blockquote|pre|strong|b|em|i|u|s|del|a|p|div)\b/i.test(
      rawHtml,
    );

  if (hasRichHtml) {
    let working = rawHtml
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style|meta|link|title)[^>]*>[\s\S]*?<\/\1>/gi, "");

    if (/<table\b/i.test(working)) {
      tablesRemoved = true;
      // Convert table rows into readable text lines separated by " · "
      working = working.replace(/<table[\s\S]*?<\/table>/gi, (tbl) => {
        const rows: string[] = [];
        tbl.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_m, rowHtml) => {
          const cells: string[] = [];
          rowHtml.replace(
            /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi,
            (_cm: string, cell: string) => {
              const txt = stripTagsToText(cell).replace(/\s+/g, " ").trim();
              if (txt) cells.push(txt);
              return "";
            },
          );
          if (cells.length)
            rows.push(`<p>${escapeHtml(cells.join(" · "))}</p>`);
          return "";
        });
        return rows.join("");
      });
    }

    if (/<img\b/i.test(working)) {
      imagesRemoved = true;
      working = working.replace(/<img[^>]*>/gi, "");
    }

    if (/<hr\b/i.test(working)) {
      hrRemoved = true;
      working = working.replace(/<hr[^>]*>/gi, "<p>———</p>");
    }

    if (/<h[1-6]\b/i.test(working)) {
      headingsConverted = true;
      working = working.replace(
        /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi,
        "<p><strong>$1</strong></p>",
      );
    }

    if (/<(ul|ol)\b/i.test(working)) {
      listsConverted = true;
      working = working.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner) => {
        let idx = 0;
        return inner.replace(
          /<li[^>]*>([\s\S]*?)<\/li>/gi,
          (_lm: string, li: string) => {
            idx++;
            return `<p>${idx}. ${li.trim()}</p>`;
          },
        );
      });
      working = working.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner) => {
        return inner.replace(
          /<li[^>]*>([\s\S]*?)<\/li>/gi,
          (_lm: string, li: string) => {
            return `<p>• ${li.trim()}</p>`;
          },
        );
      });
    }

    // Sanitize links & remove tracking params
    working = working.replace(
      /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi,
      (_m, h1, h2, inner) => {
        const { url, cleaned } = cleanTrackingUrl(h1 || h2 || "");
        if (!url || !isSafeHttpUrl(url)) {
          inlineFlags.badLinks = true;
          return inner;
        }
        if (cleaned) inlineFlags.utm = true;
        return `<a href="${escapeHtml(url)}">${inner}</a>`;
      },
    );

    // Clean invisible chars & nbsp
    if (/[\u200B-\u200D\uFEFF\u00A0]|&nbsp;/i.test(working)) {
      invisibleCleaned = true;
      working = working
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/&nbsp;|\u00A0/g, " ");
    }

    // Remove empty <p></p> spam
    const beforeEmpty = working;
    working = working.replace(
      /(<p>\s*(?:<br\s*\/?>)?\s*<\/p>\s*){2,}/gi,
      "<p></p>",
    );
    if (working !== beforeEmpty) extraBreaksCleaned = true;

    adaptedHtml = working;
    if (!originalText) originalText = stripTagsToText(rawHtml);
  } else {
    // Branch B: Plain text / Markdown paste
    let clean = rawPlain
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/\u00A0/g, " ")
      .replace(/[ \t]+\n/g, "\n");

    if (/\n{3,}/.test(clean)) {
      extraBreaksCleaned = true;
      clean = clean.replace(/\n{3,}/g, "\n\n");
    }

    const lines = clean.split("\n");
    const htmlBlocks: string[] = [];
    let inCodeFence = false;
    let codeBuf: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine;
      if (/^```/.test(line.trim())) {
        if (!inCodeFence) {
          inCodeFence = true;
          codeBuf = [];
          inlineFlags.md = true;
        } else {
          inCodeFence = false;
          htmlBlocks.push(
            `<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`,
          );
        }
        continue;
      }
      if (inCodeFence) {
        codeBuf.push(line);
        continue;
      }

      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }

      // Horizontal rule
      if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
        hrRemoved = true;
        htmlBlocks.push("<p>———</p>");
        continue;
      }

      // Markdown heading
      const hMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
      if (hMatch) {
        headingsConverted = true;
        htmlBlocks.push(
          `<p><strong>${inlineMarkdownToHtml(hMatch[1], inlineFlags)}</strong></p>`,
        );
        continue;
      }

      // Markdown blockquote
      const qMatch = /^>\s?(.*)$/.exec(trimmed);
      if (qMatch) {
        inlineFlags.md = true;
        htmlBlocks.push(
          `<blockquote><p>${inlineMarkdownToHtml(qMatch[1], inlineFlags)}</p></blockquote>`,
        );
        continue;
      }

      // Markdown bullet list (- item / * item)
      const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed);
      if (ulMatch) {
        listsConverted = true;
        htmlBlocks.push(
          `<p>• ${inlineMarkdownToHtml(ulMatch[1], inlineFlags)}</p>`,
        );
        continue;
      }

      htmlBlocks.push(`<p>${inlineMarkdownToHtml(trimmed, inlineFlags)}</p>`);
    }

    if (inCodeFence && codeBuf.length) {
      htmlBlocks.push(
        `<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`,
      );
    }

    adaptedHtml = htmlBlocks.join("");
  }

  const adaptedText = stripTagsToText(adaptedHtml);

  if (headingsConverted) {
    issues.push({
      code: "headings",
      severity: "info",
      label:
        "Заголовки H1–H6 переведены в жирный (WB Chat не поддерживает заголовки в sendMessage)",
    });
  }
  if (listsConverted) {
    issues.push({
      code: "lists",
      severity: "info",
      label: "Списки адаптированы в абзацы с маркерами «•»",
    });
  }
  if (inlineFlags.md) {
    issues.push({
      code: "markdown",
      severity: "info",
      label:
        "Markdown-разметка преобразована в нативное форматирование WB Chat",
    });
  }
  if (tablesRemoved) {
    issues.push({
      code: "tables",
      severity: "warning",
      label:
        "Таблицы преобразованы в текстовые строки (блоки таблиц пока не принимаются WB Chat)",
    });
  }
  if (imagesRemoved) {
    issues.push({
      code: "images",
      severity: "warning",
      label:
        "Встроенные <img> удалены — прикрепите картинки через кнопку «Фото» или Ctrl+V",
    });
  }
  if (hrRemoved) {
    issues.push({
      code: "hr",
      severity: "info",
      label: "Разделители <hr> заменены на текстовую линию «———»",
    });
  }
  if (inlineFlags.utm) {
    issues.push({
      code: "utm",
      severity: "info",
      label: "Ссылки очищены от рекламных меток (utm_*, fbclid, yclid)",
    });
  }
  if (inlineFlags.badLinks) {
    issues.push({
      code: "bad_links",
      severity: "warning",
      label: "Удалены небезопасные или некорректные ссылки",
    });
  }
  if (invisibleCleaned) {
    issues.push({
      code: "invisible",
      severity: "info",
      label: "Удалены невидимые символы (zero-width / NBSP)",
    });
  }
  if (extraBreaksCleaned) {
    issues.push({
      code: "breaks",
      severity: "info",
      label: "Сокращены лишние пустые строки",
    });
  }
  if (adaptedText.length > MAX_TEXT_UTF16) {
    issues.push({
      code: "over_limit",
      severity: "warning",
      label: `Превышен лимит WB Chat: ${adaptedText.length} / ${MAX_TEXT_UTF16} символов UTF-16`,
    });
  }

  return {
    sourceLabel,
    originalText,
    adaptedText,
    adaptedHtml,
    issues,
    wasModified: issues.length > 0 || originalText !== adaptedText,
  };
}
