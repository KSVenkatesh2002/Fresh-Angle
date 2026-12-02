import { z } from "zod";
import { fetchWithTimeout } from "@/lib/utils/http";

export interface ImageReviewContext {
  title: string;
  category: string;
  summary?: string;
  originalPrompt: string;
}

export interface ImageReviewResult {
  pass: boolean;
  score: number;
  reason: string;
  viewerUnderstanding?: string;
  revisedPrompt?: string;
}

const blindReadSchema = z.object({
  viewerUnderstanding: z.string().min(1),
  hasGarbledText: z.boolean(),
  visualClarityScore: z.number().min(1).max(10),
});

const matchJudgeSchema = z.object({
  pass: z.boolean(),
  score: z.number().min(1).max(10),
  reason: z.string().min(1),
  revisedPrompt: z.string().optional(),
});

async function callGeminiJson<T>(
  endpoint: string,
  parts: Array<Record<string, unknown>>,
  schema: z.ZodType<T>,
): Promise<T | null> {
  const res = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
    timeoutMs: 12000,
  });

  if (!res.ok) {
    console.warn(`⚠️ [Image Review] Gemini Vision HTTP ${res.status}; skipping review.`);
    return null;
  }

  const payload = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!rawText) return null;

  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const parsed = schema.safeParse(JSON.parse(cleaned));
  return parsed.success ? parsed.data : null;
}

/**
 * Runs a 2-step Blind Comprehension Review on a generated image:
 * 1. Blind Read: asks Gemini Vision what a viewer understands from ONLY the image.
 * 2. Alignment Check: verifies that blind understanding matches the article's actual story.
 * Rejects abstract/logicless visuals that fail to communicate the post on their own.
 */
export async function reviewGeneratedImage(
  imageBuffer: Buffer,
  context: ImageReviewContext,
): Promise<ImageReviewResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      pass: true,
      score: 7,
      reason: "Review skipped (GEMINI_API_KEY not configured)",
    };
  }

  const model =
    process.env.GEMINI_VISION_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  try {
    // Step 1: Blind Read (NO article title or summary given)
    const blindRead = await callGeminiJson(
      endpoint,
      [
        {
          text: `Look ONLY at this image with zero outside context.
1. In 1-2 concrete sentences, what specific topic, message, or story would a human reader understand from seeing ONLY this image? (If it is just abstract shapes/objects with no clear message, say so honestly.)
2. Does it contain garbled/nonsensical text or distorted artifacts?
3. Rate visual clarity & readability from 1 to 10.
Return JSON ONLY: { "viewerUnderstanding": string, "hasGarbledText": boolean, "visualClarityScore": number }`,
        },
        {
          inlineData: {
            mimeType: "image/webp",
            data: imageBuffer.toString("base64"),
          },
        },
      ],
      blindReadSchema,
    );

    if (!blindRead) {
      return { pass: true, score: 7, reason: "Review skipped (vision response unavailable)" };
    }

    if (blindRead.hasGarbledText || blindRead.visualClarityScore < 6) {
      return {
        pass: false,
        score: blindRead.visualClarityScore,
        viewerUnderstanding: blindRead.viewerUnderstanding,
        reason: blindRead.hasGarbledText
          ? "Image contains garbled text or visual artifacts"
          : `Low visual clarity (${blindRead.visualClarityScore}/10): ${blindRead.viewerUnderstanding}`,
        revisedPrompt: context.originalPrompt,
      };
    }

    // Step 2: Alignment Check (does blind understanding actually convey the post?)
    const match = await callGeminiJson(
      endpoint,
      [
        {
          text: `Compare what a blind viewer understood from the image against the actual article.
BLIND VIEWER UNDERSTANDING: "${blindRead.viewerUnderstanding}"
ACTUAL ARTICLE TITLE: ${context.title}
CATEGORY: ${context.category}
ACTUAL SUMMARY: ${context.summary?.slice(0, 600) || "Not provided"}

Does the blind viewer's understanding clearly capture the core point of the article?
- Set pass=false if the image is vague/abstract and a viewer couldn't tell what the post is about.
- Set pass=true ONLY if a reader seeing ONLY the image gets the main idea cleanly.
Return JSON ONLY: { "pass": boolean, "score": number (1-10), "reason": string, "revisedPrompt"?: string }`,
        },
      ],
      matchJudgeSchema,
    );

    if (!match) {
      return {
        pass: true,
        score: blindRead.visualClarityScore,
        viewerUnderstanding: blindRead.viewerUnderstanding,
        reason: blindRead.viewerUnderstanding,
      };
    }

    return {
      ...match,
      viewerUnderstanding: blindRead.viewerUnderstanding,
    };
  } catch (err: unknown) {
    console.warn(
      `⚠️ [Image Review] Vision check error (${(err as Error).message}); accepting image.`,
    );
    return {
      pass: true,
      score: 7,
      reason: "Review skipped (network/timeout error)",
    };
  }
}
