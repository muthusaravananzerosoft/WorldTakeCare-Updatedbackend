import { describe, expect, it, vi } from 'vitest';
import type { SiteSettingsRepository } from '../src/repositories/site-settings.repository.js';
import type { MediaStorage } from '../src/integrations/storage/media-storage.interface.js';
import type { ReferenceRepository } from '../src/repositories/reference.repository.js';
import { createSiteSettingsService } from '../src/services/site-settings.service.js';
import { createReferenceService } from '../src/services/reference.service.js';

const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftyp'), Buffer.from('isom'), Buffer.alloc(8)]);

function fakeSettings() {
  const map = new Map<string, string | null>([
    ['intro_video_url', null],
    ['worldclock_embed', '<iframe src="x"></iframe>'],
  ]);
  const repo: SiteSettingsRepository = {
    getAll: vi.fn(async () => ({
      intro_video_url: map.get('intro_video_url') ?? null,
      worldclock_embed: map.get('worldclock_embed') ?? null,
    })),
    set: vi.fn(async (k, v) => void map.set(k, v)),
  };
  return { repo, map };
}

function fakeStorage() {
  const storage: MediaStorage = {
    getUrl: (key) => `/uploads/${key}`,
    put: vi.fn(async (key, buf, contentType) => ({ key, url: `/uploads/${key}`, sizeBytes: buf.length, contentType })),
    delete: vi.fn(async () => undefined),
  };
  return storage;
}

function videoFile(): Express.Multer.File {
  return {
    fieldname: 'video', originalname: 'intro.mp4', encoding: '7bit', mimetype: 'video/mp4',
    size: MP4.length, buffer: MP4, stream: null as never, destination: '', filename: '', path: '',
  } as Express.Multer.File;
}

describe('siteSettingsService', () => {
  it('serves public settings', async () => {
    const { repo } = fakeSettings();
    const svc = createSiteSettingsService({ settings: repo });
    const res = await svc.getPublic();
    expect(res.settings.introVideoUrl).toBeNull();
    expect(res.settings.worldclockEmbed).toContain('<iframe');
  });

  it('updates the embed code', async () => {
    const { repo } = fakeSettings();
    const svc = createSiteSettingsService({ settings: repo });
    const res = await svc.update({ worldclockEmbed: '<iframe src="y"></iframe>' });
    expect(res.settings.worldclockEmbed).toBe('<iframe src="y"></iframe>');
  });

  it('uploads an intro video and sets intro_video_url', async () => {
    const { repo, map } = fakeSettings();
    const storage = fakeStorage();
    const svc = createSiteSettingsService({ settings: repo, storage });
    const res = await svc.uploadIntroVideo(videoFile());
    expect(res.settings.introVideoUrl).toMatch(/^\/uploads\/site\/.+\.mp4$/);
    expect(map.get('intro_video_url')).toBe(res.settings.introVideoUrl);
  });

  it('rejects a non-video upload', async () => {
    const { repo } = fakeSettings();
    const svc = createSiteSettingsService({ settings: repo });
    await expect(svc.uploadIntroVideo(undefined)).rejects.toMatchObject({ statusCode: 400 });
  });
});

function fakeReferenceRepo() {
  const rows = [{ id: 1, value: 'fitness', label: 'Fitness', sortOrder: 11, active: true }];
  const repo: ReferenceRepository = {
    listCountries: vi.fn(async () => []),
    listStatesByCountryId: vi.fn(async () => []),
    listRaces: vi.fn(async () => []),
    listHeights: vi.fn(async () => []),
    listEducations: vi.fn(async () => []),
    findCountriesByCodes: vi.fn(async () => []),
    findCountriesByIds: vi.fn(async () => []),
    findStatesByIds: vi.fn(async () => []),
    raceExists: vi.fn(async () => false),
    heightExists: vi.fn(async () => false),
    educationExists: vi.fn(async () => false),
    listTraits: vi.fn(async (activeOnly = true) => rows.filter((r) => !activeOnly || r.active)),
    traitValueExists: vi.fn(async (v) => rows.some((r) => r.value === v)),
    insertTrait: vi.fn(async (d) => {
      rows.push({ id: rows.length + 1, ...d });
      return rows.length;
    }),
    updateTrait: vi.fn(async (id, d) => {
      const row = rows.find((r) => r.id === id);
      if (!row) return false;
      Object.assign(row, d);
      return true;
    }),
    deleteTrait: vi.fn(async (id) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) return false;
      rows.splice(i, 1);
      return true;
    }),
  };
  return { repo, rows };
}

describe('referenceService traits', () => {
  it('options() returns DB traits', async () => {
    const { repo } = fakeReferenceRepo();
    const svc = createReferenceService({ reference: repo });
    const { options } = await svc.options();
    expect(options.traits[0]).toMatchObject({ value: 'fitness', label: 'Fitness' });
  });

  it('creates a trait with an auto-slugified value', async () => {
    const { repo, rows } = fakeReferenceRepo();
    const svc = createReferenceService({ reference: repo });
    const res = await svc.createTrait({ label: 'Pet Lover' });
    expect(res.trait.value).toBe('pet_lover');
    expect(rows).toHaveLength(2);
  });

  it('409s on a duplicate value', async () => {
    const { repo } = fakeReferenceRepo();
    const svc = createReferenceService({ reference: repo });
    await expect(svc.createTrait({ label: 'Fitness' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('404s updating/deleting a missing trait', async () => {
    const { repo } = fakeReferenceRepo();
    const svc = createReferenceService({ reference: repo });
    await expect(svc.updateTrait(99, { label: 'x' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.deleteTrait(99)).rejects.toMatchObject({ statusCode: 404 });
  });
});
