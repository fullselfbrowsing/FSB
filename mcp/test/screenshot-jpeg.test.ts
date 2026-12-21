import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { createScreenshotStore } from '../src/screenshot-store.js';

describe('jpeg screenshots', () => {
  test('a JPEG payload is stored and a PNG-only signature check fails this test', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'fsb-jpeg-'));
    try {
      const store = createScreenshotStore({
        directory,
        uuid: () => '11111111-1111-4111-8111-111111111111',
        now: () => 1_700_000_000_000,
      });
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44]).toString('base64');
      const written = await store.write(jpeg);
      assert.equal(written.filePath == null, false, written.warning?.message);
      const bytes = await readFile(written.filePath as string);
      assert.equal(bytes[0], 0xff);
      assert.equal(bytes[1], 0xd8);
      assert.equal(bytes[2], 0xff);
      assert.equal(written.filePath?.endsWith('.jpg'), true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
