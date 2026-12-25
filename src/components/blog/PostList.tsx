import React from "react";
import { PostListItem } from "@/db/queries/posts";
import { PostCard } from "./PostCard";
import { Newspaper } from "lucide-react";

interface PostListProps {
  posts: PostListItem[];
  emptyMessage?: string;
}

export function PostList({
  posts,
  emptyMessage = "No articles found in this section yet. Check back tomorrow!",
}: PostListProps): React.JSX.Element {
  if (posts.length === 0) {
    return (
      <div className="text-center py-16 px-4 rounded-xl border border-dashed border-border bg-surface/50 my-8">
        <Newspaper className="w-9 h-9 text-foreground-muted mx-auto mb-3 opacity-60" aria-hidden="true" />
        <h2 className="font-serif text-xl font-medium text-foreground mb-1">
          No Articles Published
        </h2>
        <p className="text-sm text-foreground-muted max-w-sm mx-auto">
          {emptyMessage}
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10 my-6">
      {posts.map((post) => (
        <PostCard key={post.id} post={post} />
      ))}
    </div>
  );
}
