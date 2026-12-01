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
  revisedPrompt?: string;
}

const imageReviewSchema = z.object({
  pass: z.boolean(),
  score: z.number().min(1).max(10),
  reason: z.string().min(1),
  revisedPrompt: z.string().optional(),
});

/**
 * Uses Gemini Vision to inspect a generated cover image against the article's
 * title, category, and content summary. Rejects logicless clichés, off-topic
 * visuals, garbled text, or broken geometry, and suggests a revised prompt.
 * Never throws; returns pass=true if the vision check is unavailable.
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

  const model = process.env.GEMINI_VISION_MODEL?.trim() || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const prompt = `You are a strict editorial photo & illustration director reviewing an AI-generated cover image for a tech/AI publication.

ARTICLE TITLE: ${context.title}
CATEGORY: ${context.category}
ARTICLE SUMMARY / KEY INSIGHT: ${context.summary?.slice(0, 600) || "Not provided"}
PROMPT USED: ${context.originalPrompt}

Evaluate the attached image on these 3 criteria:
1. Story & Logic: Does the image visually communicate a coherent, logical metaphor or scene tied to the article's actual insight? Reject disconnected floating objects, random glowing cubes, or meaningless surrealism.
2. Visual Appeal: Is it catchy, high-contrast, clean, and publication-grade?
3. Cleanliness: No garbled text, random letters, watermarks, or distorted faces/hands.

Score 1-10. Set pass=true ONLY if score >= 7 and there is no garbled text or logicless cliché.
If pass=false, provide a concrete "revisedPrompt" (1-2 vivid sentences, strictly NO text/words/letters/logos) that fixes the issue and tells the article's story visually.

Return JSON ONLY: { "pass": boolean, "score": number, "reason": string, "revisedPrompt"?: string }`;

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: "image/webp",
                  data: imageBuffer.toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
      timeoutMs: 12000,
    });

    if (!res.ok) {
      console.warn(`⚠️ [Image Review] Gemini Vision HTTP ${res.status}; skipping review.`);
      return {
        pass: true,
        score: 7,
        reason: `Review skipped (HTTP ${res.status})`,
      };
    }

    const payload = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawText) {
      return { pass: true, score: 7, reason: "Review skipped (empty response)" };
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = imageReviewSchema.safeParse(JSON.parse(cleaned));
    if (!parsed.success) {
      return { pass: true, score: 7, reason: "Review skipped (invalid JSON)" };
    }

    return parsed.data;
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

