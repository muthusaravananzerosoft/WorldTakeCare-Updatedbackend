import { describe, expect, it } from 'vitest';
import { AppError } from '../src/common/errors/app-error.js';
import type { ContentPage } from '../src/entities/content.types.js';
import type { ContentPageRepository } from '../src/repositories/content.repository.js';
import { createContentService } from '../src/services/content.service.js';

const ADMIN = { id: 99, role: 'admin' as const };

function makePage(overrides: Partial<ContentPage> = {}): ContentPage {
  return {
    id: 1,
    slug: 'about-us',
    title: 'About Us',
    bodyHtml: '<h3>Hello</h3>',
    image: null,
    published: true,
    viewCount: 10,
    createdBy: null,
    updatedBy: null,
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

/** In-memory ContentPageRepository for service tests. */
function fakeRepo(seed: ContentPage[] = []) {
  const store = new Map(seed.map((p) => [p.id, p]));
  const savedBodies: string[] = [];
  let nextId = 100;
  const pages: ContentPageRepository = {
    findPublishedBySlug: async (slug) =>
      [...store.values()].find((p) => p.slug === slug && p.published) ?? null,
    findPublishedList: async () => [...store.values()].filter((p) => p.published),
    findById: async (id) => store.get(id) ?? null,
    slugExists: async (slug, excludeId) =>
      [...store.values()].some((p) => p.slug === slug && p.id !== excludeId),
    findPage: async (filters, { page, pageSize }) => {
      let rows = [...store.values()];
      if (filters.q) rows = rows.filter((p) => p.slug.includes(filters.q!) || p.title.includes(filters.q!));
      if (filters.published !== undefined) rows = rows.filter((p) => p.published === filters.published);
      return {
        items: rows.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        totalItems: rows.length,
      };
    },
    create: async (row) => {
      const id = nextId++;
      savedBodies.push(row.bodyHtml);
      store.set(id, makePage({
        id,
        slug: row.slug,
        title: row.title,
        bodyHtml: row.bodyHtml,
        published: row.published,
        createdBy: row.createdBy,
      }));
      return id;
    },
    update: async (id, row) => {
      const p = store.get(id);
      if (!p) return false;
      if (row.slug !== undefined) p.slug = row.slug;
      if (row.title !== undefined) p.title = row.title;
      if (row.bodyHtml !== undefined) {
        p.bodyHtml = row.bodyHtml;
        savedBodies.push(row.bodyHtml);
      }
      if (row.published !== undefined) p.published = row.published;
      p.updatedBy = row.updatedBy;
      return true;
    },
    setPublished: async (id, published, updatedBy) => {
      const p = store.get(id);
      if (!p) return false;
      p.published = published;
      p.updatedBy = updatedBy;
      return true;
    },
    remove: async (id) => store.delete(id),
  };
  return { pages, savedBodies };
}

describe('contentService — public reads', () => {
  it('lists published pages without bodies', async () => {
    const { pages } = fakeRepo([
      makePage({ id: 1, slug: 'about-us' }),
      makePage({ id: 2, slug: 'draft', published: false }),
    ]);
    const svc = createContentService({ pages });

    const res = await svc.listPublicPages();

    expect(res.pages).toHaveLength(1);
    expect(res.pages[0]!.slug).toBe('about-us');
    expect(res.pages[0]).not.toHaveProperty('bodyHtml');
  });

  it('returns a published page by slug', async () => {
    const { pages } = fakeRepo([makePage({ bodyHtml: '<h3>Welcome</h3>' })]);
    const svc = createContentService({ pages });

    const res = await svc.getPublicPage('about-us');

    expect(res.page.title).toBe('About Us');
    expect(res.page.bodyHtml).toBe('<h3>Welcome</h3>');
  });

  it('404s for missing and unpublished slugs alike', async () => {
    const { pages } = fakeRepo([makePage({ id: 1, slug: 'draft', published: false })]);
    const svc = createContentService({ pages });

    await expect(svc.getPublicPage('nope')).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.getPublicPage('draft')).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.getPublicPage('nope')).rejects.toBeInstanceOf(AppError);
  });
});

describe('contentService — admin CRUD', () => {
  it('creates a page and records the creating admin', async () => {
    const { pages } = fakeRepo();
    const svc = createContentService({ pages });

    const res = await svc.createPage(ADMIN, {
      slug: 'new-page',
      title: 'New Page',
      bodyHtml: '<p>Hi</p>',
      published: false,
    });

    expect(res.page.slug).toBe('new-page');
    expect(res.page.published).toBe(false);
    expect(res.page.createdBy).toBe(99);
  });

  it('rejects a duplicate slug with 409', async () => {
    const { pages } = fakeRepo([makePage()]);
    const svc = createContentService({ pages });

    await expect(
      svc.createPage(ADMIN, { slug: 'about-us', title: 'X', bodyHtml: '<p>x</p>' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('updates fields and rejects slug collisions on update', async () => {
    const { pages } = fakeRepo([
      makePage({ id: 1, slug: 'about-us' }),
      makePage({ id: 2, slug: 'terms-of-use' }),
    ]);
    const svc = createContentService({ pages });

    const res = await svc.updatePage(ADMIN, 1, { title: 'About Us 2' });
    expect(res.page.title).toBe('About Us 2');
    expect(res.page.updatedBy).toBe(99);

    await expect(svc.updatePage(ADMIN, 1, { slug: 'terms-of-use' })).rejects.toMatchObject({
      statusCode: 409,
    });
    // Renaming to its own slug is fine.
    await expect(svc.updatePage(ADMIN, 1, { slug: 'about-us' })).resolves.toBeDefined();
  });

  it('404s on update/delete of unknown pages', async () => {
    const { pages } = fakeRepo();
    const svc = createContentService({ pages });

    await expect(svc.updatePage(ADMIN, 55, { title: 'x' })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(svc.deletePage(55)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('publish/unpublish toggles and reports changed', async () => {
    const { pages } = fakeRepo([makePage({ published: true })]);
    const svc = createContentService({ pages });

    const same = await svc.setPagePublished(ADMIN, 1, true);
    expect(same.changed).toBe(false);

    const unpub = await svc.setPagePublished(ADMIN, 1, false);
    expect(unpub.changed).toBe(true);
    expect(unpub.page.published).toBe(false);

    const pub = await svc.setPagePublished(ADMIN, 1, true);
    expect(pub.changed).toBe(true);
    expect(pub.page.published).toBe(true);
  });

  it('deletes an existing page', async () => {
    const { pages } = fakeRepo([makePage()]);
    const svc = createContentService({ pages });

    expect(await svc.deletePage(1)).toEqual({ deleted: true });
    await expect(svc.getPublicPage('about-us')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('contentService — HTML sanitization', () => {
  it('strips scripts, event handlers and javascript: URLs on create', async () => {
    const { pages, savedBodies } = fakeRepo();
    const svc = createContentService({ pages });

    await svc.createPage(ADMIN, {
      slug: 'evil',
      title: 'Evil',
      bodyHtml:
        '<h2 onclick="x()">Hi</h2><script>alert(1)</script>' +
        '<a href="javascript:alert(2)">bad</a><a href="https://ok.com" target="_blank">ok</a>',
    });

    const stored = savedBodies[0]!;
    expect(stored).not.toContain('<script');
    expect(stored).not.toContain('onclick');
    expect(stored).not.toContain('javascript:');
    expect(stored).toContain('<h2>Hi</h2>');
    expect(stored).toContain('href="https://ok.com"');
    expect(stored).toContain('rel="noopener noreferrer"');
  });

  it('keeps rich-text formatting (headings, lists, links, tables)', async () => {
    const { pages, savedBodies } = fakeRepo();
    const svc = createContentService({ pages });

    const html =
      '<h3><span style="font-weight: bold;">Title</span></h3><p>Para <a href="mailto:a@b.com">mail</a></p>' +
      '<ul><li>one</li></ul><table><tr><td colspan="2">c</td></tr></table>';
    await svc.createPage(ADMIN, { slug: 'ok', title: 'OK', bodyHtml: html });

    const stored = savedBodies[0]!;
    expect(stored).toContain('<h3>');
    expect(stored).toContain('font-weight:bold');
    expect(stored).toContain('href="mailto:a@b.com"');
    expect(stored).toContain('<ul><li>one</li></ul>');
    expect(stored).toContain('colspan="2"');
  });

  it('sanitizes on update too', async () => {
    const { pages, savedBodies } = fakeRepo([makePage()]);
    const svc = createContentService({ pages });

    await svc.updatePage(ADMIN, 1, { bodyHtml: '<p>ok</p><iframe src="https://x"></iframe>' });
    expect(savedBodies[0]).toContain('<p>ok</p>');
    expect(savedBodies[0]).not.toContain('<iframe');
  });
});
