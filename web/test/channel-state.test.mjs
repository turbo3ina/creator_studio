import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

test("partial channel results keep only verified recipients and remember an unchecked selection", async () => {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
  try {
    const { ChannelsStore } = await vite.ssrLoadModule("/src/features/channels/channelsStore.svelte.ts");
    const store = new ChannelsStore(false);
    const selected = { id: 1, title: "Selected", type: "channel" };
    const other = { id: 2, title: "Other", type: "group" };

    store.applyChannels([selected, other]);
    store.selectIfExists(1);
    store.applyChannels([other], true);
    assert.equal(store.partial, true);
    assert.equal(store.selectedId, 1);
    assert.equal(store.selected, null);
    assert.deepEqual(store.items.map(c => c.id), [2]);

    store.refreshFailed(); // Entire request failed; keep display only.
    assert.equal(store.selectedId, 1);
    assert.equal(store.selected, null);
    assert.deepEqual(store.verifiedSelectedItems, []);
    assert.deepEqual(store.items.map(c => c.id), [2]);
    store.applyChannels([selected, other]); // A complete refresh restores verified selection.
    assert.equal(store.selected.id, 1);
    assert.deepEqual(store.verifiedSelectedItems.map(c => c.id), [1]);
    assert.equal(store.partial, false);

    store.applyChannels([other]); // Complete check confirms lost permission.
    assert.deepEqual(store.selectedIds, []);
    assert.equal(store.selectedId, null);
    assert.equal(store.selected, null);
  } finally {
    await vite.close();
  }
});


test("confirmed account cache shows immediately but does not authorize an old recipient; unchanged refresh keeps the same list", async () => {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
  const storage = new Map();
  const oldWindow = globalThis.window;
  const oldStorage = globalThis.localStorage;
  globalThis.window = { studioAccount: "bot_author1" };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v),
  }});
  try {
    const { ChannelsStore } = await vite.ssrLoadModule("/src/features/channels/channelsStore.svelte.ts");
    const ch = { id: 7, title: "Seven", type: "channel" };
    const first = new ChannelsStore(false);
    first.applyChannels([ch]);
    const reopened = new ChannelsStore(true);
    reopened.restoreCache();
    reopened.selectIfExists(7);
    assert.equal(reopened.selected?.id, 7);
    assert.deepEqual(reopened.verifiedSelectedItems, []);
    const rendered = reopened.items;
    reopened.applyChannels([{ ...ch }]);
    assert.equal(reopened.items, rendered);
    assert.deepEqual(reopened.verifiedSelectedItems.map(c => c.id), [7]);
    reopened.refreshFailed();
    assert.equal(reopened.items, rendered);
    assert.deepEqual(reopened.verifiedSelectedItems, []);
    reopened.applyChannels([]);
    assert.equal(reopened.selectedId, null);
    first.applyChannels([ch]);
    globalThis.window.studioAccount = "bot_author2";
    const otherAccount = new ChannelsStore(true);
    otherAccount.restoreCache();
    assert.deepEqual(otherAccount.items, []);
  } finally {
    globalThis.window = oldWindow;
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: oldStorage });
    await vite.close();
  }
});

test("native cancel is silent and duplicate requires the correlated bot receipt", async () => {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
  const oldWindow = globalThis.window;
  const oldFetch = globalThis.fetch;
  let accept = false;
  let checks = 0;
  globalThis.window = { ChatPage: { initData: "verified-launch", requestChat: (id, cb) => {
    assert.equal(id, "prepared");
    cb(accept);
  }}};
  globalThis.fetch = async (path, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.launch, "verified-launch");
    if (path === "/api/connect-chat") return new Response(JSON.stringify({ id:"prepared", requestId:12345 }), {status:200});
    assert.equal(path, "/api/connect-status");
    assert.equal(body.requestId, 12345);
    checks++;
    return new Response(JSON.stringify({pending:false,chatId:7,alreadyConnected:true}), {status:200});
  };
  try {
    const { requestChatConnection, waitForConnectionReceipt, alreadyConnectedMessage } = await vite.ssrLoadModule("/src/features/channels/connectChat.ts");
    const controller = new AbortController();
    assert.equal(await requestChatConnection("channel",controller.signal), null);
    assert.equal(checks, 0);
    accept = true;
    const requestId = await requestChatConnection("channel",controller.signal);
    assert.equal(requestId, 12345);
    const receipt = await waitForConnectionReceipt(requestId,controller.signal);
    assert.deepEqual(receipt,{pending:false,chatId:7,alreadyConnected:true});
    assert.equal(checks,1);
    assert.match(alreadyConnectedMessage("channel"), /уже подключён к этому каналу/);
    controller.abort();
    assert.equal(await waitForConnectionReceipt(requestId,controller.signal), null);
    assert.equal(checks,1);
  } finally {
    globalThis.window = oldWindow;
    globalThis.fetch = oldFetch;
    await vite.close();
  }
});
