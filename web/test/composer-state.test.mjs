import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

let vite, ComposerStore, StudioStore, httpApi, loadAutosaveSnapshot;
const storage = new Map();

before(async () => {
  globalThis.window = { studioAccount: "test", ChatPage: { initData: "test",
    HapticFeedback: { notificationOccurred() {}, selectionChanged() {} } } };
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
  ({ ComposerStore } = await vite.ssrLoadModule("/src/features/editor/composerStore.svelte.ts"));
  ({ StudioStore } = await vite.ssrLoadModule("/src/app/model/studioStore.svelte.ts"));
  ({ httpApi } = await vite.ssrLoadModule("/src/shared/api/httpApi.ts"));
  ({ loadAutosaveSnapshot } = await vite.ssrLoadModule("/src/features/drafts/autosave.ts"));
});

after(async () => {
  await vite?.close();
  delete globalThis.window;
  delete globalThis.localStorage;
});

test("lost publication response and restore keep the same request key; an edit creates a new one", async () => {
  storage.clear();
  const studio = new StudioStore();
  const channels = [{ id: 7, title: "Test", type: "group" }];
  studio.channels.applyChannels(channels);
  studio.channels.loading = false;
  studio.channels.select(7);
  studio.composer.text = "Пост";
  studio.dialog.alert = async () => {};
  const keys = [];
  const originalPublish = httpApi.publishPost;
  const originalSave = httpApi.saveDraft;
  const originalBootstrap = httpApi.bootstrap;
  httpApi.saveDraft = async input => ({ ok: true, draft: { ...input, userId: 1, updatedAt: Date.now() } });
  httpApi.bootstrap = async () => ({ bot: { id: 4, first_name: "Test" }, channels, drafts: studio.drafts.items, posts: [] });
  httpApi.publishPost = async input => {
    keys.push(input.requestKey);
    throw new Error("Lost response");
  };
  try {
    await studio.confirmPublish();
    const first = keys[0];
    assert.match(first, /^[0-9a-f]{32}$/);
    assert.equal(studio.composer.publicationAttempt.key, first);
    assert.equal(loadAutosaveSnapshot().publicationAttempt.key, first);
    assert.equal(studio.drafts.items[0].publicationAttempt.key, first);

    const restored = new ComposerStore();
    assert.equal(restored.restoreFromLocal(), 7);
    assert.equal(restored.ensureRequestKey(7, 0), first);
    studio.selectChannel(7);
    await studio.confirmPublish();
    assert.equal(keys[1], first);

    studio.composer.text = "Исправленный пост";
    studio.markDirty();
    await studio.confirmPublish();
    assert.notEqual(keys[2], first);
    restored.destroy();
  } finally {
    httpApi.publishPost = originalPublish;
    httpApi.saveDraft = originalSave;
    httpApi.bootstrap = originalBootstrap;
    studio.destroy();
  }
});

test("stale autosave completion cannot mark changed draft saved or overwrite its local snapshot", async () => {
  storage.clear();
  const composer = new ComposerStore();
  composer.activeDraftId = "a";
  composer.text = "Первый";
  let done;
  const remote = new Promise(resolve => { done = resolve; });
  const old = composer.saveNow(5, () => remote);
  composer.text = "Второй";
  composer.markDirty(6);
  composer.flushAutosave(6);
  done();
  await old;
  assert.equal(composer.dirty, true);
  assert.equal(composer.autosaving, true);
  assert.equal(loadAutosaveSnapshot().text, "Второй");
  assert.equal(loadAutosaveSnapshot().channelId, 6);
  composer.destroy();
});

test("stale autosave failure or completion cannot affect a different draft", async () => {
  storage.clear();
  const composer = new ComposerStore();
  composer.activeDraftId = "a";
  composer.text = "Первый";
  let reject;
  const remote = new Promise((_, fail) => { reject = fail; });
  const old = composer.saveNow(5, () => remote);
  composer.loadContent({ draftId: "b", doc: "Другой", options: composer.options, button: null });
  composer.text = "Другой";
  composer.flushAutosave(6);
  reject(new Error("No network"));
  await assert.rejects(old, /No network/);
  assert.equal(composer.activeDraftId, "b");
  assert.equal(composer.draftSavedText, "Сохранено");
  assert.equal(loadAutosaveSnapshot().draftId, "b");
  composer.destroy();
});

test("retry key includes the exact scheduled target and time", () => {
  storage.clear();
  const composer = new ComposerStore();
  composer.text = "Пост";
  const first = composer.ensureRequestKey(5, 100);
  composer.flushAutosave(5);
  const restored = new ComposerStore();
  assert.equal(restored.restoreFromLocal(), 5);
  assert.equal(restored.ensureRequestKey(5, 100), first);
  assert.notEqual(restored.ensureRequestKey(5, 200), first);
});

test("a synchronous remote save error also clears the saving indication", async () => {
  storage.clear();
  const composer = new ComposerStore();
  composer.text = "Пост";
  await assert.rejects(composer.saveNow(5, () => { throw new Error("No storage"); }), /No storage/);
  assert.equal(composer.autosaving, false);
  assert.equal(composer.draftSavedText, "Не сохранено");
});

test("confirmed old publication cannot clear edits made while the response was pending", async () => {
  storage.clear();
  const studio = new StudioStore();
  studio.channels.applyChannels([{ id: 7, title: "Test", type: "group" }]);
  studio.channels.loading = false;
  studio.channels.select(7);
  studio.composer.text = "Первый пост";
  const originalPublish = httpApi.publishPost;
  const originalSave = httpApi.saveDraft;
  let sent, respond;
  const started = new Promise(resolve => { sent = resolve; });
  const response = new Promise(resolve => { respond = resolve; });
  httpApi.saveDraft = async input => ({ ok: true, draft: { ...input, userId: 1, updatedAt: Date.now() } });
  httpApi.publishPost = input => { sent(input); return response; };
  try {
    const publishing = studio.confirmPublish();
    const old = await started;
    studio.composer.text = "Новый черновик";
    studio.markDirty();
    respond({ ok: true, post: { id: "receipt", text: old.text } });
    await publishing;
    assert.equal(studio.composer.text, "Новый черновик");
    assert.equal(studio.composer.activeDraftId, null);
    assert.equal(studio.composer.dirty, true);
    assert.equal(studio.drafts.posts[0].text, "Первый пост");
    assert.equal(loadAutosaveSnapshot().text, "Новый черновик");
  } finally {
    httpApi.publishPost = originalPublish;
    httpApi.saveDraft = originalSave;
    studio.destroy();
  }
});

test("publish stays enabled without a selected channel, opens channel picker, and resumes publish after pick", async () => {
  storage.clear();
  const studio = new StudioStore();
  studio.channels.applyChannels([{ id: 11, title: "Канал", type: "channel" }]);
  studio.channels.loading = false;
  try {
    // Empty post keeps publish disabled; label stays "Опубликовать"
    assert.equal(studio.publishBtnLabel, "Опубликовать");
    assert.equal(studio.canPublishNow, false);

    // With content and no channel selected, publish is NOT disabled
    studio.composer.text = "Пост без выбранного канала";
    assert.equal(studio.channels.selectedId, null);
    assert.equal(studio.canPublishNow, true);

    // Clicking publish opens the same channel picker modal instead of publish confirmation
    await studio.requestPublish();
    assert.equal(studio.channelPickerOpen, true);
    assert.equal(studio.publishSheetOpen, false);

    // Dismissing the picker cancels pending publish
    studio.closeChannelPicker();
    assert.equal(studio.channelPickerOpen, false);
    studio.pickChannel(11);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(studio.channels.selectedId, 11);
    assert.equal(studio.publishSheetOpen, false);

    // Reset selection, request publish again, and pick channel -> proceeds to publish confirm sheet
    studio.channels.selectedId = null;
    await studio.requestPublish();
    assert.equal(studio.channelPickerOpen, true);
    studio.pickChannel(11);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(studio.channelPickerOpen, false);
    assert.equal(studio.channels.selectedId, 11);
    assert.equal(studio.publishSheetOpen, true);
  } finally {
    studio.destroy();
  }
});
