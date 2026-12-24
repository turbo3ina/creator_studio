import test from "node:test";
import assert from "node:assert/strict";
import { withAiDeadline } from "../src/features/ai-assistant/assistant.ts";

test("AI generation returns a successful result once", async () => {
  const controller = new AbortController();
  let requests = 0;
  const result = await withAiDeadline(async signal => {
    assert.equal(signal, controller.signal);
    requests++;
    return {text: "Вариант"};
  }, controller, 100);
  assert.deepEqual(result, {text: "Вариант"});
  assert.equal(requests, 1);
  assert.equal(controller.signal.aborted, false);
});

test("AI deadline ends an indefinitely pending request even if it ignores abort", async () => {
  const controller = new AbortController();
  await assert.rejects(withAiDeadline(() => new Promise(() => {}), controller, 15), /ИИ не ответил/);
  assert.equal(controller.signal.aborted, true);
});

test("AI cancellation and upstream error stop waiting", async () => {
  const controller = new AbortController();
  const pending = withAiDeadline(() => new Promise(() => {}), controller, 1000);
  controller.abort();
  await assert.rejects(pending, /Генерация отменена/);
  await assert.rejects(withAiDeadline(async () => {throw new Error("Ошибка сервера (502)")}, new AbortController(), 100), /502/);
});
