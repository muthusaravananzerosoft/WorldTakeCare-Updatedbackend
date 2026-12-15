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

export type AdminMembersQuery = z.infer<typeof adminMembersQuerySchema>;
export type AdminContactQuery = z.infer<typeof adminContactQuerySchema>;
export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;
export type AdminInterestsQuery = z.infer<typeof adminInterestsQuerySchema>;
export type AdminReportResolveBody = z.infer<typeof adminReportResolveSchema>;
