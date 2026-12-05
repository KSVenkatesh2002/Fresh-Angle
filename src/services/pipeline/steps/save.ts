import { getDb } from "@/db/client";
import { postImages, Post, PostHoldReason } from "@/db/schema";
import { upsertCategory } from "@/db/queries/categories";
import { getOrCreateTags } from "@/db/queries/tags";
import { createPostWithRelations } from "@/db/queries/posts";
import { PostReviewOutput } from "@/services/pipeline/schemas";
import { GeneratedCoverResult } from "@/services/images/cover";
import { ExtractedArticleSource } from "@/services/research/sources";
import { calculateReadingTime } from "@/lib/utils/reading-time";
import { slugify, generateTopicKey } from "@/lib/utils/slug";
import { getImageStorage } from "@/services/storage/cloudinary";
import { getEnv } from "@/lib/env";
import {
  fetchPublishedLinkTargets,
  injectContextualInternalLinks,
  recordPostLinks,
} from "@/services/seo/internal-links";
import { pingIndexNow } from "@/services/seo/indexnow";

export interface SavePostParams {
  post: PostReviewOutput;
  cover: GeneratedCoverResult;
  sources: ExtractedArticleSource[];
  researchDepth?: "single" | "multi";
  aiProvider: string;
  aiModel: string;
  autoPublish: boolean;
  isTest?: boolean;
  origin?: "auto" | "manual" | "queue" | "test";
  holdReason?: PostHoldReason | null;
  holdDetail?: string | null;
}

export async function stepSave(params: SavePostParams): Promise<Post> {
  console.log(
    "💾 [Step 7/8: Save & Publish] Saving post, cover image, tags, and sources in database transaction...",
  );

  let coverImageId: string | null = null;
  let coverImageUrl: string | null = null;
  let xImageUrl: string | null = null;
  let autoPublishStatus = params.autoPublish;
  let imageFallbackDetail: string | null = null;

  // 1. Upload cover image (and optional X 1200x675 variant) directly to Cloudinary
  try {
    const storage = getImageStorage();
    const uploadResult = await storage.put(params.cover.buffer, {
      slug: params.post.slug,
      altText: params.cover.alt,
      width: 1200,
      height: 630,
    });

    coverImageUrl = uploadResult.publicUrl;

    if (params.cover.xBuffer) {
      const xUpload = await storage.put(params.cover.xBuffer, {
        slug: `${params.post.slug}-x`,
        altText: params.cover.alt,
        width: 1200,
        height: 675,
      });
      xImageUrl = xUpload.publicUrl;
    }

    const db = getDb();
    const [inserted] = await db
      .insert(postImages)
      .values({
        data: null, // Zero DB bloat: data column remains null for all new images
        mime: "image/webp",
        width: uploadResult.width,
        height: uploadResult.height,
        storageKey: uploadResult.storageKey,
        publicUrl: uploadResult.publicUrl,
        bytes: uploadResult.bytes,
      })
      .returning({ id: postImages.id });

    coverImageId = inserted?.id ?? null;
    console.log(
      `✓ [Save & Publish] Cover image saved to Cloudinary: ${uploadResult.publicUrl} (${Math.round(uploadResult.bytes / 1024)} KB)`,
    );
  } catch (err: unknown) {
    const errorMsg = (err as Error).message || "Unknown Cloudinary upload error";
    console.error(`⚠️ [Save & Publish] Cloudinary cover upload failed: ${errorMsg}`);

    const env = getEnv();
    const fallbackMode = env.IMAGE_FALLBACK || "default_image";

    if (fallbackMode === "draft") {
      console.warn("⚠️ [Save & Publish] IMAGE_FALLBACK=draft: Demoting post status to draft due to missing cover image.");
      autoPublishStatus = false;
      imageFallbackDetail = `Cover upload failed (${errorMsg})`;
      coverImageUrl = null;
    } else {
      console.warn("⚠️ [Save & Publish] IMAGE_FALLBACK=default_image: Using branded static fallback cover.");
      coverImageUrl = "/images/fallback-cover.webp";
    }
  }

  // 2. Ensure category exists
  const categorySlug = slugify(params.post.category);
  const category = await upsertCategory({
    slug: categorySlug,
    name: params.post.category,
    description: `Articles and dispatches on ${params.post.category}.`,
  });

  // 3. Ensure tags exist
  const tagRecords = await getOrCreateTags(params.post.tags);
  const tagIds = tagRecords.map((t) => t.id);

  // 4. Contextual Internal Link Injection
  let finalContentMd = params.post.contentMd;
  let injectedLinks: Array<{ toPostId: string; targetSlug: string; anchor: string }> = [];

  try {
    const linkTargets = await fetchPublishedLinkTargets(params.post.slug);
    if (linkTargets.length > 0) {
      const linkResult = injectContextualInternalLinks(
        params.post.contentMd,
        params.post.slug,
        linkTargets,
        4, // Inject 3 to 5 contextual links
      );
      finalContentMd = linkResult.enrichedMd;
      injectedLinks = linkResult.injectedLinks;
      if (injectedLinks.length > 0) {
        console.log(
          `🔗 [InternalLinks] Injected ${injectedLinks.length} contextual internal links into "${params.post.slug}": ${injectedLinks.map((l) => l.anchor).join(", ")}`,
        );
      }
    }
  } catch (linkErr) {
    console.warn(`⚠️ [InternalLinks] Link injection skipped: ${(linkErr as Error).message}`);
  }

  // 5. Calculate reading time and topic key
  const readingTimeMin = calculateReadingTime(finalContentMd);
  const topicKey = generateTopicKey(params.post.title);
  const postStatusOverride = (params.post as Record<string, unknown>).status as string | undefined;
  if (postStatusOverride === "needs_review") {
    console.warn("⚠️ [Save & Publish] Post flagged for review. Forcing status to 'draft' (auto-publish blocked).");
  }
  const status: "draft" | "scheduled" | "published" | "archived" =
    postStatusOverride === "needs_review"
      ? "draft"
      : (params.isTest ? "draft" : (autoPublishStatus ? "published" : "draft"));

  let holdReason: PostHoldReason | null = null;
  let holdDetail: string | null = null;
  if (status === "draft") {
    if (params.isTest) {
      holdReason = "test";
      holdDetail = "Test slot execution";
    } else if (params.holdReason) {
      holdReason = params.holdReason;
      holdDetail = params.holdDetail ?? null;
    } else if (postStatusOverride === "needs_review") {
      holdReason = "needs_review";
      holdDetail = params.holdDetail ?? "Flagged for review by editorial checks";
    } else if (imageFallbackDetail) {
      holdReason = "image_fallback";
      holdDetail = imageFallbackDetail;
    } else if (!params.autoPublish) {
      holdReason = "auto_publish_off";
      holdDetail = "Auto-publish is turned OFF in automation settings";
    } else {
      holdReason = "needs_review";
    }
  }

  const researchDepth =
    ((params.post as Record<string, unknown>).researchDepth as "single" | "multi") ||
    params.researchDepth ||
    (params.sources.length > 1 ? "multi" : "single");
  const finalTitle = params.isTest && !params.post.title.startsWith("[TEST]")
    ? `[TEST] ${params.post.title}`
    : params.post.title;

  // 6. Create post with relations
  const savedPost = await createPostWithRelations({
    post: {
      slug: params.post.slug,
      title: finalTitle,
      excerpt: params.post.excerpt,
      contentMd: finalContentMd,
      metaTitle: params.post.metaTitle,
      metaDescription: params.post.metaDescription,
      categoryId: category.id,
      status,
      origin: params.isTest ? "test" : (params.origin ?? "auto"),
      holdReason,
      holdDetail,
      coverImageId,
      coverImageUrl,
      xImageUrl,
      coverAlt: params.cover.alt,
      coverCredit: params.cover.credit,
      coverSource: params.cover.source,
      coverReviewStatus: params.cover.reviewStatus ?? params.cover.status ?? null,
      coverReviewScores: params.cover.scores ?? null,
      readingTimeMin,
      aiProvider: params.aiProvider,
      aiModel: params.aiModel,
      topicKey,
      researchDepth,
    },
    tagIds,
    sources: params.sources.map((s) => ({
      url: s.url,
      title: s.title,
      publisher: s.publisher,
    })),
  });

  // 7. Persist internal links in post_links table
  if (injectedLinks.length > 0) {
    try {
      const recordedCount = await recordPostLinks(savedPost.id, injectedLinks);
      console.log(`✓ [InternalLinks] Persisted ${recordedCount} internal link relationships in post_links`);
    } catch (recordErr) {
      console.warn(`⚠️ [InternalLinks] Failed to persist post_links: ${(recordErr as Error).message}`);
    }
  }

  // 8. Instant IndexNow ping for search engine indexing
  if (status === "published") {
    try {
      await pingIndexNow([`/blog/${savedPost.slug}`]);
    } catch (indexNowErr) {
      console.warn(`⚠️ [IndexNow] Ping notification skipped: ${(indexNowErr as Error).message}`);
    }
  }

  console.log(
    `✓ [Save & Publish] Post "${savedPost.title}" saved successfully as status "${status}". ID: ${savedPost.id}`,
  );

  return savedPost;
}
