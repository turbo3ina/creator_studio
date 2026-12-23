import type { PostButton, PostOptions } from "../../shared/types/studio";

export interface PostTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  builtin?: boolean;
  contentJson: Record<string, unknown>;
  previewText: string;
  options: PostOptions;
  button: PostButton | null;
  createdAt: number;
}

const STORAGE_KEY =
  (globalThis.window?.studioAccount || "local") +
  "_" +
  "wb_author_studio_templates_v1";

const DEFAULT_OPTIONS: PostOptions = {
  disable_notification: false,
  protect_content: false,
  disable_web_page_preview: false,
};

export const BUILTIN_TEMPLATES: PostTemplate[] = [
  {
    id: "tpl_wb_picks",
    name: "Подборка товаров WB",
    category: "Подборка",
    description:
      "Структура для обзора 3 товаров со ссылками и кнопкой каталога",
    builtin: true,
    previewText:
      "Подборка недели: 3 находки на WB\n• Товар #1 — почему стоит взять\n• Товар #2 — ...",
    options: { ...DEFAULT_OPTIONS },
    button: {
      text: "Открыть подборку на WB",
      url: "https://www.wildberries.ru/",
      style: "primary",
    },
    createdAt: 1,
    contentJson: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "🛍 Подборка недели: 3 находки на Wildberries",
              marks: [{ type: "bold" }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "• " },
            { type: "text", text: "Товар №1", marks: [{ type: "bold" }] },
            { type: "text", text: " — краткое преимущество и " },
            {
              type: "text",
              text: "артикул 00000000",
              marks: [
                {
                  type: "link",
                  attrs: { href: "https://www.wildberries.ru/" },
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "• " },
            { type: "text", text: "Товар №2", marks: [{ type: "bold" }] },
            { type: "text", text: " — почему понравился, цена и рейтинг" },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "• " },
            { type: "text", text: "Товар №3", marks: [{ type: "bold" }] },
            { type: "text", text: " — кому подойдёт лучше всего" },
          ],
        },
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "Совет автора: сохраните пост, чтобы не потерять артикулы.",
                },
              ],
            },
          ],
        },
      ],
    },
  },
  {
    id: "tpl_announcement",
    name: "Анонс и промокод",
    category: "Анонс",
    description: "Короткий анонс запуска или акции с промокодом под спойлером",
    builtin: true,
    previewText:
      "Запускаем новинку уже сегодня!\nЧто внутри...\nПромокод: [спойлер]",
    options: { ...DEFAULT_OPTIONS },
    button: {
      text: "Подробнее об акции",
      url: "https://www.wildberries.ru/",
      style: "success",
    },
    createdAt: 2,
    contentJson: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "🚀 Запускаем новинку уже сегодня!",
              marks: [{ type: "bold" }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Коротко о главном: что изменилось и почему это ",
            },
            {
              type: "text",
              text: "важно для вас",
              marks: [{ type: "italic" }],
            },
            { type: "text", text: "." },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Промокод для первых читателей: " },
            {
              type: "text",
              text: "PROMO2026",
              marks: [{ type: "spoiler" }, { type: "bold" }],
            },
          ],
        },
      ],
    },
  },
  {
    id: "tpl_digest",
    name: "Недельный дайджест",
    category: "Дайджест",
    description: "Итоги недели: 3 главных события и вопрос аудитории",
    builtin: true,
    previewText:
      "Главное за неделю в канале\n1. Первая тема\n2. Вторая тема\n3. Третья тема",
    options: { ...DEFAULT_OPTIONS, disable_web_page_preview: true },
    button: null,
    createdAt: 3,
    contentJson: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "🗞 Главное за неделю",
              marks: [{ type: "bold" }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "1. " },
            { type: "text", text: "Первая новость", marks: [{ type: "bold" }] },
            { type: "text", text: " — суть в одном предложении." },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "2. " },
            { type: "text", text: "Вторая новость", marks: [{ type: "bold" }] },
            { type: "text", text: " — суть в одном предложении." },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "3. " },
            { type: "text", text: "Третья новость", marks: [{ type: "bold" }] },
            { type: "text", text: " — суть в одном предложении." },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Какую тему разобрать подробнее на следующей неделе? Голосуйте реакциями 👇",
              marks: [{ type: "italic" }],
            },
          ],
        },
      ],
    },
  },
  {
    id: "tpl_tip",
    name: "Полезный совет / Разбор",
    category: "Экспертный",
    description: "Тезис, выделенная цитата с выводом и призыв к сохранению",
    builtin: true,
    previewText: "Как сэкономить время на рутине\nЦитата с главным правилом...",
    options: { ...DEFAULT_OPTIONS },
    button: null,
    createdAt: 4,
    contentJson: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "💡 Разбор: одна привычка, которая экономит час в день",
              marks: [{ type: "bold" }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Опишите проблему читателя в 2 коротких предложениях — без лишней воды.",
            },
          ],
        },
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "Главный вывод, который читатель запомнит, даже если пробежит пост глазами.",
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Если было полезно — ставьте 🔥, разберём следующий кейс!",
            },
          ],
        },
      ],
    },
  },
];

export function loadTemplates(): PostTemplate[] {
  let custom: PostTemplate[] = [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) custom = parsed;
    }
  } catch {
    custom = [];
  }
  return [...custom, ...BUILTIN_TEMPLATES];
}

export function saveCustomTemplate(input: {
  name: string;
  category: string;
  description?: string;
  contentJson: Record<string, unknown>;
  previewText: string;
  options: PostOptions;
  button: PostButton | null;
}): PostTemplate {
  const tpl: PostTemplate = {
    id: `tpl_u_${Date.now().toString(36)}`,
    name: input.name.trim().slice(0, 64),
    category: (input.category || "Мой шаблон").trim().slice(0, 28),
    description: (input.description || "").trim().slice(0, 120),
    builtin: false,
    contentJson: input.contentJson,
    previewText: input.previewText.slice(0, 180),
    options: { ...input.options },
    button: input.button ? { ...input.button } : null,
    createdAt: Date.now(),
  };

  let existing: PostTemplate[] = [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) existing = JSON.parse(raw);
  } catch {
    existing = [];
  }
  existing.unshift(tpl);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(existing.slice(0, 40)));
  } catch {
    // ignore quota
  }
  return tpl;
}

export function deleteCustomTemplate(id: string): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const list: PostTemplate[] = JSON.parse(raw);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(list.filter((t) => t.id !== id)),
    );
  } catch {
    // ignore
  }
}
