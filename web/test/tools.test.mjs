import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUrlField, normalizeUrlInput } from "../src/shared/wb-chat/urlInput.ts";
import { isSafeHttpUrl } from "../src/shared/wb-chat/serializer.ts";
import { computeTextDiff } from "../src/features/diff/textDiff.ts";
import { moveAttachedImage } from "../src/shared/lib/imageReorder.ts";
import { analyzeAndAdaptPaste } from "../src/features/editor/pasteAdapter.ts";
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

import {
  parseOnboarding,
  reconcileOnboarding,
  stepIndex,
  onboardingSteps,
  tourSteps,
  isTourStep,
  usesConnectSheet,
  normalizeStep,
  shouldAutoShowOnboarding,
  nextOnboardingStep,
  prevOnboardingStep,
  terminal,
} from "../src/features/onboarding/state.ts";
import { TOUR_STEP_CONFIG } from "../src/features/onboarding/tourSteps.ts";
import {
  normalizeButtons,
  normalizeButtonRows,
  toApiButtons,
  toApiButtonRows,
  formatButtonsSummary,
  formatButtonRowsSummary,
} from "../src/shared/lib/postButtons.ts";
import {
  buildPreviewRows,
  extractBaseRows,
  finalizePreviewRows,
  moveRowToIndex,
  resolveLiveButtonTarget,
  resolveLiveRowIndex,
  rowsLayoutEqual,
  sameDropTarget,
} from "../src/shared/lib/postButtonsDnd.ts";

test("postButtons normalizes legacy single buttons, 2D rows, copy_text buttons, and formats Russian counts", () => {
  const legacy = normalizeButtons(undefined, { text: "Открыть", url: "https://wb.ru", style: "primary" });
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].mode, "url");
  assert.equal(legacy[0].url, "https://wb.ru");
  assert.ok(legacy[0].id);

  const mixed = normalizeButtons([
    { text: "Каталог", url: "https://wb.ru", style: "primary" },
    { text: "Промокод", copy_text: { text: "SALE2026" }, style: "success" },
    { id: "dup", text: "Первая", mode: "copy_text", copyText: "A" },
    { id: "dup", text: "Вторая", mode: "url", url: "https://example.org" },
  ]);
  assert.equal(mixed.length, 4);
  assert.equal(mixed[1].mode, "copy_text");
  assert.equal(mixed[1].copyText, "SALE2026");
  assert.notEqual(mixed[2].id, mixed[3].id);

  const wire = toApiButtons(mixed.slice(0, 2));
  assert.deepEqual(wire, [
    { text: "Каталог", style: "primary", url: "https://wb.ru" },
    { text: "Промокод", style: "success", copy_text: { text: "SALE2026" } },
  ]);

  const rowsFromMatrix = normalizeButtonRows([
    [
      { text: "Слева", url: "https://wb.ru", style: "primary" },
      { text: "Справа", copy_text: { text: "CODE" }, style: "success" },
    ],
    [],
    [{ text: "Нижняя", url: "https://example.org" }],
  ]);
  assert.equal(rowsFromMatrix.length, 2);
  assert.equal(rowsFromMatrix[0].items.length, 2);
  assert.equal(rowsFromMatrix[1].items.length, 1);
  assert.equal(formatButtonRowsSummary(rowsFromMatrix), "3 кнопки");
  assert.deepEqual(toApiButtonRows(rowsFromMatrix), [
    [
      { text: "Слева", style: "primary", url: "https://wb.ru" },
      { text: "Справа", style: "success", copy_text: { text: "CODE" } },
    ],
    [{ text: "Нижняя", style: "", url: "https://example.org" }],
  ]);

  // Legacy single button migrates to 1x1 row
  const fromLegacy = normalizeButtonRows(undefined, undefined, { text: "Одна", url: "https://wb.ru" });
  assert.equal(fromLegacy.length, 1);
  assert.equal(fromLegacy[0].items.length, 1);

  assert.equal(formatButtonsSummary([]), "");
  assert.equal(formatButtonsSummary(mixed.slice(0, 1)), "кнопка «Каталог»");
  assert.equal(formatButtonsSummary(mixed.slice(0, 2)), "2 кнопки");
  assert.equal(formatButtonsSummary(Array.from({ length: 5 }, (_, i) => ({ ...mixed[0], id: `b${i}` }))), "5 кнопок");
});

test("postButtonsDnd live preview separates vertical reorder from 50% horizontal merge without jitter", () => {
  const mkBtn = (id) => ({ id, text: id, mode: "url", url: "https://wb.ru", copyText: "", style: "" });
  const rows3 = [
    { id: "r0", items: [mkBtn("a")] },
    { id: "r1", items: [mkBtn("b")] },
    { id: "r2", items: [mkBtn("c")] },
  ];
  const layout = {
    listTop: 0,
    initialScrollTop: 0,
    rowLeft: 0,
    rowRight: 340,
    rowHeight: 38,
    rowGap: 6,
  };
  const baseA = extractBaseRows(rows3, "a");
  assert.deepEqual(
    baseA.map((r) => r.items.map((b) => b.id)),
    [["b"], ["c"]],
  );

  // Straight vertical drag from center (50%) or right side (75%) stays standalone-row reorder
  const vertCenter = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 3,
    baseRows: baseA,
    layout,
    currentScrollTop: 0,
    startX: 170,
    clientX: 175,
    clientY: 60,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(vertCenter, { kind: "new-row", insertAt: 1 });
  const previewVert = buildPreviewRows(baseA, rows3[0].items[0], "r0", 1, vertCenter);
  assert.deepEqual(
    previewVert.map((r) => r.items.map((b) => b.id)),
    [["b"], ["a"], ["c"]],
  );
  assert.equal(previewVert[1].id, "r0");

  const vertRightGrab = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 3,
    baseRows: baseA,
    layout,
    currentScrollTop: 0,
    startX: 255,
    clientX: 258,
    clientY: 110,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(vertRightGrab, { kind: "new-row", insertAt: 2 });

  // Pulling right past 50% threshold over row enters merge mode
  const merged = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 3,
    baseRows: baseA,
    layout,
    currentScrollTop: 0,
    startX: 170,
    clientX: 230,
    clientY: 20,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(merged, { kind: "merge-row", targetRowId: "r1", insertIndex: 1 });
  const previewMerged = buildPreviewRows(baseA, rows3[0].items[0], "r0", 1, merged);
  assert.deepEqual(
    previewMerged.map((r) => r.items.map((b) => b.id)),
    [["b", "a"], ["c"]],
  );

  // Two-row case: dragging top button down-and-right onto bottom row merges into it
  const rows2 = [
    { id: "r0", items: [mkBtn("a")] },
    { id: "r1", items: [mkBtn("b")] },
  ];
  const base2 = extractBaseRows(rows2, "a");
  const merged2 = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 2,
    baseRows: base2,
    layout,
    currentScrollTop: 0,
    startX: 170,
    clientX: 235,
    clientY: 58,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(merged2, { kind: "merge-row", targetRowId: "r1", insertIndex: 1 });

  // Hysteresis keeps merge active between 42% and 50%, exits cleanly below 42%
  const stayMerged = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 3,
    baseRows: baseA,
    layout,
    currentScrollTop: 0,
    startX: 100,
    clientX: 155,
    clientY: 20,
    prevTarget: merged,
  });
  assert.equal(stayMerged.kind, "merge-row");
  assert.equal(sameDropTarget(stayMerged, merged), true);

  const exitedMerge = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 3,
    baseRows: baseA,
    layout,
    currentScrollTop: 0,
    startX: 100,
    clientX: 120,
    clientY: 60,
    prevTarget: stayMerged,
  });
  assert.deepEqual(exitedMerge, { kind: "new-row", insertAt: 1 });

  // Full row (4 buttons) refuses merge and stays vertical standalone reorder
  const rowsWithFull = [
    { id: "r0", items: [mkBtn("a")] },
    { id: "r1", items: [mkBtn("b"), mkBtn("c"), mkBtn("d"), mkBtn("e")] },
  ];
  const baseFull = extractBaseRows(rowsWithFull, "a");
  const overFull = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 2,
    baseRows: baseFull,
    layout,
    currentScrollTop: 0,
    startX: 100,
    clientX: 280,
    clientY: 60,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(overFull, { kind: "new-row", insertAt: 1 });

  // Multi-button row: intra-row horizontal reorder & vertical split into new row
  const multiRow = [{ id: "r0", items: [mkBtn("a"), mkBtn("b"), mkBtn("c")] }];
  const baseC = extractBaseRows(multiRow, "c");
  const intra = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 3,
    origRowCount: 1,
    baseRows: baseC,
    layout,
    currentScrollTop: 0,
    startX: 280,
    clientX: 40,
    clientY: 20,
    prevTarget: { kind: "reorder-in-row", rowId: "r0", insertIndex: 2 },
  });
  assert.deepEqual(intra, { kind: "reorder-in-row", rowId: "r0", insertIndex: 0 });
  assert.deepEqual(
    buildPreviewRows(baseC, multiRow[0].items[2], "r0", 3, intra).map((r) =>
      r.items.map((b) => b.id),
    ),
    [["c", "a", "b"]],
  );

  // Splitting out below the only row produces a fresh row ID on finalize
  const splitBelow = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 3,
    origRowCount: 1,
    baseRows: baseC,
    layout,
    currentScrollTop: 0,
    startX: 280,
    clientX: 280,
    clientY: 60,
    prevTarget: { kind: "reorder-in-row", rowId: "r0", insertIndex: 2 },
  });
  assert.deepEqual(splitBelow, { kind: "new-row", insertAt: 1 });
  const finalizedSplit = finalizePreviewRows(
    buildPreviewRows(baseC, multiRow[0].items[2], "r0", 3, splitBelow),
  );
  assert.deepEqual(
    finalizedSplit.map((r) => r.items.map((b) => b.id)),
    [["a", "b"], ["c"]],
  );
  assert.notEqual(finalizedSplit[1].id, "__dnd_new_row__");
  assert.equal(rowsLayoutEqual(rows3, rows3), true);
  assert.equal(rowsLayoutEqual(rows3, previewVert), false);

  // Whole-row live reorder
  assert.equal(resolveLiveRowIndex(10, layout, 0, 3), 0);
  assert.equal(resolveLiveRowIndex(60, layout, 0, 3), 1);
  assert.equal(resolveLiveRowIndex(110, layout, 0, 3), 2);
  assert.deepEqual(
    moveRowToIndex(rows3, "r0", 2).map((r) => r.id),
    ["r1", "r2", "r0"],
  );
  assert.equal(moveRowToIndex(rows3, "r0", 0), rows3);

  // Splitting a button directly above its multi-button row (sourceRowIndex >= 1):
  // [[c], [a, b]] -> [[c], [a], [b]] must be reachable!
  const multiRowSecond = [
    { id: "r0", items: [mkBtn("c")] },
    { id: "r1", items: [mkBtn("a"), mkBtn("b")] },
  ];
  const baseFromSecond = extractBaseRows(multiRowSecond, "a");
  const splitDirectlyAbove = resolveLiveButtonTarget({
    sourceRowId: "r1",
    sourceRowIndex: 1,
    sourceRowItemCount: 2,
    origRowCount: 2,
    baseRows: baseFromSecond,
    layout,
    currentScrollTop: 0,
    startX: 85,
    clientX: 85,
    clientY: 36, // just above r1 (top = 44), below r0 midpoint (19)
    prevTarget: { kind: "reorder-in-row", rowId: "r1", insertIndex: 0 },
  });
  assert.deepEqual(splitDirectlyAbove, { kind: "new-row", insertAt: 1 });
  assert.deepEqual(
    buildPreviewRows(baseFromSecond, multiRowSecond[1].items[0], "r1", 2, splitDirectlyAbove).map(
      (r) => r.items.map((b) => b.id),
    ),
    [["c"], ["a"], ["b"]],
  );

  // Dragging from a multi-button row into the last row below when displayRows expands to origRowCount + 1
  const multiTop = [
    { id: "r0", items: [mkBtn("a"), mkBtn("b")] },
    { id: "r1", items: [mkBtn("c"), mkBtn("d")] },
  ];
  const baseFromTop = extractBaseRows(multiTop, "a");
  const mergeIntoLastRowMid = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 2,
    origRowCount: 2,
    baseRows: baseFromTop,
    layout,
    currentScrollTop: 0,
    startX: 85,
    clientX: 200, // between c (85) and d (255) -> insertIndex 1
    clientY: 100, // bottom row expanded position
    prevTarget: { kind: "new-row", insertAt: 1 },
  });
  assert.deepEqual(mergeIntoLastRowMid, { kind: "merge-row", targetRowId: "r1", insertIndex: 1 });

  const mergeIntoLastRowEnd = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 2,
    origRowCount: 2,
    baseRows: baseFromTop,
    layout,
    currentScrollTop: 0,
    startX: 85,
    clientX: 290, // right of d (255) -> insertIndex 2
    clientY: 100,
    prevTarget: mergeIntoLastRowMid,
  });
  assert.deepEqual(mergeIntoLastRowEnd, { kind: "merge-row", targetRowId: "r1", insertIndex: 2 });

  // Scroll offset shifts contentY accurately
  const scrolledTarget = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 3,
    baseRows: baseA,
    layout,
    currentScrollTop: 44, // scrolled down by 1 row
    startX: 170,
    clientX: 170,
    clientY: 20, // contentY = 20 + 44 = 64 -> slot 1
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(scrolledTarget, { kind: "new-row", insertAt: 1 });

  // Dragging near the right edge of the track still allows merging without leaving the viewport
  const rightEdgeMerge = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 2,
    baseRows: base2,
    layout,
    currentScrollTop: 0,
    startX: 330, // only 10px from rowRight (340)
    clientX: 339, // dx = 9 >= 8, stays inside rowRight
    clientY: 58,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(rightEdgeMerge, { kind: "merge-row", targetRowId: "r1", insertIndex: 1 });

  // Dragging from left row-drag-handle (startX < rowLeft) still works cleanly
  const fromHandleMerge = resolveLiveButtonTarget({
    sourceRowId: "r0",
    sourceRowIndex: 0,
    sourceRowItemCount: 1,
    origRowCount: 2,
    baseRows: base2,
    layout,
    currentScrollTop: 0,
    startX: -15,
    clientX: 190,
    clientY: 58,
    prevTarget: { kind: "new-row", insertAt: 0 },
  });
  assert.deepEqual(fromHandleMerge, { kind: "merge-row", targetRowId: "r1", insertIndex: 1 });
});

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

  // Initial bubble tour starts after connect sheet; reactivated tour includes connect bubble first
  assert.deepEqual(tourSteps(true), ["editor", "assistant", "preview", "publish", "library"]);
  assert.deepEqual(tourSteps(false), ["editor", "preview", "publish", "library"]);
  assert.deepEqual(tourSteps(true, true), ["connect", "editor", "assistant", "preview", "publish", "library"]);
  assert.deepEqual(tourSteps(false, true), ["connect", "editor", "preview", "publish", "library"]);
  assert.equal(isTourStep("connect"), false);
  assert.equal(isTourStep("editor"), true);
  assert.equal(usesConnectSheet("connect", true), true);
  assert.equal(usesConnectSheet("connect", false), false);
  assert.equal(usesConnectSheet("editor", true), false);
  assert.equal(normalizeStep("assistant", false), "preview");
  assert.equal(normalizeStep("assistant", true), "assistant");

  // Auto-show runs once until terminal (skipped / completed / legacy)
  assert.equal(shouldAutoShowOnboarding(fresh), true);
  assert.equal(shouldAutoShowOnboarding(started), true);
  assert.equal(shouldAutoShowOnboarding(done), false);
  assert.equal(shouldAutoShowOnboarding({ status: "skipped", step: "editor" }), false);
  assert.equal(shouldAutoShowOnboarding({ status: "legacy", step: "connect" }), false);

  // Step navigation across sheet -> bubbles and back
  assert.equal(nextOnboardingStep("connect", true), "editor");
  assert.equal(nextOnboardingStep("editor", false), "preview");
  assert.equal(nextOnboardingStep("library", true), null);
  assert.equal(prevOnboardingStep("editor", true), "connect");
  assert.equal(prevOnboardingStep("preview", false), "editor");
  assert.equal(prevOnboardingStep("connect", true), null);

  // Every tour step (including reactivated connect step) has a valid bubble config and target selector
  for (const step of tourSteps(true, true)) {
    const cfg = TOUR_STEP_CONFIG[step];
    assert.ok(cfg && cfg.title && cfg.text);
    assert.ok(Array.isArray(cfg.selectors) && cfg.selectors.length > 0);
  }
  assert.deepEqual(TOUR_STEP_CONFIG.connect.selectors, ['[data-tour="channel-selector"]']);
});
