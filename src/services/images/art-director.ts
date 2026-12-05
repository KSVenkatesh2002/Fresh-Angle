import { z } from "zod";
import { defaultAiChain } from "@/services/ai/fallback";

export const artDirectorBriefSchema = z.object({
  understanding: z.object({
    whatHappened: z.string().min(10),
    whoIsAffected: z.string().min(5),
    shockingFact: z.string().min(10),
    emotion: z.enum(["fear", "curiosity", "urgency", "awe", "relief", "warning"]),
    topicKeywords: z.array(z.string().min(2)).min(3).max(5),
  }),
  metaphor: z.object({
    metaphor: z.string().min(10),
    whyItWorks: z.string().min(10),
    realObjectFromStory: z.string().min(2),
    bannedCliches: z.array(z.string()).min(1),
  }),
  scene: z.object({
    mainSubject: z.string().min(15),
    mainSubjectSize: z.string().min(2),
    secondaryElement: z.string().min(2),
    surfaceBackground: z.string().min(10),
    depthLayers: z.object({
      foreground: z.string().min(3),
      middle: z.string().min(3),
      background: z.string().min(3),
    }),
  }),
  composition: z.object({
    aspect: z.string().min(3),
    subjectPosition: z.string().min(5),
    cameraAngle: z.string().min(5),
    lensDepth: z.string().min(5),
    negativeSpace: z.string().min(5),
    cropSafety: z.string().min(5),
  }),
  color: z.object({
    backgroundColor: z.string().min(4),
    primaryColor: z.string().min(4),
    accentColor: z.string().min(4),
    glowColor: z.string().min(4),
    usageNotes: z.string().optional(),
  }),
  lightingStyle: z.object({
    keyLight: z.string().min(5),
    rimLight: z.string().min(5),
    glowSource: z.string().min(5),
    shadows: z.string().min(3),
    medium: z.string().min(5),
    detailLevel: z.string().min(5),
  }),
  checklist: z.object({
    mustContain: z.array(z.string().min(3)).min(4).max(6),
    mustNotContain: z.array(z.string().min(2)).min(2),
    expectedViewerReading: z.string().min(10),
  }),
  imagePrompt: z.string().min(40),
  negativePrompt: z.union([z.string(), z.array(z.string())]).transform((v) =>
    Array.isArray(v) ? v.join(", ") : v,
  ),
  altText: z.string().min(10),
});

export type ArtDirectorBrief = z.infer<typeof artDirectorBriefSchema>;

const ART_DIRECTOR_SYSTEM = `You are the art director of a tech/security publication. You have read the blog post. You are the ONLY one who knows what it says, so you must decide every visual detail yourself. The image model that receives your brief has no knowledge of the blog and must not have to assume anything.

Your task: design ONE metaphorical cover illustration for this post, and return a complete brief as JSON. Be specific and concrete in every field. Never write vague words like "futuristic", "abstract", "techy", "cool" or "dramatic" without saying exactly what they look like.

The image must contain NO text, letters, numbers, logos, UI screens or human faces. It must be a metaphor, not a diagram or infographic.`;

/**
 * Generates a full Part A-H Art Director brief from title, category, and up to 3000 chars of content.
 */
export async function generateArtBrief(input: {
  title: string;
  category: string;
  content: string;
}): Promise<ArtDirectorBrief> {
  const prompt = `BLOG TITLE: ${input.title}
CATEGORY: ${input.category}
FULL CONTENT / SUMMARY: ${input.content.slice(0, 3000) || input.title}

Work through these parts in order and return JSON ONLY.

PART A: UNDERSTAND THE BLOG
- whatHappened: 2 simple sentences.
- whoIsAffected: who, and why a normal reader should care.
- shockingFact: the single most surprising or emotional fact.
- emotion: fear | curiosity | urgency | awe | relief | warning.
- topicKeywords: 3-5 words that identify the topic (e.g. router, backdoor, VPN).

PART B: THE METAPHOR
- metaphor: ONE idea that symbolizes the shockingFact.
- whyItWorks: 1 sentence on how a viewer connects it to the blog.
- realObjectFromStory: the real, concrete object from the story (router, chip, server, phone, lock, cable...) that must appear, so the topic is recognizable.
- bannedCliches: list what you are avoiding (glowing cubes, floating islands, neon swirls, brain-of-circuits, hooded hacker, abstract shapes).

PART C: THE SCENE (describe exactly what is in the frame)
- mainSubject: exact appearance, material, color, condition, and what state it is in (e.g. "a matte white 5G router, slightly open at the base, with a thin red light leaking from inside").
- mainSubjectSize: percentage of frame height it occupies (40-60%).
- secondaryElement: at most ONE supporting element that strengthens the metaphor, with exact appearance and position. Or "none".
- surfaceBackground: exact description (e.g. "smooth dark navy gradient, no objects, no horizon").
- depthLayers: { foreground, middle, background }, one line each.

PART D: COMPOSITION
- aspect: "16:9".
- subjectPosition: exact (e.g. "centered horizontally, vertically slightly below the middle").
- cameraAngle: e.g. "eye level, slight 15 degree top-down".
- lensDepth: e.g. "50mm, shallow depth of field, background softly blurred".
- negativeSpace: where the empty space is and how much (e.g. "25% empty on each side").
- cropSafety: everything important must stay inside the central 70% of width and height, because the image will be cropped to 1200x630 and 1200x675.

PART E: COLOR (give hex codes)
- backgroundColor, primaryColor (subject), accentColor (the emotion color), glowColor, and usageNotes for what each is used for.
- Mood mapping: fear/warning = red-orange accent, curiosity = violet or cyan, relief = green, awe = blue-gold.
- Keep the brand base: dark navy (#0B1220) background unless the metaphor clearly needs otherwise.

PART F: LIGHTING AND STYLE
- keyLight: direction and color.
- rimLight: color and which edge.
- glowSource: exactly what glows and how strongly.
- shadows: soft or hard, direction.
- medium: e.g. "premium semi-3D editorial illustration, smooth materials, subtle grain".
- detailLevel: e.g. "clean and minimal, 1 subject, no clutter".

PART G: CHECKLIST (used later to verify the image)
- mustContain: 4-6 specific, visible, checkable items (e.g. "a router is clearly recognizable", "red light is coming out of the router", "dark navy background", "only one main object").
- mustNotContain: text, faces, extra objects, clutter, plus anything that would change the meaning.
- expectedViewerReading: one sentence on what a viewer who has NOT read the blog should guess from the image alone.

PART H: FINAL OUTPUT FIELDS
- imagePrompt: ONE paragraph of 70-110 words, assembled in this order: main subject and its state -> secondary element -> background -> composition and position -> camera -> colors with hex codes -> lighting -> style -> "no text, no letters, no logos, no faces, no watermark". Use only details you decided above. Add nothing new.
- negativePrompt: list of things to avoid.
- altText: one plain sentence describing the image for accessibility.

Return JSON ONLY with keys: understanding, metaphor, scene, composition, color, lightingStyle, checklist, imagePrompt, negativePrompt, altText.`;

  const { data } = await defaultAiChain.generateValidatedJson(
    {
      system: ART_DIRECTOR_SYSTEM,
      prompt,
      temperature: 0.5,
      maxTokens: 1600,
    },
    artDirectorBriefSchema,
  );

  return data;
}

/**
 * Revises a failed Art Director brief using failed checks and blind reviewer notes.
 */
export async function reviseArtBrief(
  previousBrief: ArtDirectorBrief,
  failedChecks: string[],
  reviewerNotes: { sees?: string; bestImprovement?: string },
): Promise<ArtDirectorBrief> {
  const prompt = `Your previous brief produced an image that failed review.
PREVIOUS BRIEF: ${JSON.stringify(previousBrief)}
FAILED CHECKS: ${failedChecks.length > 0 ? failedChecks.join("; ") : "Did not meet quality bar"}
REVIEWER SAW: ${reviewerNotes.sees || "Not captured"}
REVIEWER SUGGESTION: ${reviewerNotes.bestImprovement || "Simplify and clarify the focal subject"}
Fix ONLY the parts that caused the failure. If the metaphor itself was not understood, choose a simpler, more literal metaphor. Return the full updated JSON brief.`;

  const { data } = await defaultAiChain.generateValidatedJson(
    {
      system: ART_DIRECTOR_SYSTEM,
      prompt,
      temperature: 0.5,
      maxTokens: 1600,
    },
    artDirectorBriefSchema,
  );

  return data;
}

