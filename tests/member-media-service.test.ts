import { describe, expect, it, vi } from 'vitest';
import type { MemberMediaRecord } from '../src/entities/member-media.types.js';
import type { MediaStorage } from '../src/integrations/storage/media-storage.interface.js';
import type { MemberMediaRepository } from '../src/repositories/member-media.repository.js';
import type { ProfileRepository } from '../src/repositories/profile.repository.js';
import { createMemberMediaService } from '../src/services/member-media.service.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const MP4 = Buffer.concat([
  Buffer.alloc(4),
  Buffer.from('ftyp'),
  Buffer.from('isom'),
  Buffer.alloc(8),
]);

function multerFile(overrides: Partial<Express.Multer.File> = {}): Express.Multer.File {
  return {
    fieldname: 'image',
    originalname: 'pic.jpg',
    encoding: '7bit',
    mimetype: 'image/jpeg',
    size: JPEG.length,
    buffer: JPEG,
    stream: null as never,
    destination: '',
    filename: '',
    path: '',
    ...overrides,
  } as Express.Multer.File;
}

function makeService(mediaRows: MemberMediaRecord[] = []) {
  const deleted: number[] = [];
  const repo: MemberMediaRepository = {
    insert: vi.fn(async (d) => {
      const row: MemberMediaRecord = {
        id: mediaRows.length + 1,
        userId: d.userId,
        kind: d.kind,
        url: d.url,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: new Date().toISOString(),
      };
      mediaRows.push(row);
      return row.id;
    }),
    findOwned: vi.fn(async (id, userId) =>
      mediaRows.find((r) => r.id === id && r.userId === userId) ?? null,
    ),
    listByUser: vi.fn(async (userId, { kind, limit, offset }) => {
      const all = mediaRows.filter((r) => r.userId === userId && (!kind || r.kind === kind));
      return { rows: all.slice(offset, offset + limit), total: all.length };
    }),
    delete: vi.fn(async (id) => {
      deleted.push(id);
      const i = mediaRows.findIndex((r) => r.id === id);
      if (i >= 0) mediaRows.splice(i, 1);
    }),
  };
  const storage: MediaStorage = {
    getUrl: (key) => `/uploads/${key}`,
    put: vi.fn(async (key, buf, contentType) => ({
      key,
      url: `/uploads/${key}`,
      sizeBytes: buf.length,
      contentType,
    })),
    delete: vi.fn(async () => undefined),
  };
  const profiles = {
    findPublicMemberRow: vi.fn(async (id: number) => (id === 7 ? { use_id: 7 } : null)),
  } as unknown as ProfileRepository;
  const svc = createMemberMediaService({ media: repo, profiles, storage });
  return { svc, repo, storage, deleted, mediaRows };
}

describe('memberMediaService', () => {
  it('uploads a valid JPEG and records it as image', async () => {
    const { svc, storage } = makeService();
    const res = await svc.upload(9, multerFile());
    expect(res.media).toMatchObject({ userId: 9, kind: 'image', mimeType: 'image/jpeg' });
    expect(res.media.url).toMatch(/^\/uploads\/member-media\/9\/.+\.jpg$/);
    expect(storage.put).toHaveBeenCalledOnce();
  });

  it('uploads a valid MP4 as video', async () => {
    const { svc } = makeService();
    const res = await svc.upload(
      9,
      multerFile({ mimetype: 'video/mp4', buffer: MP4, size: MP4.length }),
    );
    expect(res.media.kind).toBe('video');
    expect(res.media.url).toMatch(/\.mp4$/);
  });

  it('rejects a missing file', async () => {
    const { svc } = makeService();
    await expect(svc.upload(9, undefined)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects a file whose bytes do not match its declared type', async () => {
    const { svc } = makeService();
    await expect(
      svc.upload(9, multerFile({ buffer: Buffer.from('not-an-image'), size: 11 })),
    ).rejects.toMatchObject({ statusCode: 415 });
  });

  it('lists own media filtered by kind with pagination', async () => {
    const rows: MemberMediaRecord[] = [
      { id: 1, userId: 9, kind: 'image', url: '/uploads/a.jpg', mimeType: 'image/jpeg', sizeBytes: 1, createdAt: 'x' },
      { id: 2, userId: 9, kind: 'video', url: '/uploads/b.mp4', mimeType: 'video/mp4', sizeBytes: 2, createdAt: 'x' },
      { id: 3, userId: 4, kind: 'image', url: '/uploads/c.jpg', mimeType: 'image/jpeg', sizeBytes: 1, createdAt: 'x' },
    ];
    const { svc } = makeService(rows);
    const res = await svc.listMine(9, { kind: 'image', page: 1, limit: 30 });
    expect(res.media).toHaveLength(1);
    expect(res.media[0]?.id).toBe(1);
    expect(res.total).toBe(1);
  });

  it('lists public media for a visible member', async () => {
    const rows: MemberMediaRecord[] = [
      { id: 1, userId: 7, kind: 'image', url: '/uploads/a.jpg', mimeType: 'image/jpeg', sizeBytes: 1, createdAt: 'x' },
    ];
    const { svc } = makeService(rows);
    const res = await svc.listPublic(7, { page: 1, limit: 30 });
    expect(res.media).toHaveLength(1);
  });

  it('404s public listing for a hidden/missing member', async () => {
    const { svc } = makeService();
    await expect(svc.listPublic(99, { page: 1, limit: 30 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('deletes an owned item and its stored file', async () => {
    const rows: MemberMediaRecord[] = [
      { id: 5, userId: 9, kind: 'image', url: '/uploads/member-media/9/x.jpg', mimeType: 'image/jpeg', sizeBytes: 1, createdAt: 'x' },
    ];
    const { svc, storage, deleted } = makeService(rows);
    const res = await svc.remove(9, 5);
    expect(res).toMatchObject({ mediaId: 5, deleted: true });
    expect(deleted).toEqual([5]);
    expect(storage.delete).toHaveBeenCalledWith('member-media/9/x.jpg');
  });

  it('404s deleting another member\'s media', async () => {
    const rows: MemberMediaRecord[] = [
      { id: 5, userId: 8, kind: 'image', url: '/uploads/member-media/8/x.jpg', mimeType: 'image/jpeg', sizeBytes: 1, createdAt: 'x' },
    ];
    const { svc } = makeService(rows);
    await expect(svc.remove(9, 5)).rejects.toMatchObject({ statusCode: 404 });
  });
});
