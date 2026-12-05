import "dotenv/config";
import fs from "node:fs";
import { z } from "zod";
import { fetchTopicCandidates } from "@/services/research/topics";
import { defaultAiChain } from "@/services/ai/fallback";
import { computeXWeightedLength, postRawTextToX } from "@/services/notify/buffer";
import { getCoverImage } from "@/services/images/cover";
import { getImageStorage } from "@/services/storage/cloudinary";

const xDraftSchema = z.object({
  tweetBody: z.string().min(40).max(255),
});

async function fetchArticleSnippet(url: string): Promise<string> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "FreshAngleBot/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return "";
    const html = await res.text();
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 5000);
  } catch {
    return "";
  }
}

async function main(): Promise<void> {
  const shouldPost = process.argv.includes("--post");
  const candidates = await fetchTopicCandidates();
  const cutoffMs = Date.now() - 72 * 60 * 60 * 1000;
  const recent = candidates.filter((c) => {
    const ts = c.pubDate ? Date.parse(c.pubDate) : NaN;
    return !Number.isNaN(ts) && ts >= cutoffMs;
  });

  const pool = recent.length > 0 ? recent : candidates;
  const picked = pool[0];
  if (!picked) {
    throw new Error("No topic candidates available from feeds.");
  }

  const articleText = await fetchArticleSnippet(picked.url);

  const prompt = `Create a high-signal X (Twitter) post from this tech/AI story.

TITLE: ${picked.title}
SOURCE: ${picked.sourceFeed} (${picked.pubDate || "recent"})
CATEGORY: ${picked.category}
ARTICLE EXCERPT: ${articleText || picked.title}

Rules for tweetBody:
1. Start immediately with the sharpest point, tension, or surprise (NO "A new blog post...", NO throat-clearing).
2. One clean idea backed by concrete numbers/facts from the excerpt.
3. Max 235 characters (URL will be appended separately). No hashtags.

Return JSON ONLY with key: { "tweetBody": "..." }`;

  const { data, result } = await defaultAiChain.generateValidatedJson(
    {
      system: "You are a sharp technical editor writing concise, high-value X posts.",
      prompt,
      temperature: 0.4,
      maxTokens: 350,
    },
    xDraftSchema,
  );
  const { provider, model } = result;

  let fullPost = `${data.tweetBody.trim()}\n\n${picked.url}`;
  if (computeXWeightedLength(fullPost) > 280) {
    const maxBodyLen = 280 - 25;
    const trimmed = data.tweetBody.trim().slice(0, maxBodyLen - 1).trimEnd();
    fullPost = `${trimmed}…\n\n${picked.url}`;
  }

  const cover = await getCoverImage({
    prompt: picked.title,
    keyword: picked.category || "Technology",
    title: picked.title,
    category: picked.category,
    altText: picked.title,
    summary: articleText.slice(0, 1200) || picked.title,
    useDiagram: false,
  });

  const xBuffer = cover.xBuffer ?? cover.buffer;
  const altText = cover.alt;

  const outArg = process.argv.find((a) => a.startsWith("--out="));
  if (outArg) {
    const outPath = outArg.slice("--out=".length);
    fs.writeFileSync(outPath, xBuffer);
    console.log(`Saved Preview: ${outPath}`);
  }

  let imageUrl: string | undefined;
  if (shouldPost || process.argv.includes("--upload")) {
    const slug = picked.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const uploaded = await getImageStorage().put(xBuffer, {
      slug: `x-${slug}`,
      altText,
      width: 1200,
      height: 675,
    });
    imageUrl = uploaded.publicUrl;
  }

  console.log("=== DB-FREE X POST PREVIEW ===");
  console.log(`Source: ${picked.title} (${picked.sourceFeed})`);
  console.log(`AI: ${provider} / ${model}`);
  console.log(`Weighted Length: ${computeXWeightedLength(fullPost)} / 280`);
  console.log(`Cover Source: ${cover.source} (${Math.round(xBuffer.length / 1024)} KB)`);
  console.log(`Alt Text (coreIdea): ${altText}`);
  if (imageUrl) console.log(`Image URL: ${imageUrl}`);
  console.log("--- POST TEXT ---");
  console.log(fullPost);
  console.log("-----------------");

  if (!shouldPost) {
    console.log("Dry run complete. Pass --post (with ENABLE_X_POSTING=true) to publish via Buffer.");
    return;
  }

  const res = await postRawTextToX(fullPost, {
    imageUrl,
    altText,
    skipUsageTracking: true,
  });
  console.log("Buffer Result:", JSON.stringify(res, null, 2));
  if (!res.success) process.exit(1);
}

main().catch((err) => {
  console.error("Failed:", err);
  process.exit(1);
});
