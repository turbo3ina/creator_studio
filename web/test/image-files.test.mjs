import assert from "node:assert/strict";
import { test } from "node:test";
import { readImageFiles, MAX_POST_IMAGES, MAX_IMAGE_BYTES } from "../src/features/editor/imageFiles.ts";

test("rejects over-limit aggregate before reading a single image", async () => {
  const files = [
    { name: "a.png", type: "image/png", size: MAX_IMAGE_BYTES / 2 },
    { name: "b.png", type: "image/png", size: MAX_IMAGE_BYTES / 2 + 1 },
  ];
  let reads = 0;
  const old = globalThis.FileReader;
  globalThis.FileReader = class { readAsDataURL() { reads++; throw new Error("should not read"); } };
  try {
    let warning = "";
    assert.deepEqual(await readImageFiles(files, [], msg => { warning = msg; }), []);
    assert.equal(reads, 0);
    assert.match(warning, /50 МиБ/);
    assert.deepEqual(await readImageFiles(files.slice(0, 1), [{ size: MAX_IMAGE_BYTES / 2 + 1 }], () => {}), []);
    assert.equal(reads, 0);
  } finally {
    globalThis.FileReader = old;
  }
});

test("reads at most ten images and accepts an aggregate exactly at the limit", async () => {
  const old = globalThis.FileReader;
  let reads = 0;
  globalThis.FileReader = class {
    readAsDataURL() { reads++; this.result = "data:image/png;base64,aGVsbG8="; this.onload(); }
  };
  try {
    const files = Array.from({ length: MAX_POST_IMAGES + 2 }, (_, i) => ({ name: i + ".png", type: "image/png", size: MAX_IMAGE_BYTES / MAX_POST_IMAGES }));
    const added = await readImageFiles(files, [], () => {});
    assert.equal(added.length, MAX_POST_IMAGES);
    assert.equal(reads, MAX_POST_IMAGES);
    assert.equal(added.reduce((sum, img) => sum + img.size, 0), MAX_IMAGE_BYTES);
    assert.equal(added[0].base64, "aGVsbG8=");
  } finally {
    globalThis.FileReader = old;
  }
});
