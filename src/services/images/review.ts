import { z } from "zod";
import { fetchWithTimeout } from "@/lib/utils/http";
import type { ArtDirectorBrief } from "./art-director";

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
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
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
      timeoutMs: 25000,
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

export interface MetaphorReviewContext {
  title: string;
  category: string;
  mood?: string;
  metaphor?: string;
  topicKeywords?: string[];
  checklist?: {
    mustContain: string[];
    mustNotContain: string[];
    expectedViewerReading: string;
  };
}

export interface MetaphorReviewResult {
  pass: boolean;
  score: number;
  reason: string;
  reviewStatus: "verified" | "unverified";
  hasText?: boolean;
  hasMajorDefects?: boolean;
  reviewerSaw?: string;
  failedChecks?: string[];
  bestImprovement?: string;
  revisedMetaphor?: string;
}

const yesNoBool = z
  .union([z.boolean(), z.string()])
  .transform((v) =>
    typeof v === "boolean"
      ? v
      : /^(true|yes|present)$/i.test(v.trim()),
  );

const verifierStep1Schema = z.object({
  sees: z.string().min(1),
  suggestedTopic: z.string().min(1),
  emotion: z.string().min(1),
  hasText: yesNoBool,
  defects: z.array(z.string()),
});

const verifierStep2Schema = z.object({
  checklist: z.array(
    z.object({
      item: z.string(),
      present: yesNoBool,
      evidence: z.string().optional().default(""),
    }),
  ),
  forbidden: z.array(
    z.object({
      item: z.string(),
      present: yesNoBool,
    }),
  ),
  metaphorMatch: z.number().min(1).max(10),
  focalClarity: z.number().min(1).max(10),
  topicMatches: yesNoBool,
});

const verifierStep3Schema = z.object({
  stopsScroll: z.number().min(1).max(10),
  composition: z.number().min(1).max(10),
  colorHarmony: z.number().min(1).max(10),
  polish: z.number().min(1).max(10),
  curiosity: z.number().min(1).max(10),
  thumbnailTest: z.number().min(1).max(10),
  bestImprovement: z.string().min(1),
});

export interface CoverVerificationScores {
  metaphorMatch: number;
  focalClarity: number;
  stopsScroll: number;
  composition: number;
  colorHarmony: number;
  polish: number;
  curiosity: number;
  thumbnailTest: number;
  appealAvg: number;
  overall: number;
}

export interface CoverVerificationResult {
  pass: boolean;
  status: "verified" | "failed" | "unverified";
  scores: CoverVerificationScores;
  failedChecks: string[];
  bestImprovement: string;
  hasText: boolean;
  hasMajorDefects: boolean;
  sees: string;
  checklist: Array<{ item: string; present: boolean; evidence: string }>;
  forbidden: Array<{ item: string; present: boolean }>;
  reason: string;
}

const ZERO_SCORES: CoverVerificationScores = {
  metaphorMatch: 0,
  focalClarity: 0,
  stopsScroll: 0,
  composition: 0,
  colorHarmony: 0,
  polish: 0,
  curiosity: 0,
  thumbnailTest: 0,
  appealAvg: 0,
  overall: 0,
};

/**
 * 3-step verifier for metaphorical cover illustrations:
 * 1. Blind look (image only)
 * 2. Brief compliance (text comparison + image)
 * 3. Appeal check (image only)
 * Pass/fail is decided deterministically in code.
 */
export async function verifyCoverImage(
  imageBuffer: Buffer,
  brief: ArtDirectorBrief | null,
  context: { title: string; category: string },
): Promise<CoverVerificationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      pass: false,
      status: "unverified",
      scores: ZERO_SCORES,
      failedChecks: ["GEMINI_API_KEY not configured"],
      bestImprovement: "",
      hasText: false,
      hasMajorDefects: false,
      sees: "",
      checklist: [],
      forbidden: [],
      reason: "Review unverified (GEMINI_API_KEY not configured)",
    };
  }

  const model =
    process.env.GEMINI_VISION_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const inlineImage = {
    inlineData: {
      mimeType: "image/webp",
      data: imageBuffer.toString("base64"),
    },
  };

  for (let reviewAttempt = 1; reviewAttempt <= 2; reviewAttempt++) {
    try {
      // Step 1: Blind look (image only)
      const step1 = await callGeminiJson(
        endpoint,
        [
          {
            text: `Look ONLY at this image with zero outside context.
1. Describe exactly what you see: main object, its state, background, colors, lighting. Be literal.
2. In one sentence, what topic or story does it suggest?
3. What emotion does it create?
4. Is there ANY text, letters, numbers, logos, or garbled symbols?
5. Are there visual defects? (melted or distorted objects, extra limbs or cables that make no sense, broken geometry, blur on the main subject, duplicated objects, weird faces, artifacts)
Return JSON ONLY: { "sees": string, "suggestedTopic": string, "emotion": string, "hasText": boolean, "defects": string[] }`,
          },
          inlineImage,
        ],
        verifierStep1Schema,
      );

      if (!step1) {
        if (reviewAttempt === 1) {
          console.warn("⚠️ [Metaphor Review] Step 1 failed; retrying review once...");
          continue;
        }
        return {
          pass: false,
          status: "unverified",
          scores: ZERO_SCORES,
          failedChecks: ["Step 1 unavailable after retry"],
          bestImprovement: "",
          hasText: false,
          hasMajorDefects: false,
          sees: "",
          checklist: [],
          forbidden: [],
          reason: "Review unverified (Step 1 unavailable after retry)",
        };
      }

      // Step 2: Brief compliance (text comparison + image)
      const mustContain = brief?.checklist.mustContain ?? [
        `Clear focal subject related to ${context.category}`,
      ];
      const mustNotContain = brief?.checklist.mustNotContain ?? [
        "text",
        "faces",
        "clutter",
      ];
      const expectedReading =
        brief?.checklist.expectedViewerReading ||
        brief?.metaphor.metaphor ||
        context.title;
      const topicKeywords =
        brief?.understanding.topicKeywords.join(", ") || context.category;

      const step2 = await callGeminiJson(
        endpoint,
        [
          {
            text: `You are a strict quality reviewer. Compare the image against the brief.

BRIEF CHECKLIST (mustContain): ${JSON.stringify(mustContain)}
MUST NOT CONTAIN: ${JSON.stringify(mustNotContain)}
EXPECTED VIEWER READING: ${expectedReading}
BLOG TOPIC KEYWORDS: ${topicKeywords}
BLOG CATEGORY: ${context.category}
BLIND VIEWER SAW: ${step1.sees} / understood: ${step1.suggestedTopic}

For EACH mustContain item answer yes/no with a short visible evidence.
For EACH mustNotContain item answer present/absent.
Then judge:
- metaphorMatch (1-10): does the image clearly express the metaphor, and does the blind viewer's topic match the blog topic? A viewer must be able to guess the category (hardware, security, AI, cloud) from the image.
- focalClarity (1-10): is there ONE clear focal subject, noticed in 2 seconds?
Return JSON ONLY: { "checklist": [{"item": string, "present": boolean, "evidence": string}], "forbidden": [{"item": string, "present": boolean}], "metaphorMatch": number, "focalClarity": number, "topicMatches": boolean }`,
          },
          inlineImage,
        ],
        verifierStep2Schema,
      );

      if (!step2) {
        if (reviewAttempt === 1) {
          console.warn("⚠️ [Metaphor Review] Step 2 failed; retrying review once...");
          continue;
        }
        return {
          pass: false,
          status: "unverified",
          scores: ZERO_SCORES,
          failedChecks: ["Step 2 unavailable after retry"],
          bestImprovement: "",
          hasText: step1.hasText,
          hasMajorDefects: false,
          sees: step1.sees,
          checklist: [],
          forbidden: [],
          reason: "Review unverified (Step 2 unavailable after retry)",
        };
      }

      // Step 3: Appeal check (image only)
      const step3 = await callGeminiJson(
        endpoint,
        [
          {
            text: `Act as a typical reader scrolling a feed. Rate this image 1-10 on:
- stopsScroll: would it make you stop and look?
- composition: balance, subject placement, breathing room
- colorHarmony: colors work together, good contrast
- polish: looks professional, not cheap, not obviously AI-glitchy
- curiosity: makes you want to know the story
- thumbnailTest: if shrunk to 300px wide, is the subject still clear?
Also say what ONE change would improve it most.
Return JSON ONLY: { "stopsScroll": number, "composition": number, "colorHarmony": number, "polish": number, "curiosity": number, "thumbnailTest": number, "bestImprovement": string }`,
          },
          inlineImage,
        ],
        verifierStep3Schema,
      );

      if (!step3) {
        if (reviewAttempt === 1) {
          console.warn("⚠️ [Metaphor Review] Step 3 failed; retrying review once...");
          continue;
        }
        return {
          pass: false,
          status: "unverified",
          scores: ZERO_SCORES,
          failedChecks: ["Step 3 unavailable after retry"],
          bestImprovement: "",
          hasText: step1.hasText,
          hasMajorDefects: false,
          sees: step1.sees,
          checklist: step2.checklist,
          forbidden: step2.forbidden,
          reason: "Review unverified (Step 3 unavailable after retry)",
        };
      }

      // Pass rules (decided in code, not by the model)
      const majorDefects = step1.defects.filter(
        (d) => d.trim().length > 0 && !/^(none|no defects|minor\b)/i.test(d.trim()),
      );
      const hasMajorDefects = majorDefects.length > 0;
      const missingItems = step2.checklist.filter((c) => !c.present).map((c) => c.item);
      const forbiddenPresent = step2.forbidden.filter((f) => f.present).map((f) => f.item);
      const appealAvg =
        (step3.stopsScroll +
          step3.composition +
          step3.colorHarmony +
          step3.polish +
          step3.curiosity +
          step3.thumbnailTest) /
        6;

      const failures: string[] = [];
      if (step1.hasText) failures.push("visible text/symbols detected");
      if (hasMajorDefects) failures.push(`defects: ${majorDefects.join(", ")}`);
      if (missingItems.length > 0) failures.push(`missing: ${missingItems.join(", ")}`);
      if (forbiddenPresent.length > 0) failures.push(`forbidden present: ${forbiddenPresent.join(", ")}`);
      if (!step2.topicMatches) failures.push(`topic mismatch (saw "${step1.suggestedTopic}")`);
      if (step2.metaphorMatch < 7) failures.push(`metaphorMatch=${step2.metaphorMatch}/10`);
      if (step2.focalClarity < 7) failures.push(`focalClarity=${step2.focalClarity}/10`);
      if (appealAvg < 7) failures.push(`appealAvg=${appealAvg.toFixed(1)}/10`);
      if (step3.thumbnailTest < 6) failures.push(`thumbnailTest=${step3.thumbnailTest}/10`);

      const pass = failures.length === 0;
      const overall = Math.round((step2.metaphorMatch + step2.focalClarity + appealAvg) / 3);
      const scores: CoverVerificationScores = {
        metaphorMatch: step2.metaphorMatch,
        focalClarity: step2.focalClarity,
        stopsScroll: step3.stopsScroll,
        composition: step3.composition,
        colorHarmony: step3.colorHarmony,
        polish: step3.polish,
        curiosity: step3.curiosity,
        thumbnailTest: step3.thumbnailTest,
        appealAvg: Number(appealAvg.toFixed(2)),
        overall,
      };
      const reason = pass
        ? `Approved (metaphor=${step2.metaphorMatch}, clarity=${step2.focalClarity}, appeal=${appealAvg.toFixed(1)}, thumb=${step3.thumbnailTest})`
        : `${failures.join("; ")}. Improvement: ${step3.bestImprovement}`;

      return {
        pass,
        status: pass ? "verified" : "failed",
        scores,
        failedChecks: failures,
        bestImprovement: step3.bestImprovement,
        hasText: step1.hasText,
        hasMajorDefects,
        sees: step1.sees,
        checklist: step2.checklist,
        forbidden: step2.forbidden,
        reason,
      };
    } catch (err: unknown) {
      if (reviewAttempt === 1) {
        console.warn(
          `⚠️ [Metaphor Review] Vision check error (${(err as Error).message}); retrying review once...`,
        );
        continue;
      }
      console.warn(
        `⚠️ [Metaphor Review] Vision check failed after retry (${(err as Error).message}); marking unverified.`,
      );
      return {
        pass: false,
        status: "unverified",
        scores: ZERO_SCORES,
        failedChecks: ["network/timeout error after retry"],
        bestImprovement: "",
        hasText: false,
        hasMajorDefects: false,
        sees: "",
        checklist: [],
        forbidden: [],
        reason: "Review unverified (network/timeout error after retry)",
      };
    }
  }

  return {
    pass: false,
    status: "unverified",
    scores: ZERO_SCORES,
    failedChecks: ["unverified"],
    bestImprovement: "",
    hasText: false,
    hasMajorDefects: false,
    sees: "",
    checklist: [],
    forbidden: [],
    reason: "Review unverified",
  };
}

/**
 * Compatibility wrapper around verifyCoverImage().
 */
export async function reviewMetaphorImage(
  imageBuffer: Buffer,
  context: MetaphorReviewContext,
): Promise<MetaphorReviewResult> {
  const synthBrief = context.checklist
    ? ({
        understanding: {
          topicKeywords: context.topicKeywords ?? [context.category],
        },
        metaphor: {
          metaphor: context.metaphor ?? context.title,
        },
        checklist: context.checklist,
      } as ArtDirectorBrief)
    : null;

  const res = await verifyCoverImage(imageBuffer, synthBrief, {
    title: context.title,
    category: context.category,
  });

  return {
    pass: res.pass,
    score: res.scores.overall,
    reason: res.reason,
    reviewStatus: res.status === "unverified" ? "unverified" : "verified",
    hasText: res.hasText,
    hasMajorDefects: res.hasMajorDefects,
    reviewerSaw: res.sees,
    failedChecks: res.failedChecks,
    bestImprovement: res.bestImprovement,
    revisedMetaphor: context.metaphor,
  };
}
