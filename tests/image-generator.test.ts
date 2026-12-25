import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import { NextRequest } from "next/server";
import {
  DAILY_NEURON_LIMIT,
  USAGE_FILE_PATH,
  estimateNeuronCost,
  getUsageStats,
  recordGeneration,
} from "@/lib/image-generator/usage-tracker";
import { GET, POST } from "@/app/api/image-generator/route";

describe("Local Image Generator Usage Tracker & API", () => {
  let originalUsageFile: string | null = null;

  beforeEach(async () => {
    try {
      originalUsageFile = await fs.readFile(USAGE_FILE_PATH, "utf-8");
    } catch {
      originalUsageFile = null;
    }
    await fs.rm(USAGE_FILE_PATH, { force: true });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (originalUsageFile !== null) {
      await fs.writeFile(USAGE_FILE_PATH, originalUsageFile, "utf-8");
    } else {
      await fs.rm(USAGE_FILE_PATH, { force: true });
    }
  });

  it("estimates 200 neurons for standard 1024x1024 @ 4 steps (~50 images/day)", () => {
    expect(estimateNeuronCost(1024, 1024, 4)).toBe(200);
    expect(DAILY_NEURON_LIMIT / 200).toBe(50);
  });

  it("initializes fresh local JSON tracker and updates neurons life on generation", async () => {
    const initial = await getUsageStats();
    expect(initial.imagesGenerated).toBe(0);
    expect(initial.neuronsRemaining).toBe(10_000);
    expect(initial.estimatedImagesLeft).toBe(50);
    expect(initial.lifePercentage).toBe(100);

    const updated = await recordGeneration({
      prompt: "A futuristic lighthouse in fog",
      width: 1024,
      height: 1024,
      steps: 4,
      neuronsCost: 200,
      durationMs: 3200,
    });

    expect(updated.imagesGenerated).toBe(1);
    expect(updated.neuronsUsed).toBe(200);
    expect(updated.neuronsRemaining).toBe(9800);
    expect(updated.estimatedImagesLeft).toBe(49);
    expect(updated.lifePercentage).toBe(98);
    expect(updated.history[0]?.prompt).toBe("A futuristic lighthouse in fog");
  });

  it("recovers gracefully from corrupted or stale-date JSON files", async () => {
    await fs.writeFile(USAGE_FILE_PATH, "{broken-json", "utf-8");
    const recovered = await getUsageStats();
    expect(recovered.imagesGenerated).toBe(0);
    expect(recovered.neuronsRemaining).toBe(10_000);

    // Stale UTC day should reset automatically
    await fs.writeFile(
      USAGE_FILE_PATH,
      JSON.stringify({
        dateUtc: "2020-01-01",
        imagesGenerated: 45,
        neuronsUsed: 9000,
        history: [],
      }),
      "utf-8",
    );
    const reset = await getUsageStats();
    expect(reset.imagesGenerated).toBe(0);
    expect(reset.neuronsUsed).toBe(0);
  });

  it("returns 400 on invalid prompt or malformed JSON", async () => {
    const badJsonReq = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: "not-json",
    });
    const badJsonRes = await POST(badJsonReq);
    expect(badJsonRes.status).toBe(400);

    const shortPromptReq = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: JSON.stringify({ prompt: "hi" }),
    });
    const shortPromptRes = await POST(shortPromptReq);
    expect(shortPromptRes.status).toBe(400);
  });

  it("returns 503 when Cloudflare credentials are missing", async () => {
    vi.stubEnv("CF_ACCOUNT_ID", "");
    vi.stubEnv("CF_API_TOKEN", "");

    const getRes = await GET();
    const getBody = (await getRes.json()) as { configured: boolean };
    expect(getBody.configured).toBe(false);

    const req = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: JSON.stringify({ prompt: "A crystal mountain at sunrise" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("CF_NOT_CONFIGURED");
  });

  it("maps Cloudflare 429 quota errors cleanly without updating local count", async () => {
    vi.stubEnv("CF_ACCOUNT_ID", "acc-123");
    vi.stubEnv("CF_API_TOKEN", "tok-123");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ errors: [{ message: "Daily neuron quota exceeded" }] }),
        { status: 429, headers: { "content-type": "application/json" } },
      ),
    );

    const req = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: JSON.stringify({ prompt: "A glowing cybernetic owl" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(429);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("CF_QUOTA_OR_RATE_LIMIT");
    expect(body.error).toContain("Daily neuron quota exceeded");

    const stats = await getUsageStats();
    expect(stats.imagesGenerated).toBe(0);
  });

  it("generates PNG data URL for 1:1 without width/height on flux-1-schnell and updates local JSON tracker", async () => {
    vi.stubEnv("CF_ACCOUNT_ID", "acc-123");
    vi.stubEnv("CF_API_TOKEN", "tok-123");

    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ result: { image: fakePng.toString("base64") }, success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const req = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: JSON.stringify({ prompt: "A serene moss garden in Kyoto" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);

    const [, init] = fetchSpy.mock.calls[0]!;
    const sentPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sentPayload).not.toHaveProperty("width");
    expect(sentPayload).not.toHaveProperty("height");
    expect(sentPayload).toEqual({
      prompt: "A serene moss garden in Kyoto",
      steps: 4,
    });

    const body = (await res.json()) as {
      imageDataUrl: string;
      mimeType: string;
      aspectRatio: string;
      width: number;
      height: number;
      steps: number;
      usage: { imagesGenerated: number; estimatedImagesLeft: number };
    };

    expect(body.mimeType).toBe("image/png");
    expect(body.imageDataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(body.aspectRatio).toBe("1:1");
    expect(body.width).toBe(1024);
    expect(body.height).toBe(1024);
    expect(body.steps).toBe(4);
    expect(body.usage.imagesGenerated).toBe(1);
    expect(body.usage.estimatedImagesLeft).toBe(49);
  });

  it("supports 9:16 aspect ratio with very long prompts (>5000 chars) via Leonardo Lucid Origin and rejects >2048 chars on 1:1", async () => {
    vi.stubEnv("CF_ACCOUNT_ID", "acc-123");
    vi.stubEnv("CF_API_TOKEN", "tok-123");

    const squareLongPrompt = "Square prompt ".repeat(200); // ~2,800 chars
    const squareReq = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: JSON.stringify({ prompt: squareLongPrompt, aspectRatio: "1:1", steps: 4 }),
    });
    const squareRes = await POST(squareReq);
    expect(squareRes.status).toBe(400);
    const squareBody = (await squareRes.json()) as { code: string };
    expect(squareBody.code).toBe("PROMPT_TOO_LONG_FOR_SQUARE");

    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(fakePng, {
        status: 200,
        headers: { "content-type": "image/png" },
      }),
    );

    const longPrompt = "Vertical 9:16 tech end card. ".repeat(300); // ~8,700 chars
    const req = new NextRequest("http://localhost:3000/api/image-generator", {
      method: "POST",
      body: JSON.stringify({ prompt: longPrompt, aspectRatio: "9:16", steps: 4 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toContain("@cf/leonardo/lucid-origin");
    const sentPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sentPayload.width).toBe(768);
    expect(sentPayload.height).toBe(1344);
    expect(sentPayload.steps).toBe(4);

    const body = (await res.json()) as {
      aspectRatio: string;
      width: number;
      height: number;
    };
    expect(body.aspectRatio).toBe("9:16");
    expect(body.width).toBe(768);
    expect(body.height).toBe(1344);
  });
});

