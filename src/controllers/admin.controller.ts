import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import type { UserRole } from '../common/constants/auth.constants.js';
import { adminService } from '../services/admin.service.js';
import { referenceService } from '../services/reference.service.js';
import { siteSettingsService } from '../services/site-settings.service.js';
import type {
  AdminContactQuery,
  AdminEmailsQuery,
  AdminInterestsQuery,
  AdminMembersQuery,
  AdminReportResolveBody,
  AdminReportsQuery,
  BulkMailBody,
  TraitCreateBody,
  TraitUpdateBody,
} from '../validators/admin.validation.js';
import type { SiteSettingsUpdateBody } from '../validators/content.validation.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;
const page = (res: Response) => {
  const { page, limit } = query<{ page: number; limit: number }>(res);
  return { page, pageSize: limit };
};

type IdParams = { id: number };

export const adminController = {
  async stats(req: Request, res: Response) {
    sendSuccess(req, res, await adminService.stats());
  },

  async listMembers(req: Request, res: Response) {
    const { q, status, role } = query<AdminMembersQuery>(res);
    sendSuccess(req, res, await adminService.listMembers({ q, status, role }, page(res)));
  },

  async getMember(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.getMember(id));
  },

  async suspendMember(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.suspendMember(req.user!, id));
  },

  async unsuspendMember(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.unsuspendMember(req.user!, id));
  },

  async deleteMember(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.deleteMember(req.user!, id));
  },

  async restoreMember(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.restoreMember(req.user!, id));
  },

  async activateMember(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.activateMember(req.user!, id));
  },

  async setMemberRole(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    const { role } = body<{ role: UserRole }>(res);
    sendSuccess(req, res, await adminService.setMemberRole(req.user!, id, role));
  },

  async listContactMessages(req: Request, res: Response) {
    const { unread } = query<AdminContactQuery>(res);
    sendSuccess(req, res, await adminService.listContactMessages(unread ?? false, page(res)));
  },

  async markContactRead(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.setContactRead(id, true));
  },

  async markContactUnread(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.setContactRead(id, false));
  },

  async deleteContactMessage(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.deleteContactMessage(id));
  },

  async listReports(req: Request, res: Response) {
    const { type, status } = query<AdminReportsQuery>(res);
    // Only post reports exist in the member API today — comment type returns an empty page.
    if (type === 'comment') {
      const { page, limit } = query<AdminReportsQuery>(res);
      return sendSuccess(req, res, { reports: [], page, limit, total: 0, totalPages: 0 });
    }
    sendSuccess(req, res, await adminService.listReports(status, page(res)));
  },

  async resolveReport(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    const { action } = body<AdminReportResolveBody>(res);
    sendSuccess(req, res, await adminService.resolveReport(req.user!, id, action));
  },

  async deletePost(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.deletePost(req.user!, id));
  },

  async deleteComment(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.deleteComment(req.user!, id));
  },

  async listEmails(req: Request, res: Response) {
    const { q } = query<AdminEmailsQuery>(res);
    sendSuccess(req, res, await adminService.listEmails(q, page(res)));
  },

  async sendBulkMail(req: Request, res: Response) {
    sendSuccess(req, res, await adminService.sendBulkMail(req.user!, body<BulkMailBody>(res)));
  },

  // ---------- site settings (intro video + world-clock embed) ----------

  async getSiteSettings(req: Request, res: Response) {
    sendSuccess(req, res, await siteSettingsService.getAdmin());
  },

  async updateSiteSettings(req: Request, res: Response) {
    sendSuccess(req, res, await siteSettingsService.update(body<SiteSettingsUpdateBody>(res)));
  },

  async uploadIntroVideo(req: Request, res: Response) {
    sendSuccess(req, res, await siteSettingsService.uploadIntroVideo(req.file));
  },

  // ---------- trait management ----------

  async listTraits(req: Request, res: Response) {
    sendSuccess(req, res, await referenceService.listTraitsAdmin());
  },

  async createTrait(req: Request, res: Response) {
    sendSuccess(
      req,
      res,
      await referenceService.createTrait(body<TraitCreateBody>(res)),
      HTTP_STATUS.CREATED,
    );
  },

  async updateTrait(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await referenceService.updateTrait(id, body<TraitUpdateBody>(res)));
  },

  async deleteTrait(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await referenceService.deleteTrait(id));
  },

  async listMemberInterests(req: Request, res: Response) {
    const { q } = query<AdminInterestsQuery>(res);
    sendSuccess(req, res, await adminService.listMemberInterests(q, page(res)));
  },

  async deleteInterest(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await adminService.deleteInterest(req.user!, id));
  },
};
