import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackupZip, importBackupZip, importGardenJson } from './backup.js';
import { clearAllData, getPhotoRecord, putPhotoRecord, resetDbConnection } from './idb.js';
import { createEmptyState, normalizeState } from './state.js';

describe('ZIP backup & restore round-trip', () => {
  beforeEach(async () => {
    resetDbConnection();
    await clearAllData();
  });

  it('exports and restores state + JPEG photo blobs cleanly', async () => {
    const initial = normalizeState({
      ...createEmptyState(),
      settings: {
        title: 'Мой Балкон',
        lat: -33.87,
        lon: 151.21,
        timezone: 'Australia/Sydney',
        facing: 'west',
        updatedAt: '2026-12-05T00:00:00.000Z'
      },
      plants: [
        {
          id: 'citrus',
          idx: '001',
          order: 0,
          ru: 'Апельсин',
          lat: 'Citrus × sinensis',
          photos: { own: 'own_citrus', ref: null, flw: null },
          updatedAt: '2026-12-05T00:00:00.000Z'
        }
      ],
      photoIndex: {
        own_citrus: {
          driveFileId: null,
          md5: null,
          mimeType: 'image/jpeg',
          updatedAt: '2026-12-05T00:00:00.000Z',
          deleted: false
        }
      }
    });

    const fakeJpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02])], {
      type: 'image/jpeg'
    });
    await putPhotoRecord({
      id: 'own_citrus',
      blob: fakeJpg,
      mimeType: 'image/jpeg',
      filename: 'own_citrus.jpg',
      sha256: null,
      md5: null,
      updatedAt: '2026-12-05T00:00:00.000Z'
    });

    const built = await buildBackupZip(initial);
    expect(built.photoCount).toBe(1);
    expect(built.filename).toMatch(/^mygarden-backup-\d{4}-\d{2}-\d{2}\.zip$/);

    await clearAllData();
    expect(await getPhotoRecord('own_citrus')).toBeNull();

    const restored = await importBackupZip(createEmptyState(), built.blob, { replace: true });
    expect(restored.plantsCount).toBe(1);
    expect(restored.photosImported).toBe(1);
    expect(restored.state.plants[0]?.ru).toBe('Апельсин');

    const restoredPhoto = await getPhotoRecord('own_citrus');
    expect(restoredPhoto).not.toBeNull();
    expect(restoredPhoto?.blob.size).toBe(6);
  });

  it('rejects legacy localserver history files in importGardenJson', () => {
    expect(() =>
      importGardenJson(createEmptyState(), {
        format: 'balcony-garden-history',
        version: 3,
        history: { '001': ['2026-10-01'] }
      })
    ).toThrow();
  });
});
