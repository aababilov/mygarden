import { describe, expect, it } from 'vitest';
import { crc32, createZipBlob, parseZipBlob } from './zip.js';

describe('zip archive round-trip', () => {
  it('computes standard CRC-32', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('creates and parses UTF-8 and binary entries without loss', async () => {
    const binary = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const zip = await createZipBlob([
      { name: 'garden.json', data: '{"ok":true,"title":"Мой Сад"}' },
      { name: 'photos/own_папоротник.jpg', data: binary }
    ]);

    const entries = await parseZipBlob(zip);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.name).toBe('garden.json');
    expect(new TextDecoder().decode(entries[0]?.bytes)).toBe('{"ok":true,"title":"Мой Сад"}');
    expect(entries[1]?.name).toBe('photos/own_папоротник.jpg');
    expect(Array.from(entries[1]?.bytes ?? [])).toEqual(Array.from(binary));
  });

  it('rejects path traversal entries', async () => {
    await expect(
      createZipBlob([{ name: '../evil.txt', data: 'nope' }])
    ).rejects.toThrow();
  });

  it('rejects corrupted CRC checksums', async () => {
    const zip = await createZipBlob([{ name: 'garden.json', data: '{"hello":"world"}' }]);
    const buf = new Uint8Array(await zip.arrayBuffer());
    // Flip a byte inside the stored JSON payload (immediately after 30 + 11 = 41 bytes)
    const targetIdx = 42;
    buf[targetIdx] = (buf[targetIdx] ?? 0) ^ 0xff;
    const tampered = new Blob([buf], { type: 'application/zip' });
    await expect(parseZipBlob(tampered)).rejects.toThrow(/CRC-32/);
  });
});
