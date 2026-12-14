import { USER_ROLES, type UserRole } from '../common/constants/auth.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type { AccountStatus } from '../entities/auth.types.js';
import type { AuthUser } from '../middleware/auth.middleware.js';
import type { Page, PageRequest } from '../repositories/repository.interface.js';
import {
  adminRepository,
  contactMessageRepository,
  interestAdminRepository,
  type AdminRepository,
  type ContactMessageRepository,
  type InterestAdminRepository,
  type MemberFilters,
} from '../repositories/admin.repository.js';
import {
  tokenRepository,
  type TokenRepository,
} from '../repositories/token.repository.js';
import { commentRepository, type CommentRepository } from '../repositories/post.repository.js';
import { presenceService } from './presence.service.js';
import { postService, type PostService } from './post.service.js';
import type { ReportStatus } from '../entities/post.types.js';

export interface AdminServiceDeps {
  admin: AdminRepository;
  contactMessages: ContactMessageRepository;
  tokens: TokenRepository;
  comments: CommentRepository;
  posts: PostService;
  interests: InterestAdminRepository;
  isOnline: (userId: number) => boolean;
  onlineCount: () => number;
}

const pageMeta = (p: Page<unknown>) => ({
  page: p.page,
  limit: p.pageSize,
  total: p.totalItems,
  totalPages: Math.ceil(p.totalItems / p.pageSize),
});

const notFoundMember = () => AppError.notFound('Member not found');
const notFoundMessage = () => AppError.notFound('Contact message not found');
const notFoundReport = () => AppError.notFound('Report not found');
const notFoundComment = () => AppError.notFound('Comment not found');
const notFoundInterest = () => AppError.notFound('Interest not found');

export function createAdminService(deps: AdminServiceDeps) {
  const { admin, contactMessages, tokens, comments, posts, interests, isOnline, onlineCount } = deps;

  async function requireMember(id: number) {
    const member = await admin.findMemberDetail(id);
    if (!member) throw notFoundMember();
    return member;
  }

  /** Self-harm + last-admin guards shared by the destructive member actions. */
  function guardSelf(admin: AuthUser, targetId: number, action: string) {
    if (admin.id === targetId) {
      throw AppError.badRequest(`You cannot ${action} your own account`);
    }
  }

  async function guardLastAdmin(target: { role: UserRole; status: AccountStatus; id: number }) {
    if (target.role === USER_ROLES.ADMIN && (await admin.countAdmins(target.id)) === 0) {
      throw AppError.conflict('Cannot remove the last admin account');
    }
  }

  /** Log every moderation action — failures must never block the action itself. */
  const audit = (adminId: number, action: string, targetId: number, detail?: string | null) =>
    admin.audit(adminId, action, targetId, detail).catch(() => undefined);

  return {
    stats: () => admin.stats(onlineCount()),

    async listMembers(filters: MemberFilters, request: PageRequest) {
      const result = await admin.findMembersPage(filters, request);
      return { members: result.items, ...pageMeta(result) };
    },

    async getMember(id: number) {
      const member = await requireMember(id);
      return { ...member, online: isOnline(id) || member.online };
    },

    async suspendMember(actor: AuthUser, id: number) {
      guardSelf(actor, id, 'suspend');
      const member = await requireMember(id);
      if (member.status === 'deleted') throw notFoundMember();
      if (member.status === 'suspended') return { member, changed: false };
      await guardLastAdmin(member);
      await admin.setSuspended(id, true);
      await tokens.revokeAllRefreshTokens(id);
      await audit(actor.id, 'suspend', id);
      return { member: await requireMember(id), changed: true };
    },

    async unsuspendMember(actor: AuthUser, id: number) {
      const member = await requireMember(id);
      if (member.status !== 'suspended') return { member, changed: false };
      await admin.setSuspended(id, false);
      await audit(actor.id, 'unsuspend', id);
      return { member: await requireMember(id), changed: true };
    },

    async deleteMember(actor: AuthUser, id: number) {
      guardSelf(actor, id, 'delete');
      const member = await requireMember(id);
      if (member.status === 'deleted') return { member, changed: false };
      await guardLastAdmin(member);
      await admin.setDeleted(id, true);
      await tokens.revokeAllRefreshTokens(id);
      await audit(actor.id, 'delete', id);
      return { member: await requireMember(id), changed: true };
    },

    async restoreMember(actor: AuthUser, id: number) {
      const member = await requireMember(id);
      if (member.status !== 'deleted') return { member, changed: false };
      await admin.setDeleted(id, false);
      await audit(actor.id, 'restore', id);
      return { member: await requireMember(id), changed: true };
    },

    async activateMember(actor: AuthUser, id: number) {
      const member = await requireMember(id);
      if (member.status !== 'pending') return { member, changed: false };
      await admin.setActive(id);
      await audit(actor.id, 'activate', id);
      return { member: await requireMember(id), changed: true };
    },

    async setMemberRole(actor: AuthUser, id: number, role: UserRole) {
      guardSelf(actor, id, 'change the role of');
      const member = await requireMember(id);
      if (member.status === 'deleted') throw notFoundMember();
      if (member.role === role) return { member, changed: false };
      const fromRole = member.role;
      if (fromRole === USER_ROLES.ADMIN && role !== USER_ROLES.ADMIN) {
        await guardLastAdmin(member);
      }
      await admin.setRole(id, role);
      // A demoted admin must not keep acting on a stale role claim.
      if (fromRole === USER_ROLES.ADMIN || role === USER_ROLES.ADMIN) {
        await tokens.revokeAllRefreshTokens(id);
      }
      await audit(actor.id, 'role_change', id, `role: ${fromRole} -> ${role}`);
      return { member: await requireMember(id), changed: true };
    },

    async listContactMessages(unreadOnly: boolean, request: PageRequest) {
      const result = await contactMessages.findPage(unreadOnly, request);
      return { messages: result.items, ...pageMeta(result) };
    },

    async setContactRead(id: number, read: boolean) {
      if (!(await contactMessages.setRead(id, read))) throw notFoundMessage();
      return { id, read };
    },

    async deleteContactMessage(id: number) {
      if (!(await contactMessages.remove(id))) throw notFoundMessage();
      return { deleted: true };
    },

    async listReports(status: ReportStatus | undefined, request: PageRequest) {
      return posts.listReports(status, request);
    },

    async resolveReport(actor: AuthUser, reportId: number, action: 'dismiss' | 'remove_content') {
      const postId = await admin.findReportPostId(reportId);
      if (postId === null) throw notFoundReport();
      if (action === 'remove_content') {
        await posts.delete(postId, actor).catch((e: unknown) => {
          if (!(e instanceof AppError && e.statusCode === HTTP_STATUS.NOT_FOUND)) throw e;
        });
      }
      const report = await posts.updateReportStatus(
        reportId,
        action === 'remove_content' ? 'actioned' : 'dismissed',
        actor,
      );
      return { report };
    },

    async deletePost(actor: AuthUser, id: number) {
      await posts.delete(id, actor);
      return { deleted: true };
    },

    async deleteComment(actor: AuthUser, commentId: number) {
      const comment = await comments.findById(commentId);
      if (!comment || comment.isDeleted) throw notFoundComment();
      await posts.deleteComment(comment.postId, commentId, actor);
      return { deleted: true };
    },

    async listMemberInterests(q: string | undefined, request: PageRequest) {
      const result = await interests.findMemberInterestPage(q, request);
      return { members: result.items, ...pageMeta(result) };
    },

    /** Remove one interest from one member — e.g. a harmful entry, others stay. */
    async deleteInterest(actor: AuthUser, interestId: number) {
      const row = await interests.findInterest(interestId);
      if (!row) throw notFoundInterest();
      await interests.deleteInterest(interestId);
      await audit(actor.id, 'interest_delete', row.userId, `interest: "${row.interest}"`);
      return { deleted: true };
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;

export const adminService = createAdminService({
  admin: adminRepository,
  contactMessages: contactMessageRepository,
  tokens: tokenRepository,
  comments: commentRepository,
  posts: postService,
  interests: interestAdminRepository,
  isOnline: (id) => presenceService.isOnline(id),
  onlineCount: () => presenceService.onlineCount(),
});
