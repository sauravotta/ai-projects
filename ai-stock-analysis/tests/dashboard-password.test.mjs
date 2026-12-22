import test from "node:test";
import assert from "node:assert/strict";
import { dashboardPassword } from "../src/lib/dashboard-password.ts";

test("dashboard requires at least six password characters", () => {
  const original = process.env.DASHBOARD_PASSWORD;
  try {
    delete process.env.DASHBOARD_PASSWORD;
    assert.equal(dashboardPassword(), null);
    process.env.DASHBOARD_PASSWORD = "abcde";
    assert.equal(dashboardPassword(), null);
    process.env.DASHBOARD_PASSWORD = "abcdef";
    assert.equal(dashboardPassword(), "abcdef");
  } finally {
    if (original === undefined) delete process.env.DASHBOARD_PASSWORD;
    else process.env.DASHBOARD_PASSWORD = original;
  }
});
