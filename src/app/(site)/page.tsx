import React from "react";
import Link from "next/link";
import Image from "next/image";
import { getPublishedPosts } from "@/db/queries/posts";
import { getAllCategories } from "@/db/queries/categories";
import { Container } from "@/components/layout/Container";
import { PostList } from "@/components/blog/PostList";
import { Button } from "@/components/ui/Button";
import { formatDate } from "@/lib/utils/dates";
import { getCoverImageUrl } from "@/lib/images/helpers";
import { ArrowRight, Rss, ArrowUpRight, Clock } from "lucide-react";
import { siteConfig } from "@/config/site";

export const revalidate = 604800; // 7 days ISR (revalidated on publish)

export default async function HomePage(): Promise<React.JSX.Element> {
  let initialPosts: Awaited<ReturnType<typeof getPublishedPosts>>["posts"] = [];
  let categories: Awaited<ReturnType<typeof getAllCategories>> = [];

  try {
    const [postsData, categoriesData] = await Promise.all([
      getPublishedPosts({ page: 1, limit: 14 }),
      getAllCategories(),
    ]);
    initialPosts = postsData.posts;
    categories = categoriesData;
  } catch (err) {
    console.warn(
      `⚠️ [HomePage] DB not connected or empty: ${(err as Error).message}`,
    );
  }

  const leadPost = initialPosts[0];
  const latestRail = initialPosts.slice(1, 5);
  const gridPosts = initialPosts.slice(5);

  return (
    <main className="py-6 sm:py-10">
      <Container>
        {/* Top Tracks / Section Navigation Strip (MIT Tech Review / Ars Technica pattern) */}
        <nav
          aria-label="Browse by track"
          className="pb-4 mb-6 sm:mb-8 border-b border-border flex items-center gap-4 overflow-x-auto"
        >
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accent shrink-0">
            Tracks
          </span>
          <div className="flex items-center gap-5 shrink-0">
            <Link
              href="/blog"
              className="text-xs font-semibold text-foreground hover:text-primary transition-colors whitespace-nowrap"
            >
              All Dispatches
            </Link>
            {(categories.length > 0
              ? categories.map((cat) => ({
                  href: `/category/${cat.slug}`,
                  label: cat.name,
                }))
              : siteConfig.footerLinks.topics.map((t) => ({
                  href: t.href,
                  label: t.title,
                }))
            ).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-xs font-medium text-foreground-muted hover:text-foreground transition-colors whitespace-nowrap"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>

        {/* ABOVE-THE-FOLD EDITORIAL HERO: Lead Story (8 cols) + The Latest Rail (4 cols) */}
        {leadPost ? (
          <section
            aria-label="Top Stories"
            className="editorial-enter grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 pb-10 sm:pb-12 border-b border-border"
          >
            {/* Primary Lead Story */}
            <article className="lg:col-span-8 group flex flex-col">
              <Link
                href={`/blog/${leadPost.slug}`}
                className="relative block w-full aspect-[16/9] overflow-hidden rounded-xl border border-border bg-surface-muted mb-5"
                tabIndex={-1}
                aria-hidden="true"
              >
                <Image
                  src={getCoverImageUrl(leadPost)}
                  alt={leadPost.coverAlt || leadPost.title}
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 66vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
              </Link>

              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-[0.12em] mb-3">
                {leadPost.category && (
                  <Link
                    href={`/category/${leadPost.category.slug}`}
                    className="text-accent font-semibold hover:underline underline-offset-4"
                  >
                    {leadPost.category.name}
                  </Link>
                )}
                <span className="text-border">|</span>
                <time
                  className="text-foreground-muted"
                  dateTime={
                    leadPost.publishedAt ?? leadPost.createdAt
                      ? new Date(
                          leadPost.publishedAt ?? leadPost.createdAt,
                        ).toISOString()
                      : undefined
                  }
                >
                  {formatDate(leadPost.publishedAt ?? leadPost.createdAt)}
                </time>
                <span className="text-border">|</span>
                <span className="text-foreground-muted inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{leadPost.readingTimeMin} min read</span>
                </span>
              </div>

              <h1 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-[-0.025em] leading-[1.08] text-foreground [text-wrap:balance] mb-3">
                <Link
                  href={`/blog/${leadPost.slug}`}
                  className="hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  {leadPost.title}
                </Link>
              </h1>

              <p className="text-foreground-muted text-base sm:text-lg leading-relaxed max-w-3xl mb-5 line-clamp-3">
                {leadPost.excerpt}
              </p>

              <div className="mt-auto">
                <Link
                  href={`/blog/${leadPost.slug}`}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground hover:text-accent transition-colors"
                >
                  <span>Read full briefing</span>
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </article>

            {/* Right Rail: "The Latest" (TechCrunch / The Verge / The Information pattern) */}
            <aside
              aria-labelledby="latest-rail-heading"
              className="lg:col-span-4 lg:border-l lg:border-border lg:pl-8 flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 mb-2 border-b-2 border-foreground">
                <h2
                  id="latest-rail-heading"
                  className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-foreground"
                >
                  The Latest
                </h2>
                <Link
                  href="/blog"
                  className="font-mono text-[10px] uppercase tracking-[0.12em] text-accent hover:underline underline-offset-4"
                >
                  View all
                </Link>
              </div>

              <div className="divide-y divide-border/80 flex-1">
                {latestRail.map((post) => {
                  const date = post.publishedAt ?? post.createdAt;
                  return (
                    <article key={post.id} className="py-4 first:pt-3 group">
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em] mb-1.5">
                        <span className="text-accent font-semibold truncate">
                          {post.category?.name || "Dispatch"}
                        </span>
                        <time
                          className="text-foreground-muted whitespace-nowrap"
                          dateTime={
                            date ? new Date(date).toISOString() : undefined
                          }
                        >
                          {formatDate(date)}
                        </time>
                      </div>
                      <h3 className="font-serif text-[17px] font-bold leading-snug text-foreground group-hover:text-primary transition-colors line-clamp-3 mb-1.5">
                        <Link href={`/blog/${post.slug}`}>{post.title}</Link>
                      </h3>
                      <span className="font-mono text-[10px] text-foreground-muted">
                        {post.readingTimeMin} min read
                      </span>
                    </article>
                  );
                })}
              </div>

              {/* Quiet Editorial Subscribe Cue */}
              <div className="mt-6 pt-4 border-t border-border flex items-center justify-between gap-3">
                <span className="text-xs text-foreground-muted">
                  Daily AI &amp; tech briefings
                </span>
                <Link
                  href="/feed.xml"
                  target="_blank"
                  rel="alternate"
                  type="application/rss+xml"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-surface hover:border-foreground text-xs font-medium text-foreground transition-colors"
                >
                  <Rss className="w-3 h-3 text-accent" aria-hidden="true" />
                  <span>RSS</span>
                </Link>
              </div>
            </aside>
          </section>
        ) : (
          /* Same 8/4 editorial front-page layout when DB is empty/offline */
          <section
            aria-label="Featured Edition"
            className="editorial-enter grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 pb-10 sm:pb-12 border-b border-border"
          >
            <article className="lg:col-span-8 flex flex-col">
              <div className="relative block w-full aspect-[16/9] overflow-hidden rounded-xl border border-border bg-surface-muted mb-5">
                <Image
                  src="/images/hero-research-desk.jpg"
                  alt="Engineer's research desk with a matte-black laptop, open notebook, coffee mug, and warm amber desk lamp on dark walnut wood"
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 66vw"
                  className="object-cover"
                />
              </div>

              <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.14em] mb-3">
                <span className="text-accent font-semibold">
                  {siteConfig.name} Journal
                </span>
                <span className="text-border">|</span>
                <span className="text-foreground-muted">
                  AI, Infrastructure &amp; Engineering
                </span>
              </div>

              <h1 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-[-0.025em] leading-[1.08] text-foreground [text-wrap:balance] mb-3">
                {siteConfig.tagline}
              </h1>

              <p className="text-foreground-muted text-base sm:text-lg leading-relaxed max-w-3xl mb-5">
                Source-backed reporting on frontier models, developer tooling,
                benchmarks, and the systems shaping modern software engineering.
              </p>

              <div className="flex flex-wrap items-center gap-3 mt-auto">
                <Link href="/blog">
                  <Button variant="primary" size="md" className="gap-2">
                    <span>Browse Dispatches</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </Link>
                <Link
                  href="/feed.xml"
                  target="_blank"
                  rel="alternate"
                  type="application/rss+xml"
                >
                  <Button variant="outline" size="md" className="gap-2">
                    <Rss className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    <span>RSS Feed</span>
                  </Button>
                </Link>
              </div>
            </article>

            <aside
              aria-labelledby="coverage-rail-heading"
              className="lg:col-span-4 lg:border-l lg:border-border lg:pl-8 flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 mb-2 border-b-2 border-foreground">
                <h2
                  id="coverage-rail-heading"
                  className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-foreground"
                >
                  Coverage Desk
                </h2>
                <Link
                  href="/categories"
                  className="font-mono text-[10px] uppercase tracking-[0.12em] text-accent hover:underline underline-offset-4"
                >
                  All tracks
                </Link>
              </div>

              <div className="divide-y divide-border/80 flex-1">
                {siteConfig.footerLinks.topics.map((topic, idx) => (
                  <Link
                    key={topic.href}
                    href={topic.href}
                    className="group flex items-center justify-between py-4 first:pt-3"
                  >
                    <div className="space-y-1">
                      <span className="font-mono text-[10px] text-accent font-semibold">
                        0{idx + 1}
                      </span>
                      <h3 className="font-serif text-[17px] font-bold leading-snug text-foreground group-hover:text-primary transition-colors">
                        {topic.title}
                      </h3>
                    </div>
                    <ArrowUpRight
                      className="w-4 h-4 text-foreground-muted group-hover:text-accent transition-colors shrink-0"
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>

              <div className="mt-6 pt-4 border-t border-border flex items-center justify-between gap-3">
                <span className="text-xs text-foreground-muted">
                  Daily AI &amp; tech briefings
                </span>
                <Link
                  href="/feed.xml"
                  target="_blank"
                  rel="alternate"
                  type="application/rss+xml"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-surface hover:border-foreground text-xs font-medium text-foreground transition-colors"
                >
                  <Rss className="w-3 h-3 text-accent" aria-hidden="true" />
                  <span>RSS</span>
                </Link>
              </div>
            </aside>
          </section>
        )}

        {/* More Dispatches Grid */}
        {gridPosts.length > 0 && (
          <section
            aria-labelledby="more-dispatches-heading"
            className="pt-10 sm:pt-12"
          >
            <div className="flex items-baseline justify-between mb-6 pb-3 border-b border-border">
              <h2
                id="more-dispatches-heading"
                className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-foreground"
              >
                More Dispatches
              </h2>
              <Link
                href="/blog"
                className="font-mono text-[11px] uppercase tracking-[0.12em] text-accent hover:underline underline-offset-4 inline-flex items-center gap-1"
              >
                <span>Full archive</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            <PostList posts={gridPosts} />
          </section>
        )}
      </Container>
    </main>
  );
}
