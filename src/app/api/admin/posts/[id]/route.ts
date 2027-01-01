import { NextRequest, NextResponse, after } from "next/server";
import { isAuthenticated } from "@/lib/auth/session";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { posts } from "@/db/schema";
import { updatePostStatus, deletePost } from "@/db/queries/posts";
import { pingIndexNow } from "@/services/seo/indexnow";
import { postArticleToX } from "@/services/notify/buffer";
import { revalidatePublicSitePaths } from "@/lib/seo/revalidate";
import { adminDbErrorResponse } from "@/lib/db/errors";

async function getPostRevalidateTargets(id: string): Promise<{
  slug?: string;
  categorySlug?: string;
  tagSlugs: string[];
}> {
  const db = getDb();
  const existing = await db.query.posts.findFirst({
    where: eq(posts.id, id),
    columns: { slug: true },
    with: {
      category: { columns: { slug: true } },
      tags: { with: { tag: { columns: { slug: true } } } },
    },
  });

  if (!existing) {
    return { tagSlugs: [] };
  }

  return {
    slug: existing.slug,
    categorySlug: existing.category?.slug,
    tagSlugs: existing.tags.map((t) => t.tag.slug).filter(Boolean),
  };
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const authed = await isAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await request.json();
  const status = body.status as "draft" | "published" | "archived";

  if (!["draft", "published", "archived"].includes(status)) {
    return NextResponse.json({ error: "Invalid post status" }, { status: 400 });
  }

  try {
    const targets = await getPostRevalidateTargets(id);
    const updated = await updatePostStatus(id, status);
    revalidatePublicSitePaths({
      slug: updated?.slug ?? targets.slug,
      categorySlug: targets.categorySlug,
      tagSlugs: targets.tagSlugs,
    });
    if (status === "published" && updated?.slug) {
      pingIndexNow([`/blog/${updated.slug}`]).catch((err) => {
        console.warn(`⚠️ [IndexNow] Manual publish ping failed for ${updated.slug}:`, (err as Error).message);
      });
      after(async () => {
        await postArticleToX(updated.id);
      });
    }
    return NextResponse.json({ success: true, post: updated });
  } catch (error) {
    return adminDbErrorResponse(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const authed = await isAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const targets = await getPostRevalidateTargets(id);
    const deleted = await deletePost(id);
    if (deleted) {
      revalidatePublicSitePaths(targets);
    }
    return NextResponse.json({ success: deleted });
  } catch (error) {
    return adminDbErrorResponse(error);
  }
}
