import "dotenv/config";
import fs from "node:fs";
import { z } from "zod";
import { fetchTopicCandidates } from "@/services/research/topics";
import { defaultAiChain } from "@/services/ai/fallback";
import { computeXWeightedLength, postRawTextToX } from "@/services/notify/buffer";
import { generateVisualInfographicCard } from "@/services/images/x-card";
import { reviewGeneratedImage } from "@/services/images/review";
import { getImageStorage } from "@/services/storage/cloudinary";

const xDraftSchema = z.object({
  tweetBody: z.string().min(40).max(255),
  cardHeadline: z.string().min(12).max(86),
  beforeTitle: z.string().min(5).max(28),
  beforePoints: z.array(z.string().min(5).max(52)).min(2).max(3),
  howLabel: z.string().min(4).max(32),
  howMetric: z.string().min(4).max(36),
  afterTitle: z.string().min(5).max(28),
  afterPoints: z.array(z.string().min(5).max(52)).min(2).max(3),
  takeaway: z.string().min(15).max(78),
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

  const prompt = `Create a high-signal X (Twitter) post and a Before -> Solution -> After visual diagram from this tech/AI story.

TITLE: ${picked.title}
SOURCE: ${picked.sourceFeed} (${picked.pubDate || "recent"})
CATEGORY: ${picked.category}
ARTICLE EXCERPT: ${articleText || picked.title}

Rules for tweetBody:
1. Start immediately with the sharpest point, tension, or surprise (NO "A new blog post...", NO throat-clearing).
2. One clean idea backed by concrete numbers/facts from the excerpt.
3. Max 235 characters (URL will be appended separately). No hashtags.

Rules for the Before -> Solution -> After diagram fields:
- Anyone looking ONLY at the diagram must understand the entire story without reading the tweet.
- Use concrete numbers, mechanisms, and short scannable phrases.
- beforeTitle (<=28 chars), beforePoints (2-3 bullets, <=52 chars each)
- howLabel (<=32 chars), howMetric (<=36 chars)
- afterTitle (<=28 chars), afterPoints (2-3 bullets, <=52 chars each)
- takeaway (1 punchy sentence <=78 chars)

Return JSON ONLY with keys: tweetBody, cardHeadline, beforeTitle, beforePoints, howLabel, howMetric, afterTitle, afterPoints, takeaway`;

  const { data, result } = await defaultAiChain.generateValidatedJson(
    {
      system: "You are a sharp technical editor turning complex AI news into crystal-clear visual diagrams and X posts.",
      prompt,
      temperature: 0.4,
      maxTokens: 650,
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

  const cardBuffer = await generateVisualInfographicCard({
    category: picked.category,
    headline: data.cardHeadline,
    beforeTitle: data.beforeTitle,
    beforePoints: data.beforePoints,
    howLabel: data.howLabel,
    howMetric: data.howMetric,
    afterTitle: data.afterTitle,
    afterPoints: data.afterPoints,
    takeaway: data.takeaway,
    sourceName: picked.sourceFeed,
  });

  const review = await reviewGeneratedImage(cardBuffer, {
    title: picked.title,
    category: picked.category,
    summary: articleText.slice(0, 500) || data.takeaway,
    originalPrompt: data.cardHeadline,
  });

  const altText = `${data.cardHeadline}: ${data.takeaway}`;
  const outArg = process.argv.find((a) => a.startsWith("--out="));
  if (outArg) {
    const outPath = outArg.slice("--out=".length);
    fs.writeFileSync(outPath, cardBuffer);
    console.log(`Saved Preview: ${outPath}`);
  }
  let imageUrl: string | undefined;
  if (shouldPost || process.argv.includes("--upload")) {
    const slug = picked.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const uploaded = await getImageStorage().put(cardBuffer, {
      slug: `x-${slug}`,
      altText,
    });
    imageUrl = uploaded.publicUrl;
  }

  console.log("=== DB-FREE X POST PREVIEW ===");
  console.log(`Source: ${picked.title} (${picked.sourceFeed})`);
  console.log(`AI: ${provider} / ${model}`);
  console.log(`Weighted Length: ${computeXWeightedLength(fullPost)} / 280`);
  console.log(`Diagram Size: ${Math.round(cardBuffer.length / 1024)} KB`);
  console.log(`Blind Vision Review: pass=${review.pass}, score=${review.score}/10`);
  if (review.viewerUnderstanding) {
    console.log(`Blind Viewer Read: ${review.viewerUnderstanding}`);
  }
  console.log(`Review Reason: ${review.reason}`);
  if (imageUrl) console.log(`Image URL: ${imageUrl}`);
  console.log("--- POST TEXT ---");
  console.log(fullPost);
  console.log("-----------------");

  if (!shouldPost) {
    console.log("Dry run complete. Pass --post (with ENABLE_X_POSTING=true) to publish via Buffer.");
    return;
  }

  if (!review.pass) {
    throw new Error(`Aborted X post because Blind Vision Review failed: ${review.reason}`);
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
