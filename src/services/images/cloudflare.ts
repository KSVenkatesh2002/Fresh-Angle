import { fetchWithRetry } from "@/lib/utils/http";
import { z } from "zod";
import { AiFallbackChain } from "@/services/ai/fallback";

const cfImageResponseSchema = z.object({
  result: z
    .object({
      image: z.string().optional(),
    })
    .optional(),
  success: z.boolean().optional(),
  errors: z.array(z.unknown()).optional(),
});

export interface GenerateCoverOptions {
  title?: string;
  category?: string;
  summary?: string;
  enhanceWithAi?: boolean;
}

/**
 * Uses Google Gemini (via AiFallbackChain) to expand a raw concept/title/summary into a
 * visually rich, topic-tailored, and art-directed Flux-1 image prompt with complete creative freedom.
 */
async function generateAiPrompt(
  rawPrompt: string,
  title?: string,
  category?: string,
  summary?: string,
): Promise<string> {
  const chain = new AiFallbackChain();

  const system = `You are a senior editorial illustrator and art director for The Economist, MIT Technology Review, and Quanta Magazine.
Given an article title and core concept, design ONE coherent, story-driven visual scene that immediately communicates the article's real insight (cause -> effect, problem -> breakthrough, or real-world impact).

VISUAL STORYTELLING RULES:
1. TELL THE STORY VISUALLY:
   - Show transformation, contrast, or real-world mechanics (e.g. tangled raw paper/charts funneling through a precision optical lens into clean organized geometric blocks; a crowded server rack cooled by liquid channels; an engineer inspecting a real wafer under lab optics).
   - Every element in the frame MUST have a logical reason to be there and connect to the article's core takeaway.
2. STRICTLY AVOID LOGICLESS / GENERIC AI CLICHÉS:
   - NEVER use disconnected floating objects, random glowing cubes, obsidian monoliths, floating islands, surreal hybrid creatures, or meaningless neon swirls.
3. CHOOSE A COHESIVE EDITORIAL MEDIUM:
   - Editorial concept illustration, architectural/lab documentary photography, or crisp isometric technical cutaway with warm-vs-cool contrast lighting.
4. Strictly NEVER include words, text, typography, letters, numbers, logos, brand names, UI screens, watermarks, or distorted human faces.
5. Output ONLY the prompt text in 1-2 concrete, vivid sentences without quotes or preamble.`;

  const user = `Article Title: ${title || "Cutting-Edge Tech Perspective"}
Category: ${category || "Artificial Intelligence"}
Article Summary / Core Insight: ${summary ? summary.slice(0, 600) : "Not provided"}
Base Concept: ${rawPrompt}

Optimized Creative Image Prompt:`;

  try {
    const result = await chain.generateText({
      system,
      prompt: user,
      temperature: 0.7,
    });
    const cleaned = result.text.replace(/^["']|["']$/g, "").trim();
    if (cleaned.length > 20) {
      return cleaned;
    }
  } catch (err: unknown) {
    console.warn(`⚠️ [Cover Prompt AI] Failed to generate AI prompt: ${(err as Error).message}. Falling back to sanitized prompt.`);
  }

  return rawPrompt;
}

export async function generateCloudflareCover(
  prompt: string,
  options: GenerateCoverOptions = {},
): Promise<Buffer> {
  const accountId = process.env.CF_ACCOUNT_ID;
  const apiToken = process.env.CF_API_TOKEN;

  if (!accountId || !apiToken) {
    throw new Error("CF_ACCOUNT_ID or CF_API_TOKEN is not configured");
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

  let effectivePrompt = prompt;

  // Generate an enhanced, topic-specific prompt using AI if enabled (default true)
  if (options.enhanceWithAi !== false) {
    console.log("🎨 [Cloudflare AI] Generating custom topic-specific image prompt with AI...");
    effectivePrompt = await generateAiPrompt(prompt, options.title, options.category, options.summary);
  }

  const sanitizedPrompt = effectivePrompt
    .replace(
      /(with\s+)?(text|words?|letters?|title|headline|writing|logo|watermark)[^,]*/gi,
      "",
    )
    .trim();

  const refinedPrompt = `${sanitizedPrompt}, high resolution, masterpiece, cinematic lighting, strictly no text, no words, no letters, no logos, no watermarks, no distorted faces`;

  console.log(
    `🎨 [Cloudflare AI] Generating cover image with prompt: "${refinedPrompt.slice(0, 100)}..."`,
  );

  const response = await fetchWithRetry(
    endpoint,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt: refinedPrompt,
        steps: 8,
      }),
      timeoutMs: 45000,
    },
    {
      retries: 2,
      backoffMs: 2000,
    },
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`Cloudflare AI failed (${response.status}): ${errorText}`);
  }

  const contentType = response.headers.get("content-type") || "";

  // Cloudflare AI can return either binary image/png or JSON containing base64
  if (contentType.includes("image/")) {
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  const json = await response.json();
  const parsed = cfImageResponseSchema.safeParse(json);

  if (parsed.success && parsed.data.result?.image) {
    return Buffer.from(parsed.data.result.image, "base64");
  }

  throw new Error("Cloudflare AI response did not contain image data");
}
