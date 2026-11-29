import React from "react";
import { redirect, notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { isAuthenticated } from "@/lib/auth/session";
import { getPostBySlug } from "@/db/queries/posts";
import { AdminDbUnavailableBanner } from "@/components/admin/AdminDbUnavailableBanner";
import { formatDbUnavailableMessage } from "@/lib/db/errors";

export const dynamic = "force-dynamic";

export default async function AdminDraftPreviewPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  noStore();
  const { slug } = await params;

  const authed = await isAuthenticated();
  if (!authed) {
    redirect(`/admin/login?from=${encodeURIComponent(`/admin/preview/${slug}`)}`);
  }

  let post: Awaited<ReturnType<typeof getPostBySlug>> = null;
  try {
    post = await getPostBySlug(slug);
  } catch (err) {
    return (
      <div className="space-y-6">
        <AdminDbUnavailableBanner message={formatDbUnavailableMessage(err)} />
      </div>
    );
  }

  if (!post) {
    notFound();
  }

  redirect(`/blog/${post.slug}`);
}
