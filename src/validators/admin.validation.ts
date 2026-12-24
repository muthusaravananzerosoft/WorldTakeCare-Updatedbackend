import { z } from 'zod';
import { USER_ROLES } from '../common/constants/auth.constants.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const adminMemberIdParamsSchema = idParam;

export const adminMembersQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'suspended', 'deleted', 'pending']).optional(),
  role: z.enum([USER_ROLES.MEMBER, USER_ROLES.GUIDE, USER_ROLES.ADMIN]).optional(),
});

export const adminRoleBodySchema = z.object({
  role: z.enum([USER_ROLES.MEMBER, USER_ROLES.GUIDE, USER_ROLES.ADMIN]),
});

export const adminContactQuerySchema = paginationSchema.extend({
  unread: z.coerce.boolean().optional(),
});

export const adminContactIdParamsSchema = idParam;

export const adminReportsQuerySchema = paginationSchema.extend({
  type: z.enum(['post', 'comment']).optional(),
  status: z.enum(['open', 'reviewed', 'dismissed', 'actioned']).optional(),
});

export const adminReportResolveSchema = z.object({
  action: z.enum(['dismiss', 'remove_content']),
});

export const adminInterestsQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
});

export const adminEmailsQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
});

/** Bulk mail — to: 'all' active members, or an explicit recipient list. */
export const bulkMailSchema = z.object({
  to: z.union([z.literal('all'), z.array(z.string().trim().email()).min(1).max(2000)]),
  subject: z.string().trim().min(1).max(200),
  message: z.string().min(1).max(100000),
});

const traitValueField = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, 'Use lowercase snake_case (e.g. pet_lover)');

export const traitCreateSchema = z.object({
  label: z.string().trim().min(1).max(120),
  value: traitValueField.optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  active: z.boolean().optional(),
});

export const traitUpdateSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  value: traitValueField.optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  active: z.boolean().optional(),
});

export type TraitCreateBody = z.infer<typeof traitCreateSchema>;
export type TraitUpdateBody = z.infer<typeof traitUpdateSchema>;
export type BulkMailBody = z.infer<typeof bulkMailSchema>;
export type AdminEmailsQuery = z.infer<typeof adminEmailsQuerySchema>;
export type AdminMembersQuery = z.infer<typeof adminMembersQuerySchema>;
export type AdminContactQuery = z.infer<typeof adminContactQuerySchema>;
export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;
export type AdminInterestsQuery = z.infer<typeof adminInterestsQuerySchema>;
export type AdminReportResolveBody = z.infer<typeof adminReportResolveSchema>;
