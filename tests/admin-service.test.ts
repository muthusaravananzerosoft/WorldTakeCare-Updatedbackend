import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../src/middleware/auth.middleware.js';
import type {
  AdminMemberDetail,
  AdminAuditEntry,
} from '../src/entities/admin.types.js';
import type {
  AdminRepository,
  ContactMessageRepository,
  InterestAdminRepository,
  MemberFilters,
} from '../src/repositories/admin.repository.js';
import type { TokenRepository } from '../src/repositories/token.repository.js';
import type { CommentRepository } from '../src/repositories/post.repository.js';
import type { PageRequest } from '../src/repositories/repository.interface.js';
import type { PostService } from '../src/services/post.service.js';
import { createAdminService } from '../src/services/admin.service.js';

const ADMIN: AuthUser = { id: 1, role: 'admin' };

function member(overrides: Partial<AdminMemberDetail> = {}): AdminMemberDetail {
  return {
    id: 42,
    firstName: 'Meena',
    lastName: 'S',
    email: 'meena@example.com',
    sex: 'female',
    age: 30,
    role: 'member',
    country: 'India',
    profileImage: null,
    online: false,
    status: 'active',
    registeredAt: '2025-01-01T00:00:00.000Z',
    lastLoginAt: null,
    registeredIp: '1.2.3.4',
    activatedAt: '2025-01-01T00:05:00.000Z',
    postCount: 3,
    commentCount: 9,
    auditLog: [] as AdminAuditEntry[],
    ...overrides,
  };
}

function fakeAdminRepo(members = new Map<number, AdminMemberDetail>()) {
  const audits: { adminId: number; action: string; targetId: number; detail?: string | null }[] =
    [];
  const repo: AdminRepository = {
    stats: vi.fn(async (onlineNow) => ({
      members: {
        total: 10,
        active: 8,
        suspended: 1,
        deleted: 1,
        pending: 0,
        newLast30Days: 2,
        onlineNow,
      },
      posts: { total: 20, reported: 1 },
      contactMessages: { unread: 3, total: 5 },
    })),
    findMembersPage: vi.fn(async (_f: MemberFilters, r: PageRequest) => ({
      items: [...members.values()],
      page: r.page,
      pageSize: r.pageSize,
      totalItems: members.size,
    })),
    findMemberDetail: vi.fn(async (id) => members.get(id) ?? null),
    findAuditForMember: vi.fn(async () => []),
    setSuspended: vi.fn(async (id, s) => {
      const m = members.get(id);
      if (!m) return false;
      m.status = s ? 'suspended' : 'active';
      return true;
    }),
    setDeleted: vi.fn(async (id, d) => {
      const m = members.get(id);
      if (!m) return false;
      m.status = d ? 'deleted' : 'active';
      return true;
    }),
    setActive: vi.fn(async (id) => {
      const m = members.get(id);
      if (!m) return false;
      m.status = 'active';
      return true;
    }),
    setRole: vi.fn(async (id, role) => {
      const m = members.get(id);
      if (!m) return false;
      m.role = role;
      return true;
    }),
    countAdmins: vi.fn(async () => 1),
    audit: vi.fn(async (adminId, action, targetId, detail) => {
      audits.push({ adminId, action, targetId, detail });
    }),
    findReportPostId: vi.fn(async (id) => (id === 7 ? 55 : null)),
    findMemberEmails: vi.fn(async (_s, r) => ({
      items: [...members.values()].map((m) => ({
        id: m.id,
        email: m.email,
        firstName: m.firstName,
        lastName: m.lastName,
      })),
      page: r.page,
      pageSize: r.pageSize,
      totalItems: members.size,
    })),
    findAllActiveEmails: vi.fn(async () =>
      [...members.values()].filter((m) => m.status === 'active').map((m) => m.email),
    ),
  };
  return { repo, audits };
}

function fakeContactRepo() {
  const rows = [
    {
      id: 1,
      name: 'A',
      email: 'a@b.c',
      subject: 'Hi',
      message: 'hello there',
      createdAt: 'x',
      readAt: null as string | null,
    },
  ];
  const repo: ContactMessageRepository = {
    create: vi.fn(async () => 1),
    findPage: vi.fn(async (_u, r) => ({
      items: rows,
      page: r.page,
      pageSize: r.pageSize,
      totalItems: rows.length,
    })),
    setRead: vi.fn(async (id) => id === 1),
    remove: vi.fn(async (id) => id === 1),
  };
  return { repo, rows };
}

function fakeTokens() {
  const revoked: number[] = [];
  const tokens = {
    revokeAllRefreshTokens: vi.fn(async (id: number) => void revoked.push(id)),
  } as unknown as TokenRepository;
  return { tokens, revoked };
}

function fakePostService() {
  const deleted: number[] = [];
  const statuses: { id: number; status: string }[] = [];
  const posts = {
    listReports: vi.fn(async () => ({ reports: [], page: 1, limit: 20, total: 0 })),
    updateReportStatus: vi.fn(async (id: number, status: string) => {
      statuses.push({ id, status });
      return { id, postId: 55 };
    }),
    delete: vi.fn(async (id: number) => void deleted.push(id)),
    deleteComment: vi.fn(async () => undefined),
  } as unknown as PostService;
  return { posts, deleted, statuses };
}

function fakeInterestsRepo(rows = new Map([[7, { id: 7, userId: 42, interest: 'harmful text' }]])) {
  const deleted: number[] = [];
  const repo: InterestAdminRepository = {
    findMemberInterestPage: vi.fn(async (_q, r) => ({
      items: [
        {
          member: { id: 42, firstName: 'Meena', lastName: 'S', email: 'meena@example.com', profileImage: null },
          interests: [{ id: 7, text: 'harmful text', createdAt: 'x' }],
        },
      ],
      page: r.page,
      pageSize: r.pageSize,
      totalItems: 1,
    })),
    findInterest: vi.fn(async (id) => rows.get(id) ?? null),
    deleteInterest: vi.fn(async (id) => {
      if (!rows.has(id)) return false;
      rows.delete(id);
      deleted.push(id);
      return true;
    }),
  };
  return { repo, deleted };
}

function makeService(
  members = new Map([[42, member()]]),
  overrides: Partial<Parameters<typeof createAdminService>[0]> = {},
) {
  const { repo, audits } = fakeAdminRepo(members);
  const { repo: contactRepo, rows } = fakeContactRepo();
  const { tokens, revoked } = fakeTokens();
  const { posts, deleted, statuses } = fakePostService();
  const { repo: interestRepo, deleted: deletedInterests } = fakeInterestsRepo();
  const comments = {
    findById: vi.fn(async () => ({ id: 9, postId: 55, isDeleted: false })),
  } as unknown as CommentRepository;
  const svc = createAdminService({
    admin: repo,
    contactMessages: contactRepo,
    tokens,
    comments,
    posts,
    interests: interestRepo,
    isOnline: () => false,
    onlineCount: () => 4,
    ...overrides,
  });
  return { svc, audits, revoked, deleted, statuses, repo, contactRepo, rows, deletedInterests };
}

describe('adminService stats + members', () => {
  it('returns dashboard counters incl. online now from presence', async () => {
    const { svc } = makeService();
    const stats = await svc.stats();
    expect(stats.members.onlineNow).toBe(4);
    expect(stats.posts.reported).toBe(1);
    expect(stats.contactMessages.unread).toBe(3);
  });

  it('lists members with pagination meta', async () => {
    const { svc } = makeService();
    const res = await svc.listMembers({ status: 'active' }, { page: 1, pageSize: 20 });
    expect(res.members).toHaveLength(1);
    expect(res.total).toBe(1);
    expect(res.totalPages).toBe(1);
  });

  it('404s on a missing member', async () => {
    const { svc } = makeService();
    await expect(svc.getMember(999)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('adminService member moderation', () => {
  it('suspends a member, revokes refresh tokens and audits', async () => {
    const { svc, revoked, audits } = makeService();
    const res = await svc.suspendMember(ADMIN, 42);
    expect(res.changed).toBe(true);
    expect(res.member.status).toBe('suspended');
    expect(revoked).toEqual([42]);
    expect(audits[0]).toMatchObject({ adminId: 1, action: 'suspend', targetId: 42 });
  });

  it('refuses to suspend yourself', async () => {
    const { svc } = makeService(new Map([[1, member({ id: 1, role: 'admin' })]]));
    await expect(svc.suspendMember(ADMIN, 1)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('own account'),
    });
  });

  it('refuses to suspend the last admin', async () => {
    const { svc, repo } = makeService(new Map([[42, member({ id: 42, role: 'admin' })]]));
    vi.mocked(repo.countAdmins).mockResolvedValue(0);
    await expect(svc.suspendMember(ADMIN, 42)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('unsuspends and restores are idempotent', async () => {
    const { svc } = makeService(new Map([[42, member({ status: 'suspended' })]]));
    expect((await svc.unsuspendMember(ADMIN, 42)).member.status).toBe('active');
    expect((await svc.unsuspendMember(ADMIN, 42)).changed).toBe(false);
  });

  it('soft-deletes, revokes tokens; restore undeletes', async () => {
    const { svc, revoked } = makeService();
    expect((await svc.deleteMember(ADMIN, 42)).member.status).toBe('deleted');
    expect(revoked).toEqual([42]);
    expect((await svc.restoreMember(ADMIN, 42)).member.status).toBe('active');
  });

  it('activates a pending member', async () => {
    const { svc } = makeService(new Map([[42, member({ status: 'pending' })]]));
    expect((await svc.activateMember(ADMIN, 42)).member.status).toBe('active');
  });

  it('changes role, audits with detail and revokes tokens on admin transitions', async () => {
    const { svc, audits, revoked } = makeService();
    const res = await svc.setMemberRole(ADMIN, 42, 'admin');
    expect(res.member.role).toBe('admin');
    expect(revoked).toEqual([42]);
    expect(audits[0]!.detail).toBe('role: member -> admin');
  });

  it('refuses to demote the last admin', async () => {
    const { svc, repo } = makeService(new Map([[42, member({ id: 42, role: 'admin' })]]));
    vi.mocked(repo.countAdmins).mockResolvedValue(0);
    await expect(svc.setMemberRole(ADMIN, 42, 'member')).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe('adminService contact inbox', () => {
  it('lists unread messages only when filtered', async () => {
    const { svc, contactRepo } = makeService();
    const res = await svc.listContactMessages(true, { page: 1, pageSize: 20 });
    expect(res.messages).toHaveLength(1);
    expect(contactRepo.findPage).toHaveBeenCalledWith(true, expect.anything());
  });

  it('marks read/unread and deletes; 404 on unknown id', async () => {
    const { svc } = makeService();
    expect(await svc.setContactRead(1, true)).toMatchObject({ id: 1, read: true });
    expect(await svc.deleteContactMessage(1)).toMatchObject({ deleted: true });
    await expect(svc.setContactRead(9, true)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.deleteContactMessage(9)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('adminService moderation', () => {
  it('dismiss closes the report without deleting the post', async () => {
    const { svc, deleted, statuses } = makeService();
    await svc.resolveReport(ADMIN, 7, 'dismiss');
    expect(deleted).toHaveLength(0);
    expect(statuses).toEqual([{ id: 7, status: 'dismissed' }]);
  });

  it('remove_content deletes the post then marks actioned', async () => {
    const { svc, deleted, statuses } = makeService();
    await svc.resolveReport(ADMIN, 7, 'remove_content');
    expect(deleted).toEqual([55]);
    expect(statuses).toEqual([{ id: 7, status: 'actioned' }]);
  });

  it('404s resolving an unknown report', async () => {
    const { svc } = makeService();
    await expect(svc.resolveReport(ADMIN, 999, 'dismiss')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('admin delete comment looks up the post id first', async () => {
    const { svc } = makeService();
    expect(await svc.deleteComment(ADMIN, 9)).toMatchObject({ deleted: true });
  });
});

describe('adminService interests', () => {
  it('lists member interests with pagination meta', async () => {
    const { svc } = makeService();
    const res = await svc.listMemberInterests(undefined, { page: 1, pageSize: 20 });
    expect(res.members).toHaveLength(1);
    expect(res.members[0]?.interests[0]).toMatchObject({ id: 7, text: 'harmful text' });
    expect(res.total).toBe(1);
  });

  it('deletes one interest and audits the removed text', async () => {
    const { svc, audits, deletedInterests } = makeService();
    expect(await svc.deleteInterest(ADMIN, 7)).toMatchObject({ deleted: true });
    expect(deletedInterests).toEqual([7]);
    expect(audits).toEqual([
      { adminId: 1, action: 'interest_delete', targetId: 42, detail: 'interest: "harmful text"' },
    ]);
  });

  it('404s deleting an unknown interest', async () => {
    const { svc } = makeService();
    await expect(svc.deleteInterest(ADMIN, 999)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('adminService bulk mail', () => {
  it('lists active member emails for the recipient picker', async () => {
    const { svc } = makeService(new Map([[42, member({ email: 'a@x.com' })]]));
    const res = await svc.listEmails('a@', { page: 1, pageSize: 20 });
    expect(res.emails[0]).toMatchObject({ email: 'a@x.com' });
    expect(res.total).toBe(1);
  });

  it('sends one message per recipient and reports sent count', async () => {
    const sent: string[] = [];
    const mail = { send: vi.fn(async (m: { to: string }) => void sent.push(m.to)) };
    const members = new Map<number, AdminMemberDetail>([
      [1, member({ id: 1, email: 'a@x.com' })],
      [2, member({ id: 2, email: 'b@x.com' })],
    ]);
    const { svc, audits } = makeService(members, { mail });
    const res = await svc.sendBulkMail(ADMIN, {
      to: 'all',
      subject: 'Hi',
      message: '<p>Hello</p>',
    });
    expect(res).toMatchObject({ requested: 2, sent: 2, failed: 0 });
    expect(sent.sort()).toEqual(['a@x.com', 'b@x.com']);
    expect(audits[0]?.action).toBe('bulk_mail');
  });

  it('continues past a per-recipient SMTP failure', async () => {
    const mail = {
      send: vi.fn(async (m: { to: string }) => {
        if (m.to === 'bad@x.com') throw new Error('SMTP down');
      }),
    };
    const { svc } = makeService(undefined, { mail });
    const res = await svc.sendBulkMail(ADMIN, {
      to: ['ok@x.com', 'bad@x.com'],
      subject: 'Hi',
      message: 'x',
    });
    expect(res).toMatchObject({ requested: 2, sent: 1, failed: 1 });
    expect(res.failures[0]).toMatchObject({ email: 'bad@x.com', error: 'SMTP down' });
  });

  it('rejects an empty recipient list', async () => {
    const { svc } = makeService(new Map());
    await expect(
      svc.sendBulkMail(ADMIN, { to: 'all', subject: 'Hi', message: 'x' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('strips scripts and iframes from the message body', async () => {
    const seen: string[] = [];
    const mail = { send: vi.fn(async (m: { html?: string }) => void seen.push(m.html ?? '')) };
    const members = new Map([[1, member({ id: 1, email: 'a@x.com' })]]);
    const { svc } = makeService(members, { mail });
    await svc.sendBulkMail(ADMIN, {
      to: 'all',
      subject: 'Hi',
      message: '<p>ok</p><script>alert(1)</script><iframe src="x"></iframe>',
    });
    expect(seen[0]).toContain('<p>ok</p>');
    expect(seen[0]).not.toContain('<script');
    expect(seen[0]).not.toContain('<iframe');
  });
});
