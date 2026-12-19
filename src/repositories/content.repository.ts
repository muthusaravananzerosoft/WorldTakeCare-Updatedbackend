import { databaseClient } from '../database/client.js';
import type { ContentPage } from '../entities/content.types.js';
import type { Page, PageRequest } from './repository.interface.js';

export interface ContentPageFilters {
  q?: string | undefined;
  /** undefined = all; true = published only; false = unpublished only. */
  published?: boolean | undefined;
}

export interface ContentPageCreateRow {
  slug: string;
  title: string;
  bodyHtml: string;
  published: boolean;
  createdBy: number;
}

export interface ContentPageUpdateRow {
  slug?: string | undefined;
  title?: string | undefined;
  bodyHtml?: string | undefined;
  published?: boolean | undefined;
  updatedBy: number;
}

export interface ContentPageRepository {
  /** Published page for the public site — null when missing or unpublished. */
  findPublishedBySlug(slug: string): Promise<ContentPage | null>;
  /** Published pages only — powers public footer/link lists. */
  findPublishedList(): Promise<ContentPage[]>;
  findById(id: number): Promise<ContentPage | null>;
  slugExists(slug: string, excludeId?: number): Promise<boolean>;
  findPage(filters: ContentPageFilters, request: PageRequest): Promise<Page<ContentPage>>;
  create(row: ContentPageCreateRow): Promise<number>;
  update(id: number, row: ContentPageUpdateRow): Promise<boolean>;
  setPublished(id: number, published: boolean, updatedBy: number): Promise<boolean>;
  remove(id: number): Promise<boolean>;
}

interface ContentPageRow {
  page_id: number | string;
  slug: string;
  title: string;
  body_html: string;
  image: string | null;
  published: number;
  view_count: number | string;
  created_by: number | string | null;
  updated_by: number | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const SELECT_ALL = `SELECT page_id, slug, title, body_html, image, published,
    view_count, created_by, updated_by, created_at, updated_at
  FROM content_pages`;

function mapPage(row: ContentPageRow): ContentPage {
  return {
    id: Number(row.page_id),
    slug: row.slug,
    title: row.title,
    bodyHtml: row.body_html,
    image: row.image,
    published: !!row.published,
    viewCount: Number(row.view_count),
    createdBy: row.created_by === null ? null : Number(row.created_by),
    updatedBy: row.updated_by === null ? null : Number(row.updated_by),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

const count = async (sql: string, params: unknown[] = []) =>
  Number((await databaseClient.query<{ total: number }>(sql, params))[0]?.total ?? 0);

export const contentPageRepository: ContentPageRepository = {
  async findPublishedBySlug(slug) {
    const rows = await databaseClient.query<ContentPageRow>(
      `${SELECT_ALL} WHERE slug = ? AND published = 1 LIMIT 1`,
      [slug],
    );
    return rows[0] ? mapPage(rows[0]) : null;
  },

  async findPublishedList() {
    const rows = await databaseClient.query<ContentPageRow>(
      `${SELECT_ALL} WHERE published = 1 ORDER BY slug ASC`,
    );
    return rows.map(mapPage);
  },

  async findById(id) {
    const rows = await databaseClient.query<ContentPageRow>(
      `${SELECT_ALL} WHERE page_id = ? LIMIT 1`,
      [id],
    );
    return rows[0] ? mapPage(rows[0]) : null;
  },

  async slugExists(slug, excludeId) {
    const params: unknown[] = [slug];
    let sql = 'SELECT COUNT(*) AS total FROM content_pages WHERE slug = ?';
    if (excludeId !== undefined) {
      sql += ' AND page_id <> ?';
      params.push(excludeId);
    }
    return (await count(sql, params)) > 0;
  },

  async findPage(filters, { page, pageSize }) {
    const clauses: string[] = ['1=1'];
    const params: unknown[] = [];
    if (filters.q) {
      clauses.push('(slug LIKE ? OR title LIKE ?)');
      const like = `%${filters.q}%`;
      params.push(like, like);
    }
    if (filters.published !== undefined) {
      clauses.push('published = ?');
      params.push(filters.published ? 1 : 0);
    }
    const where = clauses.join(' AND ');
    const [rows, totalItems] = await Promise.all([
      databaseClient.query<ContentPageRow>(
        `${SELECT_ALL} WHERE ${where} ORDER BY page_id ASC LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize],
      ),
      count(`SELECT COUNT(*) AS total FROM content_pages WHERE ${where}`, params),
    ]);
    return { items: rows.map(mapPage), page, pageSize, totalItems };
  },

  async create(row) {
    const r = await databaseClient.execute(
      'INSERT INTO content_pages (slug, title, body_html, published, created_by) VALUES (?, ?, ?, ?, ?)',
      [row.slug, row.title, row.bodyHtml, row.published ? 1 : 0, row.createdBy],
    );
    return Number(r.insertId);
  },

  async update(id, row) {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (row.slug !== undefined) {
      sets.push('slug = ?');
      params.push(row.slug);
    }
    if (row.title !== undefined) {
      sets.push('title = ?');
      params.push(row.title);
    }
    if (row.bodyHtml !== undefined) {
      sets.push('body_html = ?');
      params.push(row.bodyHtml);
    }
    if (row.published !== undefined) {
      sets.push('published = ?');
      params.push(row.published ? 1 : 0);
    }
    if (!sets.length) return true;
    sets.push('updated_by = ?');
    params.push(row.updatedBy, id);
    const r = await databaseClient.execute(
      `UPDATE content_pages SET ${sets.join(', ')} WHERE page_id = ?`,
      params,
    );
    return r.affectedRows > 0;
  },

  async setPublished(id, published, updatedBy) {
    const r = await databaseClient.execute(
      'UPDATE content_pages SET published = ?, updated_by = ? WHERE page_id = ?',
      [published ? 1 : 0, updatedBy, id],
    );
    return r.affectedRows > 0;
  },

  async remove(id) {
    const r = await databaseClient.execute('DELETE FROM content_pages WHERE page_id = ?', [id]);
    return r.affectedRows > 0;
  },
};
