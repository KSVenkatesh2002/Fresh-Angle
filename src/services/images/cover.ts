import { generateCloudflareCover } from "./cloudflare";
import { generatePollinationsCover } from "./pollinations";
import { generateImagenCover } from "./imagen";
import { searchPexelsImage } from "./pexels";
import { processImageToWebp, generateDefaultBrandedCover } from "./process";
import {
  reviewGeneratedImage,
  verifyCoverImage,
  CoverVerificationResult,
  CoverVerificationScores,
} from "./review";
import { generateStoryDiagramCover } from "./x-card";
import {
  generateArtBrief,
  reviseArtBrief,
  ArtDirectorBrief,
} from "./art-director";
import { recordUsage } from "@/services/usage/tracker";

export interface CoverAttemptRecord {
  attempt: number;
  brief: ArtDirectorBrief | null;
  blogBuffer: Buffer;
  xBuffer: Buffer;
  verification: CoverVerificationResult;
}

export interface CoverGenerationInput {
  prompt: string;
  keyword: string;
  title: string;
  category: string;
  altText: string;
  summary?: string;
  useDiagram?: boolean;
  onAttempt?: (record: CoverAttemptRecord) => void;
}

export interface GeneratedCoverResult {
  buffer: Buffer;
  xBuffer?: Buffer;
  source: "ai" | "pexels" | "default";
  credit?: string;
  alt: string;
  altText?: string;
  reviewStatus?: "verified" | "low_confidence" | "unverified";
  status?: "verified" | "low_confidence" | "unverified";
  brief?: ArtDirectorBrief | null;
  scores?: CoverVerificationScores;
  attempts?: number;
}

async function toBlogAndXWebp(
  rawBuffer: Buffer,
): Promise<{ blogBuffer: Buffer; xBuffer: Buffer }> {
  const [blogBuffer, xBuffer] = await Promise.all([
    processImageToWebp(rawBuffer, 1200, 630),
    processImageToWebp(rawBuffer, 1200, 675),
  ]);
  return { blogBuffer, xBuffer };
}

/**
 * Generates raw 16:9 AI artwork in priority order: Imagen 3 -> Cloudflare Flux -> Pollinations.
 */
async function generateRawAiArtwork(
  prompt: string,
  options: {
    title: string;
    category: string;
    palette?: string[];
    isFullBriefPrompt?: boolean;
    negativePrompt?: string;
  },
): Promise<Buffer | null> {
  // 1. Google Imagen 3
  if (process.env.GEMINI_API_KEY) {
    try {
      const raw = await generateImagenCover(
        prompt,
        options.palette,
        options.isFullBriefPrompt,
      );
      void recordUsage({ provider: "gemini", kind: "image", images: 1 });
      console.log("✓ [Cover] Generated AI artwork via Google Imagen 3");
      return raw;
    } catch (imagenErr: unknown) {
      console.warn(
        `⚠️ [Cover] Google Imagen 3 failed: ${(imagenErr as Error).message}. Trying Cloudflare Flux...`,
      );
      void recordUsage({ provider: "gemini", kind: "image", isError: true });
    }
  }

  // 2. Cloudflare Workers AI (flux-1-schnell)
  try {
    const raw = await generateCloudflareCover(prompt, {
      title: options.title,
      category: options.category,
      palette: options.palette,
      enhanceWithAi: false,
      isFullBriefPrompt: options.isFullBriefPrompt,
    });
    void recordUsage({ provider: "cloudflare", kind: "image", images: 1 });
    console.log("✓ [Cover] Generated AI artwork via Cloudflare flux-1-schnell");
    return raw;
  } catch (cfErr: unknown) {
    console.warn(
      `⚠️ [Cover] Cloudflare AI failed: ${(cfErr as Error).message}. Trying Pollinations Flux...`,
    );
    void recordUsage({ provider: "cloudflare", kind: "image", isError: true });
  }

  // 3. Pollinations Flux
  try {
    const raw = await generatePollinationsCover(
      prompt,
      options.palette,
      options.isFullBriefPrompt,
      options.negativePrompt,
    );
    console.log("✓ [Cover] Generated AI artwork via Pollinations Flux");
    return raw;
  } catch (polErr: unknown) {
    console.warn(
      `⚠️ [Cover] Pollinations Flux failed: ${(polErr as Error).message}. Falling back to stock/default...`,
    );
    return null;
  }
}

/**
 * Executes the resilient cover image pipeline:
 * - Optional diagram path when useDiagram=true
 * - Default metaphorical illustration:
 *   a) generateMetaphorConcept()
 *   b) Imagen 3 -> Cloudflare Flux -> Pollinations
 *   c) reviewMetaphorImage() with 1 retry using a new concept on failure
 *   d) Pexels stock photo -> Default branded SVG cover
 * Produces both 1200x630 (blog) and 1200x675 (X) WebP buffers.
 */
export async function getCoverImage(
  input: CoverGenerationInput,
): Promise<GeneratedCoverResult> {
  // Optional diagram path (not called by default)
  if (input.useDiagram) {
    try {
      const [diagramBlog, diagramX] = await Promise.all([
        generateStoryDiagramCover({
          title: input.title,
          category: input.category,
          summary: input.summary,
          variant: "blog",
        }),
        generateStoryDiagramCover({
          title: input.title,
          category: input.category,
          summary: input.summary,
          variant: "x",
        }),
      ]);
      const review = await reviewGeneratedImage(diagramBlog, {
        title: input.title,
        category: input.category,
        summary: input.summary,
        originalPrompt: input.title,
      });
      if (review.pass) {
        console.log(
          `✓ [Cover] Generated verified visual diagram (${Math.round(diagramBlog.length / 1024)} KB, score ${review.score}/10)`,
        );
        return {
          buffer: diagramBlog,
          xBuffer: diagramX,
          source: "ai",
          credit: undefined,
          alt: input.altText,
        };
      }
      console.warn(
        `⚠️ [Cover] Visual diagram rejected by review (${review.score}/10): ${review.reason}. Falling back to metaphor AI cover...`,
      );
    } catch (diagErr: unknown) {
      console.warn(
        `⚠️ [Cover] Visual diagram failed (${(diagErr as Error).message}). Falling back to metaphor AI cover...`,
      );
    }
  }

  // a-c) Art Director Brief -> AI Image -> 3-Step Verifier (up to 2 retries = 3 attempts)
  const MAX_RETRIES = 2;
  const candidates: Array<{
    attempt: number;
    brief: ArtDirectorBrief | null;
    blogBuffer: Buffer;
    xBuffer: Buffer;
    alt: string;
    verification: CoverVerificationResult;
  }> = [];

  let lastBrief: ArtDirectorBrief | null = null;
  let lastVerification: CoverVerificationResult | null = null;
  let attemptsRun = 0;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    let brief: ArtDirectorBrief | null = null;
    try {
      brief =
        attempt > 0 && lastBrief
          ? await reviseArtBrief(
              lastBrief,
              lastVerification?.failedChecks ?? [
                lastVerification?.reason || "Did not pass quality bar",
              ],
              {
                sees: lastVerification?.sees,
                bestImprovement: lastVerification?.bestImprovement,
              },
            )
          : await generateArtBrief({
              title: input.title,
              category: input.category,
              content: input.summary || input.title,
            });
      lastBrief = brief;
      console.log(
        `🎨 [Metaphor Attempt ${attempt + 1}/${MAX_RETRIES + 1}] Emotion=${brief.understanding.emotion} | Object="${brief.metaphor.realObjectFromStory}" | Metaphor="${brief.metaphor.metaphor}"`,
      );
    } catch (conceptErr: unknown) {
      console.warn(
        `⚠️ [Metaphor] Brief generation failed (${(conceptErr as Error).message}); using ${attempt === 0 ? "input prompt" : "previous brief"}.`,
      );
    }

    const activeBrief = brief ?? lastBrief;
    const promptToUse = activeBrief?.imagePrompt || input.prompt;
    const paletteToUse = activeBrief
      ? [activeBrief.color.accentColor, activeBrief.color.glowColor]
      : undefined;

    const rawAi = await generateRawAiArtwork(promptToUse, {
      title: input.title,
      category: input.category,
      palette: paletteToUse,
      isFullBriefPrompt: Boolean(activeBrief),
      negativePrompt: activeBrief?.negativePrompt,
    });

    if (!rawAi) {
      break;
    }

    attemptsRun = attempt + 1;
    const { blogBuffer, xBuffer } = await toBlogAndXWebp(rawAi);
    const altText =
      activeBrief?.altText || activeBrief?.understanding.shockingFact || input.altText;

    const verification = await verifyCoverImage(blogBuffer, activeBrief, {
      title: input.title,
      category: input.category,
    });
    lastVerification = verification;

    input.onAttempt?.({
      attempt: attemptsRun,
      brief: activeBrief,
      blogBuffer,
      xBuffer,
      verification,
    });

    if (verification.pass) {
      console.log(
        `✓ [Metaphor Review] Approved on attempt ${attemptsRun} (score ${verification.scores.overall}/10): ${verification.reason}`,
      );
      return {
        buffer: blogBuffer,
        xBuffer,
        source: "ai",
        credit: undefined,
        alt: altText,
        altText,
        reviewStatus: "verified",
        status: "verified",
        brief: activeBrief,
        scores: verification.scores,
        attempts: attemptsRun,
      };
    }

    candidates.push({
      attempt: attemptsRun,
      brief: activeBrief,
      blogBuffer,
      xBuffer,
      alt: altText,
      verification,
    });
    console.warn(
      `⚠️ [Metaphor Review] Attempt ${attemptsRun} failed (${verification.status}, score ${verification.scores.overall}/10): ${verification.reason}`,
    );
  }

  // If no attempt passed, pick highest-scoring clean candidate (no text & no major defects)
  const cleanCandidates = candidates
    .filter((c) => !c.verification.hasText && !c.verification.hasMajorDefects)
    .sort((a, b) => b.verification.scores.overall - a.verification.scores.overall);

  if (cleanCandidates.length > 0) {
    const best = cleanCandidates[0];
    const status =
      best.verification.status === "unverified" ? "unverified" : "low_confidence";
    console.warn(
      `⚠️ [Metaphor Review] No attempt passed; using best defect-free candidate (attempt ${best.attempt}, score ${best.verification.scores.overall}/10, status=${status}).`,
    );
    return {
      buffer: best.blogBuffer,
      xBuffer: best.xBuffer,
      source: "ai",
      credit: undefined,
      alt: best.alt,
      altText: best.alt,
      reviewStatus: status,
      status,
      brief: best.brief,
      scores: best.verification.scores,
      attempts: attemptsRun,
    };
  }

  // d) Last resort 1: Pexels stock search
  try {
    const pexelsResult = await searchPexelsImage(input.keyword);
    const { blogBuffer, xBuffer } = await toBlogAndXWebp(pexelsResult.buffer);
    console.log(
      `✓ [Cover] Fetched Pexels stock photo (${Math.round(blogBuffer.length / 1024)} KB)`,
    );
    void recordUsage({ provider: "pexels", kind: "image", images: 1 });
    const alt = `${input.title} - ${pexelsResult.credit}`;
    return {
      buffer: blogBuffer,
      xBuffer,
      source: "pexels",
      credit: pexelsResult.credit,
      alt,
      altText: alt,
      reviewStatus: "low_confidence",
      status: "low_confidence",
      attempts: attemptsRun,
    };
  } catch (pexelsErr: unknown) {
    console.warn(
      `⚠️ [Cover] Pexels fallback failed: ${(pexelsErr as Error).message}. Using default branded cover...`,
    );
    void recordUsage({ provider: "pexels", kind: "image", isError: true });
  }

  // d) Last resort 2: Default Branded Editorial Image
  const defaultBuffer = await generateDefaultBrandedCover(
    input.title,
    input.category,
  );
  const { blogBuffer, xBuffer } = await toBlogAndXWebp(defaultBuffer);
  console.log(
    `✓ [Cover] Created branded fallback cover (${Math.round(blogBuffer.length / 1024)} KB)`,
  );
  const alt = `${input.title} - Fresh Angle Editorial Cover`;

  return {
    buffer: blogBuffer,
    xBuffer,
    source: "default",
    credit: "Fresh Angle Editorial",
    alt,
    altText: alt,
    reviewStatus: "low_confidence",
    status: "low_confidence",
    attempts: attemptsRun,
  };
}
