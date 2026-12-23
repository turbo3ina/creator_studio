import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUrlField, normalizeUrlInput } from "../src/shared/wb-chat/urlInput.ts";
import { isSafeHttpUrl } from "../src/shared/wb-chat/serializer.ts";
import { computeTextDiff } from "../src/features/diff/textDiff.ts";
import { moveAttachedImage } from "../src/shared/lib/imageReorder.ts";
import { analyzeAndAdaptPaste } from "../src/features/editor/pasteAdapter.ts";
import { serializeEntitiesToMarkdown } from "../src/shared/wb-chat/serializer.ts";
import { serializeDocToWb, renderEntitiesToHtml, editorDocFromEntities } from "../src/shared/wb-chat/serializer.ts";
import { Schema } from "@tiptap/pm/model";
import {
  clearAutosaveSnapshot,
  loadAutosaveSnapshot,
  writeAutosaveSnapshot,
} from "../src/features/drafts/autosave.ts";
import {
  BUILTIN_TEMPLATES,
  deleteCustomTemplate,
  loadTemplates,
  saveCustomTemplate,
} from "../src/features/templates/templatesStore.ts";

function installMemoryStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
  return map;
}

test("moving an attachment preserves its identity and metadata without duplication", () => {
  const photos = ["a", "b", "c", "d"].map((id) => ({ id, spoiler: id === "d" }));
  const moved = moveAttachedImage(photos, "d", "b");
  assert.deepEqual(moved.map((image) => image.id), ["a", "d", "b", "c"]);
  assert.equal(moved[1], photos[3]);
  assert.equal(moved[1].spoiler, true);
  assert.deepEqual(photos.map((image) => image.id), ["a", "b", "c", "d"]);
  assert.deepEqual(moveAttachedImage(moved, "a", "c").map((image) => image.id), ["d", "b", "c", "a"]);
  assert.equal(moveAttachedImage(photos, "missing", "a"), photos);
  assert.equal(moveAttachedImage(photos, "a", "a"), photos);
});

test("computeTextDiff handles identical texts, Cyrillic word changes, and large fallback", () => {
  const same = computeTextDiff("Привет WB Chat", "Привет WB Chat");
  assert.equal(same.hasChanges, false);
  assert.equal(same.addedWords, 0);
  assert.equal(same.removedWords, 0);
  assert.deepEqual(same.segments, [{ type: "equal", value: "Привет WB Chat" }]);

  const diff = computeTextDiff("Старый анонс скидки на WB", "Новый анонс супер скидки на WB!");
  assert.equal(diff.hasChanges, true);
  assert.ok(diff.removedWords >= 1);
  assert.ok(diff.addedWords >= 2);
  assert.ok(diff.segments.some((s) => s.type === "removed" && s.value.includes("Старый")));
  assert.ok(diff.segments.some((s) => s.type === "added" && s.value.includes("Новый")));
  assert.ok(diff.segments.some((s) => s.type === "added" && s.value.includes("супер")));

  // Reconstructing original and adapted from diff segments must match exactly
  const reconOrig = diff.segments
    .filter((s) => s.type !== "added")
    .map((s) => s.value)
    .join("");
  const reconNext = diff.segments
    .filter((s) => s.type !== "removed")
    .map((s) => s.value)
    .join("");
  assert.equal(reconOrig, "Старый анонс скидки на WB");
  assert.equal(reconNext, "Новый анонс супер скидки на WB!");

  // Huge paste (>350k token pairs) triggers fast line-level fallback
  const bigA = Array.from({ length: 650 }, (_, i) => `Строка ${i} текст`).join("\n");
  const bigB = bigA.replace("Строка 300 текст", "Строка 300 обновлена");
  const bigDiff = computeTextDiff(bigA, bigB);
  assert.equal(bigDiff.hasChanges, true);
  assert.ok(bigDiff.segments.some((s) => s.type === "added" && s.value.includes("обновлена")));
});

test("analyzeAndAdaptPaste converts Markdown, UTM params, spoilers, and headings", () => {
  const samplePlain = [
    "## Подборка хитов недели на Wildberries",
    "",
    "",
    "",
    "Собрали **3 лучшие находки** для дома с высоким рейтингом и _быстрой доставкой_:",
    "- Органайзер для кухни — [смотреть карточку](https://www.wildberries.ru/catalog/123456/detail.aspx?utm_source=telegram&utm_medium=social)",
    "- Термокружка 450 мл — держит тепло до 8 часов",
    "- Умный ночник с датчиком движения",
    "",
    "---",
    "",
    "> Совет от редакции: проверяйте наличие купона продавца перед заказом.",
    "",
    "Секретный промокод для подписчиков: ||HOME2026||",
  ].join("\n");
  const res = analyzeAndAdaptPaste(samplePlain, "");
  assert.equal(res.wasModified, true);
  assert.match(res.adaptedHtml, /<p><strong>Подборка хитов недели на Wildberries<\/strong><\/p>/);
  assert.match(res.adaptedHtml, /<strong>3 лучшие находки<\/strong>/);
  assert.match(res.adaptedHtml, /<em>быстрой доставкой<\/em>/);
  assert.match(res.adaptedHtml, /<p>• Органайзер для кухни/);
  assert.match(
    res.adaptedHtml,
    /<a href="https:\/\/www\.wildberries\.ru\/catalog\/123456\/detail\.aspx">смотреть карточку<\/a>/,
  );
  assert.doesNotMatch(res.adaptedHtml, /utm_source/);
  assert.match(res.adaptedHtml, /<p>———<\/p>/);
  assert.match(res.adaptedHtml, /<blockquote><p>Совет от редакции:/);
  assert.match(res.adaptedHtml, /<spoiler>HOME2026<\/spoiler>/);

  const codes = new Set(res.issues.map((i) => i.code));
  assert.ok(codes.has("headings"));
  assert.ok(codes.has("lists"));
  assert.ok(codes.has("markdown"));
  assert.ok(codes.has("utm"));
  assert.ok(codes.has("hr"));
  assert.ok(codes.has("breaks"));
});

test("analyzeAndAdaptPaste sanitizes HTML tables, images, unsafe links, invisible chars, and UTF-16 overflow", () => {
  const messyHtml = [
    '<div class="notion-page">',
    "<h1>Заголовок\u200B раздела</h1>",
    '<p>Ссылка <a href="https://chat.wb.ru/?utm_campaign=promo&ok=1">чистая</a> и <a href="javascript:alert(1)">опасная</a></p>',
    '<img src="https://example.com/pic.png" />',
    "<ul><li>Пункт А</li><li>Пункт Б</li></ul>",
    "<table><tr><th>Товар</th><th>Цена</th></tr><tr><td>Кружка</td><td>490 ₽</td></tr></table>",
    "</div>",
  ].join("");

  const res = analyzeAndAdaptPaste("", messyHtml);
  assert.equal(res.sourceLabel, "Notion");
  assert.equal(res.wasModified, true);
  assert.doesNotMatch(res.adaptedHtml, /<img/i);
  assert.doesNotMatch(res.adaptedHtml, /<table/i);
  assert.doesNotMatch(res.adaptedHtml, /javascript:/i);
  assert.doesNotMatch(res.adaptedHtml, /utm_campaign/);
  assert.doesNotMatch(res.adaptedHtml, /\u200B/);
  assert.match(res.adaptedHtml, /<p><strong>Заголовок раздела<\/strong><\/p>/);
  assert.match(res.adaptedHtml, /https:\/\/chat\.wb\.ru\/\?ok=1/);
  assert.match(res.adaptedHtml, /• Пункт А/);
  assert.match(res.adaptedHtml, /Кружка · 490 ₽/);

  const codes = new Set(res.issues.map((i) => i.code));
  assert.ok(codes.has("headings"));
  assert.ok(codes.has("lists"));
  assert.ok(codes.has("tables"));
  assert.ok(codes.has("images"));
  assert.ok(codes.has("utm"));
  assert.ok(codes.has("bad_links"));
  assert.ok(codes.has("invisible"));

  // UTF-16 limit warning (> 4096 code units)
  const longText = "А".repeat(4200);
  const overflow = analyzeAndAdaptPaste(longText, "");
  assert.ok(overflow.issues.some((i) => i.code === "over_limit" && i.severity === "warning"));
});

test("autosave snapshot writes, loads, ignores empty state, and clears cleanly", () => {
  installMemoryStorage();
  assert.equal(loadAutosaveSnapshot(), null);

  writeAutosaveSnapshot({
    draftId: "d_1",
    channelId: -100501,
    text: "Черновик с автосохранением",
    entities: [],
    contentJson: { type: "doc", content: [] },
    options: {
      disable_notification: false,
      protect_content: false,
      disable_web_page_preview: false,
    },
    button: null,
    savedAt: 1700000000000,
  });

  const loaded = loadAutosaveSnapshot();
  assert.ok(loaded);
  assert.equal(loaded.draftId, "d_1");
  assert.equal(loaded.text, "Черновик с автосохранением");

  clearAutosaveSnapshot();
  assert.equal(loadAutosaveSnapshot(), null);

  // Empty snapshot without text or button should not prompt recovery
  writeAutosaveSnapshot({
    draftId: null,
    channelId: null,
    text: "   ",
    entities: [],
    contentJson: null,
    options: {
      disable_notification: false,
      protect_content: false,
      disable_web_page_preview: false,
    },
    button: null,
    savedAt: 1700000000001,
  });
  assert.equal(loadAutosaveSnapshot(), null);
});

test("templatesStore loads built-ins and supports creating & deleting custom templates", () => {
  installMemoryStorage();
  const initial = loadTemplates();
  assert.equal(initial.length, BUILTIN_TEMPLATES.length);

  const created = saveCustomTemplate({
    name: "Мой еженедельный обзор",
    category: "Обзор",
    description: "Личный шаблон канала",
    contentJson: { type: "doc", content: [] },
    previewText: "Еженедельный обзор новинок",
    options: {
      disable_notification: true,
      protect_content: false,
      disable_web_page_preview: false,
    },
    button: { text: "Перейти", url: "https://www.wildberries.ru/", style: "primary" },
  });

  const afterSave = loadTemplates();
  assert.equal(afterSave.length, BUILTIN_TEMPLATES.length + 1);
  assert.equal(afterSave[0].id, created.id);
  assert.equal(afterSave[0].builtin, false);

  deleteCustomTemplate(created.id);
  const afterDelete = loadTemplates();
  assert.equal(afterDelete.length, BUILTIN_TEMPLATES.length);
  assert.deepEqual(initial.map(t=>t.id),["tpl_wb_picks","tpl_announcement","tpl_digest"]);
  deleteCustomTemplate("tpl_wb_picks");
  assert.deepEqual(loadTemplates().map(t=>t.id),["tpl_announcement","tpl_digest"]);
  globalThis.window = {studioAccount:"other_author"};
  assert.equal(loadTemplates().length,3);
  delete globalThis.window;
  assert.equal(loadTemplates().length,2);
});

test("TipTap preserves UTF-16 offsets and formatting in WB Chat", () => {
  const schema = new Schema({
    nodes:{doc:{content:"paragraph+"}, paragraph:{content:"text*"}, text:{}},
    marks:{bold:{}, italic:{}}
  });
  const doc = schema.node("doc",null,[
    schema.node("paragraph",null,[schema.text("🙂 "),schema.text("Пост",[schema.mark("bold")])]),
    schema.node("paragraph",null,[schema.text("Текст",[schema.mark("italic")])])
  ]);
  const {text,entities}=serializeDocToWb(doc);
  assert.equal(text,"🙂 Пост\nТекст");
  assert.deepEqual(entities,[{type:"bold",offset:3,length:4},{type:"italic",offset:8,length:5}]);
  assert.equal(renderEntitiesToHtml(text,entities),"🙂 <strong>Пост</strong><br><em>Текст</em>");
});

test("serializeEntitiesToMarkdown converts WB entities to Markdown for Go /publish", () => {
  const md = serializeEntitiesToMarkdown("Привет мир код ссылка", [
    { type: "bold", offset: 0, length: 6 },
    { type: "italic", offset: 7, length: 3 },
    { type: "code", offset: 11, length: 3 },
    { type: "text_link", offset: 15, length: 6, url: "https://chat.wb.ru/" },
  ]);
  assert.equal(md, "*Привет* _мир_ `код` [ссылка](https://chat.wb.ru/)");
});

test("URL fields auto-prefix bare input without duplicating explicit protocols", () => {
  for (const [raw, expected] of [
    ["", ""],
    ["w", "https://w"],
    ["www.example.com/a?q=1#test", "https://www.example.com/a?q=1#test"],
    ["http://example.com:8080", "http://example.com:8080"],
    ["https://example.com/path", "https://example.com/path"],
    ["https://https://example.com", "https://example.com"],
    ["https://http://example.com", "http://example.com"],
    ["localhost:8080/path", "https://localhost:8080/path"],
    ["//example.com", "https://example.com"],
    ["  example.com", "https://example.com"],
  ]) assert.equal(normalizeUrlInput(raw), expected);
  for (const unsafe of ["javascript:alert(1)", "data:text/html,hello", "ftp://example.com"]) {
    assert.equal(normalizeUrlInput(unsafe), unsafe);
    assert.equal(isSafeHttpUrl(normalizeUrlInput(unsafe)), false);
  }
});

test("URL editor retains caret, supports clearing and typed explicit scheme", () => {
  function field(value, pos = value.length, inputType = "insertText") {
    const currentTarget = { value, selectionStart: pos, selectionEnd: pos,
      setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; } };
    const normalized = normalizeUrlField({ currentTarget, inputType });
    return [normalized, currentTarget.selectionStart];
  }
  assert.deepEqual(field("w"), ["https://w", 9]);
  assert.deepEqual(field("https://www", 10), ["https://www", 10]);
  assert.deepEqual(field("https://https://"), ["https://", 8]);
  assert.deepEqual(field("https://", 8, "deleteContentBackward"), ["", 0]);
  assert.deepEqual(field(""), ["", 0]);
});

test("reopening a publication reconstructs UTF-16 formatting and multiline blocks", () => {
  const schema = new Schema({
    nodes:{doc:{content:"block+"}, paragraph:{group:"block",content:"text*"}, blockquote:{group:"block",content:"block+"}, codeBlock:{group:"block",content:"text*",marks:"",attrs:{language:{default:null}}},text:{}},
    marks:{bold:{},italic:{},spoiler:{},link:{attrs:{href:{}}}}
  });
  const doc = schema.node("doc",null,[
    schema.node("paragraph",null,[schema.text("🙂  "),schema.text("Пост",[schema.mark("bold"),schema.mark("italic")])]),
    schema.node("blockquote",null,[schema.node("paragraph",null,[schema.text("Тайна",[schema.mark("spoiler")])]),schema.node("paragraph",null,[schema.text("Ссылка",[schema.mark("link",{href:"https://example.org"})])])]),
    schema.node("codeBlock",{language:"js"},[schema.text("let x = 1;\n  x++;")]),
    schema.node("paragraph"),
  ]);
  const serialized=serializeDocToWb(doc);
  const reopened=schema.nodeFromJSON(editorDocFromEntities(serialized.text,serialized.entities));
  assert.deepEqual(serializeDocToWb(reopened),serialized);
  const escaped=editorDocFromEntities("unsafe",[{type:"text_link",offset:0,length:6,url:"javascript:alert(1)"}]);
  assert.ok(!JSON.stringify(escaped).includes("javascript"));
});

import { parseOnboarding, reconcileOnboarding, stepIndex, onboardingSteps, terminal } from "../src/features/onboarding/state.ts";
test("onboarding uses stable steps, migrates local history and never resets server completion", () => {
  const started = {status:"in_progress",step:"preview"};
  const done = {status:"completed",step:"library"};
  const fresh = {status:"new",step:"connect"};
  assert.deepEqual(parseOnboarding("done"),{status:"legacy",step:"connect"});
  assert.equal(terminal(parseOnboarding("done")),true);
  assert.deepEqual(parseOnboarding("malformed"),fresh);
  assert.deepEqual(parseOnboarding(JSON.stringify(started)),started);
  assert.deepEqual(parseOnboarding(JSON.stringify({status:"completed",step:"editor"})),fresh);
  assert.deepEqual(reconcileOnboarding(fresh,done),done);
  assert.deepEqual(reconcileOnboarding(fresh,started),started);
  assert.equal(reconcileOnboarding(done,started),null);
  assert.equal(reconcileOnboarding(started,{status:"in_progress",step:"editor"}),null);
  assert.equal(onboardingSteps(false)[stepIndex("assistant",false)],"preview");
  assert.equal(onboardingSteps(true)[stepIndex("library",true)],"library");
});
