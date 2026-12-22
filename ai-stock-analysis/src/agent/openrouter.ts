import { z } from "zod";
import { validatePicks, type Candidate } from "./strategy.ts";

const responseSchema = z.object({
  choices: z.array(z.object({
    message: z.object({ content: z.string().min(1).max(20000) }),
  })).min(1),
});

export async function choosePicks(
  daily: Candidate[], dips: Candidate[], apiKey: string, model: string,
) {
  if (!apiKey) throw new Error("OpenRouter API key is missing.");
  if (!model) throw new Error("OpenRouter model is missing.");
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(180000),
    body: JSON.stringify({
      model,
      response_format: { type: "json_object" },
      temperature: 0,
      messages: [
        {
          role: "system",
          content: "You are a cautious educational stock research assistant. Use only the given numerical evidence, no invented news or fundamentals. Explain risks as well as potential. Daily focuses on momentum and liquidity; dips focuses on drawdown and historical returns. These are backward-looking, not predictions. Data comes from IEX only. Percentages are percentages, volume is average daily IEX shares.",
        },
        {
          role: "user",
          content: `Select exactly five distinct symbols from each list. Return only JSON: {"daily":[{"symbol":"...","reason":"..."}],"dips":[{"symbol":"...","reason":"..."}]}. DAILY: ${JSON.stringify(daily)} DIPS: ${JSON.stringify(dips)}`,
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`OpenRouter returned HTTP ${response.status}.`);
  const envelope = responseSchema.parse(await response.json());
  let output: unknown;
  try {
    output = JSON.parse(envelope.choices[0].message.content);
  } catch {
    throw new Error("OpenRouter returned invalid JSON.");
  }
  return validatePicks(output, daily, dips);
}
