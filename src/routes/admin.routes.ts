import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { USER_ROLES } from '../common/constants/auth.constants.js';
import { adminController } from '../controllers/admin.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  adminContactIdParamsSchema,
  adminContactQuerySchema,
  adminMemberIdParamsSchema,
  adminMembersQuerySchema,
  adminReportResolveSchema,
  adminReportsQuerySchema,
  adminRoleBodySchema,
} from '../validators/admin.validation.js';

/**
 * Back-office API — every route requires an authenticated admin
 * (role claim re-checked live against the database, not just the JWT).
 */
export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole(USER_ROLES.ADMIN));

adminRouter.get('/stats', asyncHandler(adminController.stats));

adminRouter.get(
  '/members',
  validate({ query: adminMembersQuerySchema }),
  asyncHandler(adminController.listMembers),
);

const memberParams = validate({ params: adminMemberIdParamsSchema });
adminRouter.get('/members/:id', memberParams, asyncHandler(adminController.getMember));
adminRouter.post('/members/:id/suspend', memberParams, asyncHandler(adminController.suspendMember));
adminRouter.post(
  '/members/:id/unsuspend',
  memberParams,
  asyncHandler(adminController.unsuspendMember),
);
adminRouter.post('/members/:id/delete', memberParams, asyncHandler(adminController.deleteMember));
adminRouter.post('/members/:id/restore', memberParams, asyncHandler(adminController.restoreMember));
adminRouter.post('/members/:id/activate', memberParams, asyncHandler(adminController.activateMember));
adminRouter.put(
  '/members/:id/role',
  memberParams,
  validate({ body: adminRoleBodySchema }),
  asyncHandler(adminController.setMemberRole),
);

adminRouter.get(
  '/contact-messages',
  validate({ query: adminContactQuerySchema }),
  asyncHandler(adminController.listContactMessages),
);
const contactParams = validate({ params: adminContactIdParamsSchema });
adminRouter.post(
  '/contact-messages/:id/read',
  contactParams,
  asyncHandler(adminController.markContactRead),
);
adminRouter.post(
  '/contact-messages/:id/unread',
  contactParams,
  asyncHandler(adminController.markContactUnread),
);
adminRouter.delete(
  '/contact-messages/:id',
  contactParams,
  asyncHandler(adminController.deleteContactMessage),
);

adminRouter.get(
  '/reports',
  validate({ query: adminReportsQuerySchema }),
  asyncHandler(adminController.listReports),
);
adminRouter.post(
  '/reports/:id/resolve',
  memberParams,
  validate({ body: adminReportResolveSchema }),
  asyncHandler(adminController.resolveReport),
);

adminRouter.delete('/posts/:id', memberParams, asyncHandler(adminController.deletePost));
adminRouter.delete('/comments/:id', memberParams, asyncHandler(adminController.deleteComment));
