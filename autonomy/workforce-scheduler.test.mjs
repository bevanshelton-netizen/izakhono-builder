import assert from "node:assert/strict";
import { resolveConcurrency, runBoundedPool } from "./workforce-scheduler.mjs";

assert.equal(resolveConcurrency(undefined), 4);
assert.equal(resolveConcurrency("3", { min: 1, max: 5, defaultValue: 2 }), 3);
assert.equal(resolveConcurrency(undefined, { min: 1, max: 5, defaultValue: 2 }), 2);
assert.throws(() => resolveConcurrency("0"), /between 1 and 16/);
assert.throws(() => resolveConcurrency("2.5"), /between 1 and 16/);
assert.throws(() => resolveConcurrency(undefined, { min: 2, max: 1 }), /Invalid workforce concurrency policy/);

let active = 0;
let peak = 0;
const input = [0, 1, 2, 3, 4, 5];
const output = await runBoundedPool(input, 3, async (value) => {
  active += 1;
  peak = Math.max(peak, active);
  await new Promise((resolve) => setTimeout(resolve, (5 - value) * 3));
  active -= 1;
  return value * 10;
});
assert.ok(peak <= 3);
assert.ok(peak >= 2);
assert.deepEqual(output, [0, 10, 20, 30, 40, 50]);
assert.deepEqual(await runBoundedPool([], 2, async () => "unused"), []);

console.log("[PASS] Shared IZAKHONO workforce scheduler bounds concurrency and preserves deterministic result order.");
