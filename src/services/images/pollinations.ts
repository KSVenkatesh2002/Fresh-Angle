import { fetchWithRetry } from "@/lib/utils/http";
import { PIPELINE_CONFIG } from "@/config/pipeline";
import { buildStyledMetaphorPrompt } from "./metaphor";

/**
 * Generates an editorial cover image using the free Pollinations Flux-Dev API.
 * Uses 1344x768 (16:9) resolution, nologo=true, and Flux model.
 */
export async function generatePollinationsCover(
  prompt: string,
  palette?: string[],
  isFullBriefPrompt?: boolean,
  negativePrompt?: string,
): Promise<Buffer> {
  const finalPrompt = isFullBriefPrompt
    ? prompt.trim()
    : buildStyledMetaphorPrompt(prompt, palette);

  const seed = Math.floor(Math.random() * 1000000);
  const encodedPrompt = encodeURIComponent(finalPrompt);
  const negQuery = negativePrompt
    ? `&negative=${encodeURIComponent(negativePrompt)}`
    : "";
  const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1344&height=768&model=flux&nologo=true&seed=${seed}${negQuery}`;

  console.log(`🎨 [Pollinations AI] Requesting Flux cover: "${finalPrompt.slice(0, 90)}..."`);

  const response = await fetchWithRetry(
    url,
    {
      headers: {
        "User-Agent": "FreshAngleBot/1.0 (+https://freshangletech.vercel.app)",
        Accept: "image/jpeg, image/png, image/webp, */*",
      },
      timeoutMs: PIPELINE_CONFIG.limits.httpTimeoutMs * 2, // 30s allowance for 25-step generation
    },
    { retries: 2, backoffMs: 1500 },
  );

  if (!response.ok) {
    throw new Error(`Pollinations API returned status ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length < 5000) {
    throw new Error(`Pollinations returned invalid small buffer: ${buffer.length} bytes`);
  }

  return buffer;
}

