import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

const defaultModel = "nvidia/nemotron-3-ultra-550b-a55b:free";

export async function openRouterConfig() {
  let shared: NodeJS.Dict<string> = {};
  if (!process.env.OPENROUTER_API_KEY || !process.env.OPENROUTER_MODEL) {
    try {
      shared = parseEnv(await readFile(resolve(process.cwd(), "../starter-ai-agent/.env"), "utf8"));
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
  }
  const apiKey = process.env.OPENROUTER_API_KEY || shared.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL || shared.OPENROUTER_MODEL || defaultModel;
  if (!apiKey) throw new Error("Set OPENROUTER_API_KEY in .env.local or starter-ai-agent/.env.");
  return { apiKey, model };
}
