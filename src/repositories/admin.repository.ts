import { USER_ROLES, type UserRole } from '../common/constants/auth.constants.js';
import { databaseClient } from '../database/client.js';
import type { AccountStatus } from '../entities/auth.types.js';
import type {
  AdminAuditEntry,
  AdminInterestMember,
  AdminMemberDetail,
  AdminMemberRow,
  AdminStats,
  ContactMessageRecord,
} from '../entities/admin.types.js';
import type { Page, PageRequest } from './repository.interface.js';

export interface MemberFilters {
  q?: string | undefined;
  status?: AccountStatus | undefined;
  role?: UserRole | undefined;
}

export interface AdminRepository {
  stats(onlineNow: number): Promise<AdminStats>;
  findMembersPage(filters: MemberFilters, request: PageRequest): Promise<Page<AdminMemberRow>>;
  findMemberDetail(id: number): Promise<AdminMemberDetail | null>;
  findAuditForMember(userId: number): Promise<AdminAuditEntry[]>;
  setSuspended(userId: number, suspended: boolean): Promise<boolean>;
  setDeleted(userId: number, deleted: boolean): Promise<boolean>;
  setActive(userId: number): Promise<boolean>;
  setRole(userId: number, role: UserRole): Promise<boolean>;
  countAdmins(excludeUserId?: number): Promise<number>;
  audit(adminId: number, action: string, targetUserId: number, detail?: string | null): Promise<void>;
  /** Post id behind a report — needed before remove_content can delete it. */
  findReportPostId(reportId: number): Promise<number | null>;
  /** Member emails for the bulk-mail recipient picker (active accounts only). */
  findMemberEmails(
    search: string | undefined,
    request: PageRequest,
  ): Promise<Page<{ id: number; email: string; firstName: string; lastName: string }>>;
  /** Every active member email — the "send to all" recipient list. */
  findAllActiveEmails(): Promise<string[]>;
}

export interface InterestAdminRepository {
  /** Members who have ≥1 saved interest, paginated, each with their interest rows. */
  findMemberInterestPage(
    q: string | undefined,
    request: PageRequest,
  ): Promise<Page<AdminInterestMember>>;
  /** The interest row + owner — read before delete so the audit keeps the text. */
  findInterest(id: number): Promise<{ id: number; userId: number; interest: string } | null>;
  deleteInterest(id: number): Promise<boolean>;
}

export interface ContactMessageRepository {
  create(input: { name: string; email: string; subject: string; message: string }): Promise<number>;
  findPage(unreadOnly: boolean, request: PageRequest): Promise<Page<ContactMessageRecord>>;
  setRead(id: number, read: boolean): Promise<boolean>;
  remove(id: number): Promise<boolean>;
}

interface MemberRow {
  use_id: number;
  email: string;
  fname: string;
  lname: string;
  sex: number | null;
  dob: number | null;
  role: string | null;
  roles: number;
  active: number;
  isdel: number;
  suspend: number;
  registered: string | null;
  registered_ip: string | null;
  last_logged: number | null;
  activated_date: number | null;
  profile_img: string | null;
  online: number;
  con_name: string | null;
}

const MEMBER_SELECT = `SELECT u.use_id, u.email, u.fname, u.lname, u.sex, u.dob,
    u.role, u.roles, u.active, u.isdel, u.suspend,
    u.registered, u.registered_ip, u.last_logged, u.activated_date, u.profile_img,
    (o.is_member IS NOT NULL) AS online, c.name AS con_name
  FROM \`user\` u
  LEFT JOIN online_users o ON o.is_member = u.use_id
  LEFT JOIN countries c ON c.con_id = u.fadd1_con_id`;

function mapRole(row: Pick<MemberRow, 'role' | 'roles'>): UserRole {
  if (row.role === 'guide' || row.role === 'admin') return row.role;
  if (row.role === 'member' || row.role === 'user') return USER_ROLES.MEMBER;
  return row.roles === 1 ? USER_ROLES.ADMIN : USER_ROLES.MEMBER;
}

function mapStatus(row: Pick<MemberRow, 'isdel' | 'suspend' | 'active'>): AccountStatus {
  if (row.isdel) return 'deleted';
  if (row.suspend) return 'suspended';
  if (!row.active) return 'pending';
  return 'active';
}

/** Legacy date columns are epoch-seconds-as-strings — and sometimes garbage text. */
const epoch = (v: number | string | null): string | null => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
};

function calcAge(epochSeconds: number | null): number | null {
  if (!epochSeconds) return null;
  const dob = new Date(epochSeconds * 1000);
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function mapMember(row: MemberRow): AdminMemberRow {
  return {
    id: row.use_id,
    firstName: row.fname,
    lastName: row.lname,
    email: row.email,
    sex: row.sex === 1 ? 'male' : row.sex === 2 ? 'female' : null,
    age: calcAge(row.dob),
    role: mapRole(row),
    country: row.con_name,
    profileImage: row.profile_img || null,
    online: !!row.online,
    status: mapStatus(row),
    registeredAt: epoch(row.registered),
    lastLoginAt: epoch(row.last_logged),
  };
}

function memberWhere(filters: MemberFilters): { sql: string; params: unknown[] } {
  const clauses: string[] = ['1=1'];
  const params: unknown[] = [];
  if (filters.q) {
    clauses.push('(u.fname LIKE ? OR u.lname LIKE ? OR u.email LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  switch (filters.status) {
    case 'active':
      clauses.push('u.active = 1 AND u.isdel = 0 AND u.suspend = 0');
      break;
    case 'suspended':
      clauses.push('u.suspend = 1 AND u.isdel = 0');
      break;
    case 'deleted':
      clauses.push('u.isdel = 1');
      break;
    case 'pending':
      clauses.push('u.active = 0 AND u.isdel = 0');
      break;
    default:
      break;
  }
  if (filters.role === USER_ROLES.ADMIN) {
    clauses.push("(u.role = 'admin' OR (u.role IS NULL AND u.roles = 1))");
  } else if (filters.role) {
    clauses.push('u.role = ?');
    params.push(filters.role);
  }
  return { sql: clauses.join(' AND '), params };
}

const count = async (sql: string, params: unknown[] = []) =>
  Number((await databaseClient.query<{ total: number }>(sql, params))[0]?.total ?? 0);

export const adminRepository: AdminRepository = {
  async stats(onlineNow) {
    const [members, posts, reports, contacts, unread] = await Promise.all([
      databaseClient.query<{ status: string; total: number }>(
        `SELECT CASE WHEN isdel = 1 THEN 'deleted'
                     WHEN suspend = 1 THEN 'suspended'
                     WHEN active = 0 THEN 'pending'
                     ELSE 'active' END AS status, COUNT(*) AS total
         FROM \`user\` GROUP BY status`,
      ),
      count('SELECT COUNT(*) AS total FROM posts'),
      count("SELECT COUNT(*) AS total FROM post_reports WHERE status = 'open'"),
      count('SELECT COUNT(*) AS total FROM contact_messages'),
      count('SELECT COUNT(*) AS total FROM contact_messages WHERE read_at IS NULL'),
    ]);
    const byStatus = Object.fromEntries(members.map((r) => [r.status, Number(r.total)]));
    const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const newLast30Days = await count(
      'SELECT COUNT(*) AS total FROM `user` WHERE CAST(registered AS UNSIGNED) >= ?',
      [Math.floor(Date.now() / 1000) - 30 * 24 * 3600],
    );
    return {
      members: {
        total,
        active: byStatus['active'] ?? 0,
        suspended: byStatus['suspended'] ?? 0,
        deleted: byStatus['deleted'] ?? 0,
        pending: byStatus['pending'] ?? 0,
        newLast30Days,
        onlineNow,
      },
      posts: { total: posts, reported: reports },
      contactMessages: { unread, total: contacts },
    };
  },

  async findMembersPage(filters, { page, pageSize }) {
    const where = memberWhere(filters);
    const rows = await databaseClient.query<MemberRow>(
      `${MEMBER_SELECT} WHERE ${where.sql} ORDER BY u.use_id DESC LIMIT ? OFFSET ?`,
      [...where.params, pageSize, (page - 1) * pageSize],
    );
    const totalItems = await count(
      `SELECT COUNT(*) AS total FROM \`user\` u WHERE ${where.sql}`,
      where.params,
    );
    return { items: rows.map(mapMember), page, pageSize, totalItems };
  },

  async findMemberEmails(search, { page, pageSize }) {
    const params: unknown[] = [];
    let where = 'u.active = 1 AND u.isdel = 0 AND u.suspend = 0';
    if (search) {
      where += ' AND (u.email LIKE ? OR u.fname LIKE ? OR u.lname LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    const rows = await databaseClient.query<{
      use_id: number;
      email: string;
      fname: string;
      lname: string;
    }>(
      `SELECT u.use_id, u.email, u.fname, u.lname FROM \`user\` u
        WHERE ${where} ORDER BY u.email ASC LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    const totalItems = await count(`SELECT COUNT(*) AS total FROM \`user\` u WHERE ${where}`, params);
    return {
      items: rows.map((r) => ({ id: r.use_id, email: r.email, firstName: r.fname, lastName: r.lname })),
      page,
      pageSize,
      totalItems,
    };
  },

  async findAllActiveEmails() {
    const rows = await databaseClient.query<{ email: string }>(
      'SELECT email FROM `user` u WHERE u.active = 1 AND u.isdel = 0 AND u.suspend = 0 ORDER BY u.email',
    );
    return rows.map((r) => r.email);
  },

  async findMemberDetail(id) {
    const rows = await databaseClient.query<MemberRow>(
      `${MEMBER_SELECT} WHERE u.use_id = ? LIMIT 1`,
      [id],
    );
    const row = rows[0];
    if (!row) return null;
    const [postCount, commentCount, auditLog] = await Promise.all([
      count('SELECT COUNT(*) AS total FROM posts WHERE user_id = ?', [id]),
      count('SELECT COUNT(*) AS total FROM post_comments WHERE user_id = ?', [id]),
      this.findAuditForMember(id),
    ]);
    return {
      ...mapMember(row),
      registeredIp: row.registered_ip,
      activatedAt: epoch(row.activated_date),
      postCount,
      commentCount,
      auditLog,
    };
  },

  async findAuditForMember(userId) {
    const rows = await databaseClient.query<{
      log_id: number | string;
      action: string;
      admin_id: number | string;
      fname: string | null;
      lname: string | null;
      detail: string | null;
      created_at: Date | string;
    }>(
      `SELECT l.log_id, l.action, l.admin_id, u.fname, u.lname, l.detail, l.created_at
       FROM admin_audit_log l LEFT JOIN \`user\` u ON u.use_id = l.admin_id
       WHERE l.target_user_id = ? ORDER BY l.created_at DESC, l.log_id DESC LIMIT 50`,
      [userId],
    );
    return rows.map((r) => ({
      id: Number(r.log_id),
      action: r.action,
      admin: { id: Number(r.admin_id), firstName: r.fname ?? '', lastName: r.lname ?? '' },
      detail: r.detail,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  },

  async setSuspended(userId, suspended) {
    const r = await databaseClient.execute(
      'UPDATE `user` SET suspend = ? WHERE use_id = ?',
      [suspended ? 1 : 0, userId],
    );
    return r.affectedRows > 0;
  },

  async setDeleted(userId, deleted) {
    const r = await databaseClient.execute('UPDATE `user` SET isdel = ? WHERE use_id = ?', [
      deleted ? 1 : 0,
      userId,
    ]);
    return r.affectedRows > 0;
  },

  async setActive(userId) {
    const r = await databaseClient.execute(
      'UPDATE `user` SET active = 1, activated_date = ? WHERE use_id = ?',
      [Math.floor(Date.now() / 1000), userId],
    );
    return r.affectedRows > 0;
  },

  async setRole(userId, role) {
    const r = await databaseClient.execute(
      'UPDATE `user` SET role = ?, roles = ? WHERE use_id = ?',
      [role, role === USER_ROLES.ADMIN ? 1 : 3, userId],
    );
    return r.affectedRows > 0;
  },

  async countAdmins(excludeUserId) {
    return count(
      `SELECT COUNT(*) AS total FROM \`user\`
       WHERE (role = 'admin' OR (role IS NULL AND roles = 1)) AND isdel = 0
         ${excludeUserId ? 'AND use_id <> ?' : ''}`,
      excludeUserId ? [excludeUserId] : [],
    );
  },

  async audit(adminId, action, targetUserId, detail = null) {
    await databaseClient.execute(
      'INSERT INTO admin_audit_log (admin_id, action, target_user_id, detail) VALUES (?, ?, ?, ?)',
      [adminId, action, targetUserId, detail],
    );
  },

  async findReportPostId(reportId) {
    const rows = await databaseClient.query<{ post_id: number | string }>(
      'SELECT post_id FROM post_reports WHERE report_id = ? LIMIT 1',
      [reportId],
    );
    return rows[0] ? Number(rows[0].post_id) : null;
  },
};

export const contactMessageRepository: ContactMessageRepository = {
  async create(input) {
    const r = await databaseClient.execute(
      'INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)',
      [input.name, input.email, input.subject, input.message],
    );
    return Number(r.insertId);
  },

  async findPage(unreadOnly, { page, pageSize }) {
    const where = unreadOnly ? 'WHERE read_at IS NULL' : '';
    const rows = await databaseClient.query<{
      msg_id: number | string;
      name: string;
      email: string;
      subject: string;
      message: string;
      created_at: Date | string;
      read_at: Date | string | null;
    }>(
      `SELECT msg_id, name, email, subject, message, created_at, read_at
       FROM contact_messages ${where} ORDER BY created_at DESC, msg_id DESC LIMIT ? OFFSET ?`,
      [pageSize, (page - 1) * pageSize],
    );
    const totalItems = await count(`SELECT COUNT(*) AS total FROM contact_messages ${where}`);
    return {
      items: rows.map((r) => ({
        id: Number(r.msg_id),
        name: r.name,
        email: r.email,
        subject: r.subject,
        message: r.message,
        createdAt: new Date(r.created_at).toISOString(),
        readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
      })),
      page,
      pageSize,
      totalItems,
    };
  },

  async setRead(id, read) {
    const r = await databaseClient.execute(
      'UPDATE contact_messages SET read_at = ? WHERE msg_id = ?',
      [read ? new Date() : null, id],
    );
    return r.affectedRows > 0;
  },

  async remove(id) {
    const r = await databaseClient.execute('DELETE FROM contact_messages WHERE msg_id = ?', [id]);
    return r.affectedRows > 0;
  },
};

interface InterestOwnerRow {
  use_id: number;
  fname: string;
  lname: string;
  email: string;
  profile_img: string | null;
}

interface InterestRow {
  id: number | string;
  user_id: number | string;
  interest: string;
  created_at: Date | string;
}

/**
 * Member-wise interest moderation — pages members who actually saved
 * interests, then pulls their rows in one batch query (no N+1).
 */
export const interestAdminRepository: InterestAdminRepository = {
  async findMemberInterestPage(q, { page, pageSize }) {
    const hasInterests = 'u.use_id IN (SELECT user_id FROM user_interests)';
    const like = q ? `%${q}%` : null;
    const where = like
      ? `${hasInterests} AND (u.fname LIKE ? OR u.lname LIKE ? OR u.email LIKE ?
          OR u.use_id IN (SELECT user_id FROM user_interests WHERE interest LIKE ?))`
      : hasInterests;
    const params = like ? [like, like, like, like] : [];

    const [members, totalItems] = await Promise.all([
      databaseClient.query<InterestOwnerRow>(
        `SELECT u.use_id, u.fname, u.lname, u.email, u.profile_img
         FROM \`user\` u WHERE ${where}
         ORDER BY u.use_id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize],
      ),
      count(`SELECT COUNT(*) AS total FROM \`user\` u WHERE ${where}`, params),
    ]);

    if (!members.length) return { items: [], page, pageSize, totalItems };

    const ids = members.map((m) => m.use_id);
    const rows = await databaseClient.query<InterestRow>(
      `SELECT id, user_id, interest, created_at FROM user_interests
       WHERE user_id IN (${ids.map(() => '?').join(',')}) ORDER BY id ASC`,
      ids,
    );

    const byUser = new Map<number, InterestRow[]>();
    for (const row of rows) {
      const list = byUser.get(Number(row.user_id)) ?? [];
      list.push(row);
      byUser.set(Number(row.user_id), list);
    }

    return {
      items: members.map((m) => ({
        member: {
          id: m.use_id,
          firstName: m.fname,
          lastName: m.lname,
          email: m.email,
          profileImage: m.profile_img || null,
        },
        interests: (byUser.get(m.use_id) ?? []).map((r) => ({
          id: Number(r.id),
          text: r.interest,
          createdAt: new Date(r.created_at).toISOString(),
        })),
      })),
      page,
      pageSize,
      totalItems,
    };
  },

  async findInterest(id) {
    const rows = await databaseClient.query<Pick<InterestRow, 'id' | 'user_id' | 'interest'>>(
      'SELECT id, user_id, interest FROM user_interests WHERE id = ? LIMIT 1',
      [id],
    );
    const row = rows[0];
    return row ? { id: Number(row.id), userId: Number(row.user_id), interest: row.interest } : null;
  },

  async deleteInterest(id) {
    const r = await databaseClient.execute('DELETE FROM user_interests WHERE id = ?', [id]);
    return r.affectedRows > 0;
  },
};
