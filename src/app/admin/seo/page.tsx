import React from "react";
import type { Metadata } from "next";
import { getOrphanPosts } from "@/db/queries/links";
import { getDb } from "@/db/client";
import { posts } from "@/db/schema";
import { count, eq } from "drizzle-orm";
import { SeoPanel } from "@/components/admin/SeoPanel";
import { AdminDbUnavailableBanner } from "@/components/admin/AdminDbUnavailableBanner";
import { formatDbUnavailableMessage } from "@/lib/db/errors";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "SEO Audit & Syndication Tools",
  robots: { index: false, follow: false },
};

export default async function AdminSeoPage(): Promise<React.JSX.Element> {
  let orphanPosts: Awaited<ReturnType<typeof getOrphanPosts>> = [];
  let total = 0;
  let dbError: string | null = null;

  try {
    const db = getDb();
    const [orphansRes, countRes] = await Promise.all([
      getOrphanPosts(),
      db
        .select({ val: count() })
        .from(posts)
        .where(eq(posts.status, "published")),
    ]);
    orphanPosts = orphansRes;
    total = countRes[0]?.val ?? 0;
  } catch (err) {
    dbError = formatDbUnavailableMessage(err);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
          SEO Diagnostics & Engine Syndication
        </h1>
        <p className="text-sm text-foreground-muted">
          IndexNow instant search engine pings, internal link graph health, and
          crawl optimization checks.
        </p>
      </div>

      {dbError && <AdminDbUnavailableBanner message={dbError} />}

      <SeoPanel orphanPosts={orphanPosts} totalPublished={total} />
    </div>
  );
}
