import { Post, Category, Tag, PostSource } from "@/db/schema";

export const POST_LIST_OMIT_COLUMNS = {
  contentMd: false,
  coverReviewScores: false,
} as const;

export interface PostListItem
  extends Omit<Post, "contentMd" | "coverReviewScores"> {
  category: Category | null;
  tags: Tag[];
  sources: PostSource[];
}

export interface PostWithRelations extends PostListItem {
  contentMd: string;
  coverReviewScores: Post["coverReviewScores"];
}

export interface PaginatedPostsResult {
  posts: PostListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
