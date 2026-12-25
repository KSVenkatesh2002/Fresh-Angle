import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  estimateNeuronCost,
  getUsageStats,
  recordGeneration,
} from "@/lib/image-generator/usage-tracker";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_SQUARE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const ASPECT_RATIO_MODEL = "@cf/leonardo/lucid-origin";
const REQUEST_TIMEOUT_MS = 55_000;
const SQUARE_MAX_PROMPT_LENGTH = 2048;
const MAX_PROMPT_LENGTH = 20000;

const ASPECT_RATIO_DIMENSIONS = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1344, height: 768 },
  "9:16": { width: 768, height: 1344 },
  "4:3": { width: 1152, height: 896 },
  "3:4": { width: 896, height: 1152 },
} as const;

type AspectRatio = keyof typeof ASPECT_RATIO_DIMENSIONS;

const generateRequestSchema = z.object({
  prompt: z
    .string({ required_error: "Prompt is required." })
    .trim()
    .min(3, "Prompt must be at least 3 characters long.")
    .max(
      MAX_PROMPT_LENGTH,
      `Prompt must be ${MAX_PROMPT_LENGTH.toLocaleString()} characters or fewer.`,
    ),
  aspectRatio: z
    .enum(["1:1", "16:9", "9:16", "4:3", "3:4"])
    .default("1:1"),
  steps: z.number().int().min(1).max(8).default(4),
  seed: z.number().int().min(0).max(2_147_483_647).optional(),
});

function getCloudflareConfig(): {
  accountId: string;
  apiToken: string;
  model: string;
  configured: boolean;
} {
  const accountId = (process.env.CF_ACCOUNT_ID || "").trim();
  const apiToken = (process.env.CF_API_TOKEN || "").trim();
  const model = (process.env.CF_IMAGE_MODEL || DEFAULT_SQUARE_MODEL).trim();

  const isPlaceholder = (val: string) =>
    !val ||
    val.startsWith("your_") ||
    val === "dummy-cf-account" ||
    val === "dummy-cf-token";

  return {
    accountId,
    apiToken,
    model,
    configured: !isPlaceholder(accountId) && !isPlaceholder(apiToken),
  };
}

function buildModelRequest(
  aspectRatio: AspectRatio,
  prompt: string,
  steps: number,
  seed: number | undefined,
  configuredSquareModel: string,
): {
  model: string;
  width: number;
  height: number;
  payload: Record<string, unknown>;
} {
  const { width, height } = ASPECT_RATIO_DIMENSIONS[aspectRatio];

  // flux-1-schnell on Cloudflare Workers AI only accepts { prompt, steps, seed }
  // and rejects width/height properties with "Additional or unevaluated properties '/width, /height' not allowed".
  if (aspectRatio === "1:1" && configuredSquareModel.includes("flux-1-schnell")) {
    const payload: Record<string, unknown> = {
      prompt,
      steps,
    };
    if (typeof seed === "number") {
      payload.seed = seed;
    }
    return {
      model: configuredSquareModel,
      width,
      height,
      payload,
    };
  }

  // Non-1:1 aspect ratios route to Leonardo Lucid Origin which natively accepts width, height & steps
  const targetModel =
    aspectRatio === "1:1" ? configuredSquareModel : ASPECT_RATIO_MODEL;
  const payload: Record<string, unknown> = {
    prompt,
    width,
    height,
    steps,
  };
  if (typeof seed === "number") {
    payload.seed = seed;
  }

  return {
    model: targetModel,
    width,
    height,
    payload,
  };
}

function detectImageMimeType(buffer: Buffer, fallback = "image/png"): string {
  if (buffer.length >= 4) {
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return "image/png";
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    ) {
      return "image/webp";
    }
  }
  return fallback;
}

function parseCloudflareErrorMessage(status: number, rawBody: string): {
  message: string;
  code: string;
} {
  let detail = "";
  try {
    const parsed = JSON.parse(rawBody) as {
      errors?: Array<{ message?: string; code?: number }>;
      message?: string;
    };
    if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
      detail = parsed.errors
        .map((e) => e.message)
        .filter(Boolean)
        .join("; ");
    } else if (parsed.message) {
      detail = parsed.message;
    }
  } catch {
    detail = rawBody.slice(0, 200).trim();
  }

  if (status === 401 || status === 403) {
    return {
      code: "CF_AUTH_ERROR",
      message:
        "Cloudflare authentication failed. Please check CF_ACCOUNT_ID and CF_API_TOKEN in your .env file (ensure the token has Workers AI Read/Edit permissions).",
    };
  }

  if (status === 429 || /quota|limit|neuron|exceeded/i.test(detail)) {
    return {
      code: "CF_QUOTA_OR_RATE_LIMIT",
      message:
        detail ||
        "Cloudflare rate limit or daily 10,000 Neuron free quota reached. Quota resets at 00:00 UTC.",
    };
  }

  if (status === 400) {
    return {
      code: "CF_BAD_REQUEST",
      message:
        detail ||
        "Cloudflare rejected the prompt or parameters. Try rephrasing your prompt.",
    };
  }

  if (status >= 500) {
    return {
      code: "CF_UPSTREAM_ERROR",
      message:
        "Cloudflare Workers AI is temporarily unavailable. Please try again in a few seconds.",
    };
  }

  return {
    code: "CF_REQUEST_FAILED",
    message: detail || `Cloudflare AI returned status ${status}.`,
  };
}

export async function GET(): Promise<NextResponse> {
  try {
    const config = getCloudflareConfig();
    const usage = await getUsageStats();

    return NextResponse.json({
      configured: config.configured,
      model: config.model,
      aspectRatioModel: ASPECT_RATIO_MODEL,
      usage,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to read local usage tracking file.",
        code: "USAGE_READ_ERROR",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = Date.now();

  let rawJson: unknown;
  try {
    rawJson = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Invalid JSON request body.",
        code: "INVALID_JSON",
      },
      { status: 400 },
    );
  }

  const parsedInput = generateRequestSchema.safeParse(rawJson);
  if (!parsedInput.success) {
    const firstIssue = parsedInput.error.issues[0];
    return NextResponse.json(
      {
        error: firstIssue?.message || "Invalid generation parameters.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 },
    );
  }

  const { prompt, aspectRatio, steps, seed } = parsedInput.data;
  const config = getCloudflareConfig();

  if (
    aspectRatio === "1:1" &&
    config.model.includes("flux-1-schnell") &&
    prompt.length > SQUARE_MAX_PROMPT_LENGTH
  ) {
    return NextResponse.json(
      {
        error: `1:1 (FLUX.1 schnell) supports up to ${SQUARE_MAX_PROMPT_LENGTH.toLocaleString()} characters. Shorten the prompt or switch to 16:9, 9:16, 4:3, or 3:4 (up to ${MAX_PROMPT_LENGTH.toLocaleString()} characters).`,
        code: "PROMPT_TOO_LONG_FOR_SQUARE",
      },
      { status: 400 },
    );
  }

  if (!config.configured) {
    return NextResponse.json(
      {
        error:
          "Cloudflare credentials are missing. Set CF_ACCOUNT_ID and CF_API_TOKEN in your .env or .env.local file and restart the dev server.",
        code: "CF_NOT_CONFIGURED",
      },
      { status: 503 },
    );
  }

  const { model, width, height, payload } = buildModelRequest(
    aspectRatio,
    prompt,
    steps,
    seed,
    config.model,
  );

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/ai/run/${model}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const cfResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!cfResponse.ok) {
      const errBody = await cfResponse.text().catch(() => "");
      const mapped = parseCloudflareErrorMessage(cfResponse.status, errBody);
      return NextResponse.json(
        { error: mapped.message, code: mapped.code },
        {
          status:
            cfResponse.status === 429
              ? 429
              : cfResponse.status >= 500
                ? 502
                : 400,
        },
      );
    }

    const contentType = cfResponse.headers.get("content-type") || "";
    let imageBuffer: Buffer | null = null;

    if (contentType.includes("image/")) {
      const arrayBuf = await cfResponse.arrayBuffer();
      imageBuffer = Buffer.from(arrayBuf);
    } else {
      const json = (await cfResponse.json().catch(() => null)) as {
        result?: { image?: string };
        success?: boolean;
        errors?: Array<{ message?: string }>;
      } | null;

      if (json?.result?.image && typeof json.result.image === "string") {
        imageBuffer = Buffer.from(json.result.image, "base64");
      } else if (json?.errors?.length) {
        return NextResponse.json(
          {
            error:
              json.errors
                .map((e) => e.message)
                .filter(Boolean)
                .join("; ") || "Cloudflare returned an error.",
            code: "CF_API_ERROR",
          },
          { status: 400 },
        );
      }
    }

    if (!imageBuffer || imageBuffer.length === 0) {
      return NextResponse.json(
        {
          error: "Cloudflare AI returned an empty or unreadable image response.",
          code: "EMPTY_IMAGE_RESPONSE",
        },
        { status: 502 },
      );
    }

    const mimeType = detectImageMimeType(
      imageBuffer,
      contentType.includes("image/")
        ? contentType.split(";")[0].trim()
        : "image/png",
    );
    const base64 = imageBuffer.toString("base64");
    const imageDataUrl = `data:${mimeType};base64,${base64}`;
    const durationMs = Date.now() - startedAt;
    const neuronsCost = estimateNeuronCost(width, height, steps);

    const usage = await recordGeneration({
      prompt,
      width,
      height,
      steps,
      neuronsCost,
      durationMs,
    });

    return NextResponse.json({
      imageDataUrl,
      mimeType,
      aspectRatio,
      width,
      height,
      steps,
      durationMs,
      neuronsCost,
      model,
      usage,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return NextResponse.json(
        {
          error:
            "Request timed out after 55 seconds while waiting for Cloudflare AI. Please try again.",
          code: "CF_TIMEOUT",
        },
        { status: 504 },
      );
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `Network error calling Cloudflare AI: ${error.message}`
            : "Unexpected network error while generating image.",
        code: "NETWORK_ERROR",
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
