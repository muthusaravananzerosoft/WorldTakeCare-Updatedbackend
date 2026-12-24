import { z } from 'zod';
import { paginationSchema } from './admin.validation.js';

/** Slug format matches the legacy url_alias dst values (lowercase-dash). */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slug = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(SLUG_PATTERN, 'Slug must be lowercase letters, digits and dashes (e.g. terms-of-use)');

const bodyHtml = z.string().min(1).max(500_000);

export const contentPageSlugParamsSchema = z.object({ slug });

export const adminContentIdParamsSchema = z.object({ id: z.coerce.number().int().positive() });

export const adminContentQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  published: z.coerce.boolean().optional(),
});

export const contentPageCreateSchema = z.object({
  slug,
  title: z.string().trim().min(1).max(255),
  bodyHtml,
  published: z.boolean().optional(),
});

export const contentPageUpdateSchema = z
  .object({
    slug: slug.optional(),
    title: z.string().trim().min(1).max(255).optional(),
    bodyHtml: bodyHtml.optional(),
    published: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((f) => f !== undefined), {
    message: 'At least one field is required',
  });

export type AdminContentQuery = z.infer<typeof adminContentQuerySchema>;
export type ContentPageCreateBody = z.infer<typeof contentPageCreateSchema>;
export type ContentPageUpdateBody = z.infer<typeof contentPageUpdateSchema>;

/** Admin site-settings update — null clears a key, omitted keys stay untouched. */
export const siteSettingsUpdateSchema = z
  .object({
    introVideoUrl: z.string().trim().max(500).nullable().optional(),
    worldclockEmbed: z.string().max(8000).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((f) => f !== undefined), {
    message: 'At least one field is required',
  });

export type SiteSettingsUpdateBody = z.infer<typeof siteSettingsUpdateSchema>;
