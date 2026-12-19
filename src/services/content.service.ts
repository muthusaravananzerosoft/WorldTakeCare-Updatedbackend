import sanitizeHtml from 'sanitize-html';
import { AppError } from '../common/errors/app-error.js';
import type {
  ContentPage,
  ContentPageCreateInput,
  ContentPageSummary,
  ContentPageUpdateInput,
  PublicContentPage,
} from '../entities/content.types.js';
import type { AuthUser } from '../middleware/auth.middleware.js';
import type { Page, PageRequest } from '../repositories/repository.interface.js';
import type {
  ContentPageFilters,
  ContentPageRepository,
} from '../repositories/content.repository.js';
import { contentPageRepository } from '../repositories/content.repository.js';

export interface ContentServiceDeps {
  pages: ContentPageRepository;
}

/**
 * Server-side allowlist for admin-authored page bodies. Anything outside
 * these tags/attributes is stripped on write so the public API never serves
 * scriptable markup (the legacy admin editor allowed full source HTML).
 */
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr', 'div', 'span', 'blockquote', 'pre', 'code',
    'a', 'ul', 'ol', 'li',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup', 'small',
    'img', 'figure', 'figcaption',
    'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
    '*': ['align', 'style'],
  },
  allowedStyles: {
    '*': {
      'font-size': [/^\d+(?:\.\d+)?(?:px|em|rem|%|pt)$/],
      'font-weight': [/^\w+$/],
      'font-style': [/^\w+$/],
      'text-decoration': [/^[\w\s-]+$/],
      'text-align': [/^\w+$/],
      color: [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(/, /^\w+$/],
      'background-color': [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(/, /^\w+$/],
    },
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  // Links opened in a new tab must not keep a window.opener handle.
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }, true),
  },
};

const pageMeta = (p: Page<unknown>) => ({
  page: p.page,
  limit: p.pageSize,
  total: p.totalItems,
  totalPages: Math.ceil(p.totalItems / p.pageSize),
});

const notFoundPage = () => AppError.notFound('Content page not found');

function toPublic(page: ContentPage): PublicContentPage {
  return {
    slug: page.slug,
    title: page.title,
    bodyHtml: page.bodyHtml,
    image: page.image,
    viewCount: page.viewCount,
    updatedAt: page.updatedAt,
  };
}

function toSummary(page: ContentPage): ContentPageSummary {
  return {
    id: page.id,
    slug: page.slug,
    title: page.title,
    published: page.published,
    viewCount: page.viewCount,
    updatedAt: page.updatedAt,
  };
}

export function createContentService(deps: ContentServiceDeps) {
  const { pages } = deps;
  const sanitizeBody = (html: string) => sanitizeHtml(html, SANITIZE_OPTIONS);

  async function requirePage(id: number) {
    const page = await pages.findById(id);
    if (!page) throw notFoundPage();
    return page;
  }

  return {
    /** Public footer/page list — published only, no bodies. */
    async listPublicPages() {
      const list = await pages.findPublishedList();
      return {
        pages: list.map((p) => ({ slug: p.slug, title: p.title, updatedAt: p.updatedAt })),
      };
    },

    /** Public single page — unpublished slugs look identical to missing ones. */
    async getPublicPage(slug: string) {
      const page = await pages.findPublishedBySlug(slug);
      if (!page) throw notFoundPage();
      return { page: toPublic(page) };
    },

    async listPages(filters: ContentPageFilters, request: PageRequest) {
      const result = await pages.findPage(filters, request);
      return { pages: result.items.map(toSummary), ...pageMeta(result) };
    },

    async getPage(id: number) {
      return { page: await requirePage(id) };
    },

    async createPage(actor: AuthUser, input: ContentPageCreateInput) {
      if (await pages.slugExists(input.slug)) {
        throw AppError.conflict(`A page with slug '${input.slug}' already exists`);
      }
      const id = await pages.create({
        slug: input.slug,
        title: input.title,
        bodyHtml: sanitizeBody(input.bodyHtml),
        published: input.published ?? true,
        createdBy: actor.id,
      });
      return { page: await requirePage(id) };
    },

    async updatePage(actor: AuthUser, id: number, input: ContentPageUpdateInput) {
      const page = await requirePage(id);
      if (input.slug && input.slug !== page.slug && (await pages.slugExists(input.slug, id))) {
        throw AppError.conflict(`A page with slug '${input.slug}' already exists`);
      }
      await pages.update(id, {
        slug: input.slug,
        title: input.title,
        bodyHtml: input.bodyHtml === undefined ? undefined : sanitizeBody(input.bodyHtml),
        published: input.published,
        updatedBy: actor.id,
      });
      return { page: await requirePage(id) };
    },

    async setPagePublished(actor: AuthUser, id: number, published: boolean) {
      const page = await requirePage(id);
      if (page.published === published) return { page, changed: false };
      await pages.setPublished(id, published, actor.id);
      return { page: await requirePage(id), changed: true };
    },

    async deletePage(id: number) {
      await requirePage(id);
      await pages.remove(id);
      return { deleted: true };
    },
  };
}

export type ContentService = ReturnType<typeof createContentService>;

export const contentService = createContentService({
  pages: contentPageRepository,
});
