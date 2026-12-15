import type { UserRole } from '../common/constants/auth.constants.js';
import type { AccountStatus } from './auth.types.js';

/** One row of GET /admin/members. */
export interface AdminMemberRow {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  sex: 'male' | 'female' | null;
  age: number | null;
  role: UserRole;
  country: string | null;
  profileImage: string | null;
  online: boolean;
  status: AccountStatus;
  registeredAt: string | null;
  lastLoginAt: string | null;
}

/** GET /admin/members/{id} — everything above plus moderation detail. */
export interface AdminMemberDetail extends AdminMemberRow {
  registeredIp: string | null;
  activatedAt: string | null;
  postCount: number;
  commentCount: number;
  /** Past admin actions taken against this member. */
  auditLog: AdminAuditEntry[];
}

export interface AdminAuditEntry {
  id: number;
  action: string;
  admin: { id: number; firstName: string; lastName: string };
  detail: string | null;
  createdAt: string;
}

export interface AdminStats {
  members: {
    total: number;
    active: number;
    suspended: number;
    deleted: number;
    pending: number;
    newLast30Days: number;
    onlineNow: number;
  };
  posts: { total: number; reported: number };
  contactMessages: { unread: number; total: number };
}

/** One interest row inside GET /admin/interests. */
export interface AdminMemberInterest {
  /** user_interests.id — the delete target. */
  id: number;
  text: string;
  createdAt: string;
}

/** One member row of GET /admin/interests — member plus their saved interests. */
export interface AdminInterestMember {
  member: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    profileImage: string | null;
  };
  interests: AdminMemberInterest[];
}

export interface ContactMessageRecord {
  id: number;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
  readAt: string | null;
}
