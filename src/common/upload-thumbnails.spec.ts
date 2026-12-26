import express from 'express';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import request from 'supertest';
import { uploadThumbnails } from './upload-thumbnails';

describe('uploadThumbnails', () => {
  let dir: string;
  let app: express.Express;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'uploads-'));
    await sharp({
      create: { width: 960, height: 1200, channels: 3, background: '#d3420c' },
    })
      .jpeg()
      .toFile(join(dir, 'photo.jpg'));
    await writeFile(join(dir, 'broken.jpg'), 'not an image');
    app = express();
    app.use('/uploads/', uploadThumbnails(dir, join(dir, 'cache')));
    app.use('/uploads/', express.static(dir));
  });

  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('serves one cacheable WebP thumbnail to concurrent requests', async () => {
    const responses = await Promise.all(
      [1, 2, 3].map(() => request(app).get('/uploads/photo.jpg?w=320')),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('image/webp');
      expect(res.headers['cache-control']).toContain('immutable');
      const { width, height } = await sharp(res.body as Buffer).metadata();
      expect([width, height]).toEqual([320, 400]);
    }
  });

  it.each(['/uploads/photo.jpg', '/uploads/photo.jpg?w=5000'])(
    'serves the original for %s',
    async (url) => {
      const res = await request(app).get(url);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
    },
  );

  it('falls back to the static handler for unreadable, missing and outside files', async () => {
    const broken = await request(app).get('/uploads/broken.jpg?w=320');
    expect(broken.status).toBe(200);
    expect(broken.headers['content-type']).toBe('image/jpeg');
    for (const path of ['missing.jpg', '..%2f..%2fsecret.jpg', '%E0%A4%A']) {
      const res = await request(app).get(`/uploads/${path}?w=320`);
      expect(res.headers['content-type']).not.toBe('image/webp');
      expect(res.status).toBeGreaterThanOrEqual(400);
    }
  });
});
