import assert from "node:assert/strict";
import test from "node:test";

import { isValidMemoryDate } from "../src/memory-writer.ts";

test("isValidMemoryDate accepts real YYYY-MM-DD dates", () => {
  assert.equal(isValidMemoryDate("2026-12-06"), true);
  assert.equal(isValidMemoryDate("2024-02-29"), true); // 闰年
});

test("isValidMemoryDate rejects malformed or impossible dates", () => {
  assert.equal(isValidMemoryDate("2026-13-01"), false);
  assert.equal(isValidMemoryDate("2026-02-30"), false);
  assert.equal(isValidMemoryDate("2026-2-6"), false);
  assert.equal(isValidMemoryDate("2026/12/06"), false);
  assert.equal(isValidMemoryDate("../../etc/passwd"), false);
  assert.equal(isValidMemoryDate(""), false);
  assert.equal(isValidMemoryDate(20261206), false);
  assert.equal(isValidMemoryDate(null), false);
});
