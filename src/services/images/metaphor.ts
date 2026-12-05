import {
  artDirectorBriefSchema,
  ArtDirectorBrief,
  generateArtBrief,
  reviseArtBrief,
} from "./art-director";

export { artDirectorBriefSchema, generateArtBrief, reviseArtBrief };
export type { ArtDirectorBrief };

export const STYLE_SUFFIX =
  ", premium editorial illustration, semi-3D, dark navy background (#0B1220), [palette accent] rim lighting, single centered focal subject, shallow depth, clean composition, lots of breathing room, high contrast, 16:9, no text, no letters, no logos, no watermark, no faces";

export interface MetaphorConceptInput {
  title: string;
  category: string;
  summary?: string;
  retryReason?: string;
  previousBrief?: ArtDirectorBrief;
  failedChecks?: string[];
  reviewerSaw?: string;
  bestImprovement?: string;
}

/**
 * Strips any accidental text/logo phrases and appends STYLE_SUFFIX with palette accents.
 * Used when a raw prompt is provided without a full Art Director brief.
 */
export function buildStyledMetaphorPrompt(
  imagePrompt: string,
  palette: string[] = ["cyan", "electric blue"],
): string {
  const sanitized = imagePrompt
    .replace(
      /(with\s+)?(text|words?|letters?|title|headline|writing|logo|watermark)[^,]*/gi,
      "",
    )
    .trim()
    .replace(/[.,;:\s]+$/, "");

  const paletteAccent = palette.join(", ");
  return `${sanitized}${STYLE_SUFFIX.replace("[palette accent]", paletteAccent)}`;
}

/**
 * Compatibility wrapper delegating to generateArtBrief / reviseArtBrief.
 */
export async function generateMetaphorConcept(
  input: MetaphorConceptInput,
): Promise<ArtDirectorBrief> {
  if (input.previousBrief) {
    return reviseArtBrief(
      input.previousBrief,
      input.failedChecks ?? (input.retryReason ? [input.retryReason] : []),
      {
        sees: input.reviewerSaw,
        bestImprovement: input.bestImprovement ?? input.retryReason,
      },
    );
  }
  return generateArtBrief({
    title: input.title,
    category: input.category,
    content: input.summary || input.title,
  });
}
