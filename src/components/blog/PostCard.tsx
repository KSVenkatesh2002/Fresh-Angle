import React from "react";
import Link from "next/link";
import Image from "next/image";
import { PostListItem } from "@/db/queries/posts";
import { formatDate } from "@/lib/utils/dates";
import { getCoverImageUrl } from "@/lib/images/helpers";
import { ArrowUpRight } from "lucide-react";

interface PostCardProps {
  post: PostListItem;
  featured?: boolean;
}

export function PostCard({
  post,
  featured = false,
}: PostCardProps): React.JSX.Element {
  const imageUrl = getCoverImageUrl(post);
  const displayDate = post.publishedAt ?? post.createdAt;

  if (featured) {
    return (
      <article className="group grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-10 pb-10 border-b border-border items-center">
        {/* Cover Image */}
        <Link
          href={`/blog/${post.slug}`}
          className="relative md:col-span-7 block w-full aspect-[16/10] overflow-hidden rounded-xl bg-surface-muted border border-border"
          tabIndex={-1}
          aria-hidden="true"
        >
          <Image
            src={imageUrl}
            alt={post.coverAlt || post.title}
            fill
            sizes="(max-width: 768px) 100vw, 60vw"
            className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            priority
          />
        </Link>

        {/* Lead Content */}
        <div className="md:col-span-5 flex flex-col justify-center space-y-4">
          <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.12em]">
            {post.category && (
              <Link
                href={`/category/${post.category.slug}`}
                className="text-primary font-semibold hover:underline underline-offset-4"
              >
                {post.category.name}
              </Link>
            )}
            <span className="text-border">|</span>
            <time
              className="text-foreground-muted"
              dateTime={
                displayDate ? new Date(displayDate).toISOString() : undefined
              }
            >
              {formatDate(displayDate)}
            </time>
          </div>

          <h2 className="font-serif text-3xl sm:text-4xl font-medium tracking-tight leading-[1.12] text-foreground [text-wrap:balance]">
            <Link
              href={`/blog/${post.slug}`}
              className="hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
            >
              {post.title}
            </Link>
          </h2>

          <p className="text-foreground-muted text-base leading-relaxed line-clamp-4">
            {post.excerpt}
          </p>

          <div className="flex items-center justify-between pt-3 border-t border-border/70">
            <span className="font-mono text-[11px] text-foreground-muted uppercase tracking-wider">
              {post.readingTimeMin} min read
            </span>
            <Link
              href={`/blog/${post.slug}`}
              className="inline-flex items-center gap-1 text-sm font-semibold text-foreground hover:text-primary transition-colors"
            >
              <span>Read briefing</span>
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group flex flex-col h-full pt-5 border-t border-border">
      {/* Cover Image */}
      <Link
        href={`/blog/${post.slug}`}
        className="relative block w-full aspect-[16/10] overflow-hidden rounded-xl bg-surface-muted border border-border/80 mb-4"
        tabIndex={-1}
        aria-hidden="true"
      >
        <Image
          src={imageUrl}
          alt={post.coverAlt || post.title}
          fill
          sizes="(max-width: 768px) 100vw, 33vw"
          className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      </Link>

      {/* Content */}
      <div className="flex flex-col flex-1">
        {/* Kicker + Meta row */}
        <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em] mb-2.5">
          {post.category ? (
            <Link
              href={`/category/${post.category.slug}`}
              className="text-primary font-semibold hover:underline underline-offset-4 truncate"
            >
              {post.category.name}
            </Link>
          ) : (
            <span className="text-foreground-muted">Dispatch</span>
          )}
          <span className="text-foreground-muted whitespace-nowrap">
            {post.readingTimeMin} min
          </span>
        </div>

        {/* Title */}
        <h2 className="font-serif text-xl font-medium tracking-tight leading-[1.22] text-foreground mb-2.5 line-clamp-3">
          <Link
            href={`/blog/${post.slug}`}
            className="hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            {post.title}
          </Link>
        </h2>

        {/* Excerpt */}
        <p className="text-foreground-muted text-sm line-clamp-3 leading-relaxed mb-4 flex-1">
          {post.excerpt}
        </p>

        {/* Footer metadata */}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-border/60 mt-auto">
          <time
            className="font-mono text-[10px] uppercase tracking-wider text-foreground-muted"
            dateTime={
              displayDate ? new Date(displayDate).toISOString() : undefined
            }
          >
            {formatDate(displayDate)}
          </time>
          {post.tags && post.tags.length > 0 && (
            <Link
              href={`/tag/${post.tags[0].slug}`}
              className="font-mono text-[10px] text-foreground-muted hover:text-primary transition-colors truncate max-w-[55%]"
            >
              {post.tags[0].name}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
