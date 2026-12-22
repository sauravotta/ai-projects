import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openRouterConfig } from "../src/agent/openrouter-config.ts";

test("reuses the starter configuration and supports local overrides", async () => {
  const root = await mkdtemp(join(tmpdir(), "stock-openrouter-config-"));
  const originalDir = process.cwd();
  const originalKey = process.env.OPENROUTER_API_KEY;
  const originalModel = process.env.OPENROUTER_MODEL;
  try {
    await mkdir(join(root, "starter-ai-agent"));
    await mkdir(join(root, "ai-stock-analysis"));
    await writeFile(join(root, "starter-ai-agent", ".env"),
      "OPENROUTER_API_KEY=shared-fake-key\nOPENROUTER_MODEL=shared-model:free\n");
    process.chdir(join(root, "ai-stock-analysis"));
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    assert.deepEqual(await openRouterConfig(), { apiKey: "shared-fake-key", model: "shared-model:free" });
    process.env.OPENROUTER_API_KEY = "local-fake-key";
    process.env.OPENROUTER_MODEL = "local-model:free";
    assert.deepEqual(await openRouterConfig(), { apiKey: "local-fake-key", model: "local-model:free" });
    process.env.OPENROUTER_API_KEY = "";
    assert.equal((await openRouterConfig()).apiKey, "shared-fake-key");
  } finally {
    process.chdir(originalDir);
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = originalModel;
    await rm(root, { recursive: true, force: true });
  }
});
