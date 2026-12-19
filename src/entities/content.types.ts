/** Full content_pages row as exposed to admins. */
export interface ContentPage {
  id: number;
  /** URL identifier, e.g. 'about-us' — unique, lowercase-dash. */
  slug: string;
  title: string;
  /** Sanitized HTML rendered by the frontend. */
  bodyHtml: string;
  image: string | null;
  published: boolean;
  viewCount: number;
  createdBy: number | null;
  updatedBy: number | null;
  createdAt: string;
  updatedAt: string;
}

/** Public payload — what a visitor needs to render a footer page. */
export interface PublicContentPage {
  slug: string;
  title: string;
  bodyHtml: string;
  image: string | null;
  viewCount: number;
  updatedAt: string;
}

/** List row — published-only summary for footers / admin tables. */
export interface ContentPageSummary {
  id: number;
  slug: string;
  title: string;
  published: boolean;
  viewCount: number;
  updatedAt: string;
}

/** Admin create input (post-validation). */
export interface ContentPageCreateInput {
  slug: string;
  title: string;
  bodyHtml: string;
  published?: boolean | undefined;
}

/** Admin update input — every field optional. */
export interface ContentPageUpdateInput {
  slug?: string | undefined;
  title?: string | undefined;
  bodyHtml?: string | undefined;
  published?: boolean | undefined;
}
