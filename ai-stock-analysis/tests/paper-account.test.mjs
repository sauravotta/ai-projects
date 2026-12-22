import test from "node:test";
import assert from "node:assert/strict";
import { isNewPaperAccount } from "../src/lib/paper-account.ts";

test("initial trading requires a dedicated empty $100,000 paper account", () => {
  assert.equal(isNewPaperAccount(100000, 100000, 0), true);
  assert.equal(isNewPaperAccount(10000, 10000, 0), false);
  assert.equal(isNewPaperAccount(100000, 100000, 1), false);
  assert.equal(isNewPaperAccount(99999, 100000, 0), false);
});
