import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

const source = readFileSync(new URL("../../Sources/ContainerGUI/Resources/Public/volumes.js", import.meta.url), "utf8");
const { statusFor, matches } = runInNewContext(source + "; VolumeDashboard");

test("volume warnings distinguish mounted filesystems, low free space and unknown journals", () => {
  const item = { name: "data", attachments: [{ containerId: "DB", state: "running" }] };
  assert.equal(statusFor(item).tone, "unknown");
  assert.equal(matches(item, statusFor(item), "", "unprotected"), false);
  item.filesystem = { totalBytes: 100, freeBytes: 10, hasJournal: false, needsRecovery: true };
  assert.equal(statusFor(item).tone, "running");
  assert.equal(matches(item, statusFor(item), "db", "unprotected"), true);
  assert.equal(matches(item, statusFor(item), "", "attention"), true);
  item.filesystem.hasJournal = true;
  assert.equal(matches(item, statusFor(item), "", "attention"), false);
  item.filesystem.freeBytes = 9;
  assert.equal(statusFor(item).low, true);
  item.filesystem.hasErrors = true;
  assert.equal(statusFor(item).tone, "error");
  item.filesystem.hasErrors = false;
  item.attachments = [];
  assert.equal(statusFor(item).label, "需检查卸载状态");
  assert.equal(matches(item, statusFor(item), "data", "unused"), true);
  item.filesystem.freeBytes = 101;
  assert.equal(statusFor(item).tone, "unknown");
});

test("polls only on a visible volume page, cancels stale reads and clears failed data", async () => {
  const node = () => ({
    children: [], value: "", addEventListener() {}, setAttribute() {},
    replaceChildren(...v) { this.children = v; }, append(...v) { this.children.push(...v); }
  });
  const nodes = {};
  let tick;
  const document = { getElementById: (id) => nodes[id] ??= node(), visibilityState: "visible",
    createElement: node, addEventListener() {} };
  const window = { setInterval(fn, ms) { tick = fn; assert.equal(ms, 5000); }, setTimeout, clearTimeout };
  const api = runInNewContext(source + "; VolumeDashboard", { window, document, AbortController });
  const calls = [];
  const ui = api.start((url, { signal }) => new Promise((resolve, reject) => {
    calls.push({ url, signal, resolve, reject });
  }), String);
  await tick();
  assert.equal(calls.length, 0);
  ui.setActive(true);
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/v1/volumes");
  ui.setActive(false);
  assert.equal(calls[0].signal.aborted, true);
  calls[0].resolve({ items: [] });
  ui.setActive(true);
  calls[1].resolve({ observedAt: new Date(), items: [{ name: "data", attachments: [] }] });
  await new Promise(setImmediate);
  assert.equal(nodes.volumeCount.textContent, 1);
  const pending = tick();
  calls[2].reject(new Error());
  await pending;
  assert.equal(nodes.volumeCount.textContent, "—");
  assert.equal(nodes.volumeCards.children.length, 0);
});
