import { describe, it, expect, vi, beforeEach } from "vitest";
import { getCoverImage } from "@/services/images/cover";

vi.mock("@/services/images/cloudflare", () => ({
  generateCloudflareCover: vi.fn(),
}));

vi.mock("@/services/images/pollinations", () => ({
  generatePollinationsCover: vi.fn(),
}));

vi.mock("@/services/images/imagen", () => ({
  generateImagenCover: vi.fn(),
}));

vi.mock("@/services/images/pexels", () => ({
  searchPexelsImage: vi.fn(),
}));

vi.mock("@/services/images/process", () => ({
  processImageToWebp: vi.fn().mockImplementation(async (buf: Buffer) => buf),
  generateDefaultBrandedCover: vi.fn().mockImplementation(async () => Buffer.from("BRANDED_COVER")),
}));

vi.mock("@/services/images/art-director", () => ({
  generateArtBrief: vi.fn(),
  reviseArtBrief: vi.fn(),
}));

vi.mock("@/services/images/metaphor", () => ({
  generateMetaphorConcept: vi.fn(),
  buildStyledMetaphorPrompt: vi.fn((p: string) => p),
  STYLE_SUFFIX: ", styled",
}));

vi.mock("@/services/images/review", () => ({
  reviewGeneratedImage: vi.fn().mockResolvedValue({
    pass: true,
    score: 9,
    reason: "Clean diagram",
  }),
  verifyCoverImage: vi.fn().mockResolvedValue({
    pass: true,
    status: "verified",
    scores: {
      metaphorMatch: 9,
      focalClarity: 9,
      stopsScroll: 9,
      composition: 9,
      colorHarmony: 9,
      polish: 9,
      curiosity: 9,
      thumbnailTest: 9,
      appealAvg: 9,
      overall: 9,
    },
    failedChecks: [],
    bestImprovement: "None",
    hasText: false,
    hasMajorDefects: false,
    sees: "A glowing silicon wafer",
    checklist: [],
    forbidden: [],
    reason: "Clear focal metaphor",
  }),
  reviewMetaphorImage: vi.fn().mockResolvedValue({
    pass: true,
    score: 9,
    reviewStatus: "verified",
    hasText: false,
    hasMajorDefects: false,
    reason: "Clear focal metaphor",
  }),
}));

vi.mock("@/services/usage/tracker", () => ({
  recordUsage: vi.fn().mockResolvedValue(undefined),
}));

import { generateCloudflareCover } from "@/services/images/cloudflare";
import { generatePollinationsCover } from "@/services/images/pollinations";
import { generateImagenCover } from "@/services/images/imagen";
import { searchPexelsImage } from "@/services/images/pexels";
import { generateArtBrief, reviseArtBrief } from "@/services/images/art-director";
import { verifyCoverImage } from "@/services/images/review";

function makeBrief(altText: string, metaphor: string, imagePrompt: string) {
  return {
    understanding: {
      whatHappened: "A photonic chip doubled inference throughput.",
      whoIsAffected: "AI hardware engineers.",
      shockingFact: altText,
      emotion: "curiosity",
      topicKeywords: ["chip", "photonic", "silicon"],
    },
    metaphor: {
      metaphor,
      whyItWorks: "Shows optical speed on silicon.",
      realObjectFromStory: "silicon wafer",
      bannedCliches: ["glowing cubes", "floating islands"],
    },
    scene: {
      mainSubject: imagePrompt,
      mainSubjectSize: "50%",
      secondaryElement: "none",
      surfaceBackground: "dark navy #0B1220",
      depthLayers: { foreground: "wafer edge", middle: "beam", background: "navy" },
    },
    composition: {
      aspect: "16:9",
      subjectPosition: "centered",
      cameraAngle: "eye level",
      lensDepth: "50mm shallow",
      negativeSpace: "25% sides",
      cropSafety: "central 70%",
    },
    color: {
      backgroundColor: "#0B1220",
      primaryColor: "#1E293B",
      accentColor: "#06B6D4",
      glowColor: "#22D3EE",
    },
    lightingStyle: {
      keyLight: "top-left cool",
      rimLight: "cyan right edge",
      glowSource: "optical beam",
      shadows: "soft",
      medium: "semi-3D editorial illustration",
      detailLevel: "clean minimal",
    },
    checklist: {
      mustContain: ["silicon wafer", "cyan beam", "dark navy background", "single subject"],
      mustNotContain: ["text", "faces"],
      expectedViewerReading: "Optical silicon hardware breakthrough.",
    },
    imagePrompt,
    negativePrompt: "text, faces, logos",
    altText,
  };
}

describe("Resilient Multi-Provider Cover Image Engine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-gemini-key";
    (generateArtBrief as any).mockResolvedValue(
      makeBrief(
        "A silicon chip with glowing optical pathways.",
        "A silicon wafer split by a beam of light",
        "A silicon wafer illuminated by a focused cyan beam",
      ),
    );
  });

  const sampleInput = {
    prompt: "An intricate micro-photograph of a photonic quantum silicon die",
    keyword: "photonic quantum chip",
    title: "Optical Quantum Computing Breakthrough",
    category: "Hardware & Silicon",
    altText: "Photonic quantum processor silicon die with waveguide paths",
  };

  it("prioritizes Google Imagen 3 when available and returns both blog and X buffers", async () => {
    (generateImagenCover as any).mockResolvedValueOnce(Buffer.from("IMAGEN_IMAGE"));

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("ai");
    expect(result.buffer.toString()).toBe("IMAGEN_IMAGE");
    expect(result.xBuffer?.toString()).toBe("IMAGEN_IMAGE");
    expect(result.alt).toBe("A silicon chip with glowing optical pathways.");
    expect(generateImagenCover).toHaveBeenCalledTimes(1);
    expect(generateCloudflareCover).not.toHaveBeenCalled();
  });

  it("falls back to Cloudflare flux-1-schnell if Imagen 3 fails", async () => {
    (generateImagenCover as any).mockRejectedValueOnce(new Error("Imagen error"));
    (generateCloudflareCover as any).mockResolvedValueOnce(Buffer.from("CLOUDFLARE_IMAGE"));

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("ai");
    expect(result.buffer.toString()).toBe("CLOUDFLARE_IMAGE");
    expect(generateCloudflareCover).toHaveBeenCalledTimes(1);
    expect(generatePollinationsCover).not.toHaveBeenCalled();
  });

  it("falls back to Pollinations Flux-Dev if Imagen 3 and Cloudflare fail", async () => {
    (generateImagenCover as any).mockRejectedValueOnce(new Error("Imagen error"));
    (generateCloudflareCover as any).mockRejectedValueOnce(new Error("CF rate limited"));
    (generatePollinationsCover as any).mockResolvedValueOnce(Buffer.from("POLLINATIONS_IMAGE"));

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("ai");
    expect(result.buffer.toString()).toBe("POLLINATIONS_IMAGE");
    expect(generatePollinationsCover).toHaveBeenCalledTimes(1);
    expect(searchPexelsImage).not.toHaveBeenCalled();
  });

  it("falls back to Pexels if all AI synthesis providers fail", async () => {
    (generateImagenCover as any).mockRejectedValueOnce(new Error("Imagen error"));
    (generateCloudflareCover as any).mockRejectedValueOnce(new Error("CF error"));
    (generatePollinationsCover as any).mockRejectedValueOnce(new Error("Pollinations error"));
    (searchPexelsImage as any).mockResolvedValueOnce({
      buffer: Buffer.from("PEXELS_IMAGE"),
      credit: "Photo by Jane Doe on Pexels",
    });

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("pexels");
    expect(result.credit).toContain("Pexels");
    expect(result.buffer.toString()).toBe("PEXELS_IMAGE");
  });

  it("falls back to Default Branded Editorial vector if Pexels also fails", async () => {
    (generateImagenCover as any).mockRejectedValueOnce(new Error("Imagen error"));
    (generateCloudflareCover as any).mockRejectedValueOnce(new Error("CF error"));
    (generatePollinationsCover as any).mockRejectedValueOnce(new Error("Pollinations error"));
    (searchPexelsImage as any).mockRejectedValueOnce(new Error("Pexels 404"));

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("default");
    expect(result.credit).toBe("Fresh Angle Editorial");
    expect(result.buffer.toString()).toBe("BRANDED_COVER");
  });

  it("retries once with a new metaphor concept when reviewMetaphorImage rejects the first image", async () => {
    (generateImagenCover as any)
      .mockResolvedValueOnce(Buffer.from("WEAK_IMAGE"))
      .mockResolvedValueOnce(Buffer.from("IMPROVED_IMAGE"));
    (verifyCoverImage as any)
      .mockResolvedValueOnce({
        pass: false,
        status: "failed",
        scores: { overall: 4, metaphorMatch: 4, focalClarity: 5, stopsScroll: 4, composition: 5, colorHarmony: 5, polish: 4, curiosity: 4, thumbnailTest: 4, appealAvg: 4.3 },
        hasText: true,
        hasMajorDefects: false,
        failedChecks: ["visible text/symbols detected"],
        sees: "a blurred chip with random letters",
        bestImprovement: "Remove text and center a clean optical prism",
        checklist: [],
        forbidden: [],
        reason: "Visible garbled text",
      })
      .mockResolvedValueOnce({
        pass: true,
        status: "verified",
        scores: { overall: 9, metaphorMatch: 9, focalClarity: 9, stopsScroll: 9, composition: 9, colorHarmony: 9, polish: 9, curiosity: 9, thumbnailTest: 9, appealAvg: 9 },
        hasText: false,
        hasMajorDefects: false,
        failedChecks: [],
        sees: "a clean glass prism",
        bestImprovement: "None",
        checklist: [],
        forbidden: [],
        reason: "Approved",
      });
    (generateArtBrief as any).mockResolvedValueOnce(
      makeBrief("Initial idea", "Initial metaphor", "Initial prompt"),
    );
    (reviseArtBrief as any).mockResolvedValueOnce(
      makeBrief(
        "Clean single optical prism on a silicon die.",
        "A glass prism splitting light onto a silicon die",
        "A clean glass prism resting on a silicon die",
      ),
    );

    const result = await getCoverImage({
      ...sampleInput,
      summary: "New photonic chip doubles inference throughput using optical waveguides.",
    });

    expect(result.source).toBe("ai");
    expect(result.reviewStatus).toBe("verified");
    expect(result.buffer.toString()).toBe("IMPROVED_IMAGE");
    expect(result.alt).toBe("Clean single optical prism on a silicon die.");
    expect(generateArtBrief).toHaveBeenCalledTimes(1);
    expect(reviseArtBrief).toHaveBeenCalledTimes(1);
    expect(generateImagenCover).toHaveBeenCalledTimes(2);
  });

  it("retries up to 2 times and picks highest-scoring clean candidate as low_confidence if none pass", async () => {
    (generateImagenCover as any)
      .mockResolvedValueOnce(Buffer.from("ATTEMPT_1"))
      .mockResolvedValueOnce(Buffer.from("ATTEMPT_2_BEST"))
      .mockResolvedValueOnce(Buffer.from("ATTEMPT_3"));

    (reviseArtBrief as any).mockResolvedValue(
      makeBrief("Revised idea", "Revised metaphor", "Revised prompt"),
    );

    (verifyCoverImage as any)
      .mockResolvedValueOnce({
        pass: false,
        status: "failed",
        scores: { overall: 5, metaphorMatch: 5, focalClarity: 6, stopsScroll: 5, composition: 5, colorHarmony: 5, polish: 5, curiosity: 5, thumbnailTest: 5, appealAvg: 5 },
        hasText: false,
        hasMajorDefects: false,
        failedChecks: ["appealAvg=5.0/10"],
        sees: "chip",
        bestImprovement: "Improve lighting",
        checklist: [],
        forbidden: [],
        reason: "Low appeal",
      })
      .mockResolvedValueOnce({
        pass: false,
        status: "failed",
        scores: { overall: 8, metaphorMatch: 8, focalClarity: 8, stopsScroll: 8, composition: 8, colorHarmony: 8, polish: 8, curiosity: 8, thumbnailTest: 5, appealAvg: 7.5 },
        hasText: false,
        hasMajorDefects: false,
        failedChecks: ["thumbnailTest=5/10"],
        sees: "chip",
        bestImprovement: "Zoom in",
        checklist: [],
        forbidden: [],
        reason: "Thumbnail test 5/10",
      })
      .mockResolvedValueOnce({
        pass: false,
        status: "failed",
        scores: { overall: 6, metaphorMatch: 6, focalClarity: 7, stopsScroll: 6, composition: 6, colorHarmony: 6, polish: 6, curiosity: 6, thumbnailTest: 6, appealAvg: 6 },
        hasText: false,
        hasMajorDefects: false,
        failedChecks: ["metaphorMatch=6/10"],
        sees: "chip",
        bestImprovement: "Clarify",
        checklist: [],
        forbidden: [],
        reason: "Metaphor match 6/10",
      });

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("ai");
    expect(result.reviewStatus).toBe("low_confidence");
    expect(result.buffer.toString()).toBe("ATTEMPT_2_BEST");
    expect(generateImagenCover).toHaveBeenCalledTimes(3);
  });

  it("falls back to Pexels when all 3 AI attempts have text or major defects", async () => {
    (generateImagenCover as any)
      .mockResolvedValueOnce(Buffer.from("BAD_1"))
      .mockResolvedValueOnce(Buffer.from("BAD_2"))
      .mockResolvedValueOnce(Buffer.from("BAD_3"));

    (reviseArtBrief as any).mockResolvedValue(
      makeBrief("Revised idea", "Revised metaphor", "Revised prompt"),
    );

    (verifyCoverImage as any).mockResolvedValue({
      pass: false,
      status: "failed",
      scores: { overall: 4, metaphorMatch: 4, focalClarity: 4, stopsScroll: 4, composition: 4, colorHarmony: 4, polish: 4, curiosity: 4, thumbnailTest: 4, appealAvg: 4 },
      hasText: true,
      hasMajorDefects: false,
      failedChecks: ["visible text/symbols detected"],
      sees: "text",
      bestImprovement: "Remove text",
      checklist: [],
      forbidden: [],
      reason: "Visible text detected",
    });

    (searchPexelsImage as any).mockResolvedValueOnce({
      buffer: Buffer.from("PEXELS_FALLBACK"),
      credit: "Photo by Alex on Pexels",
    });

    const result = await getCoverImage(sampleInput);

    expect(result.source).toBe("pexels");
    expect(result.reviewStatus).toBe("low_confidence");
    expect(result.buffer.toString()).toBe("PEXELS_FALLBACK");
  });
});
