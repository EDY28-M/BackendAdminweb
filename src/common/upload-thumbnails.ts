import { createHash } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { mkdir, rename, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { extname, join, resolve, sep } from 'path';
import sharp from 'sharp';

/** Fixed sizes only, so clients cannot make the server render arbitrary ones. */
const WIDTHS = new Set(['320', '640']);
const SOURCE_TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Serves `/uploads/<photo>?w=320|640` as a WebP thumbnail; any other request
 * falls through to the static handler and its original file. Thumbnails live in
 * the temp folder and are rebuilt on demand, so the originals stay untouched.
 */
export function uploadThumbnails(
  uploadsDir: string,
  cacheDir = join(tmpdir(), 'fastgo-thumbnails'),
) {
  const root = resolve(uploadsDir);
  const inFlight = new Map<string, Promise<void>>();

  async function render(source: string, width: number, target: string) {
    await mkdir(cacheDir, { recursive: true });
    const partial = `${target}.partial`;
    await sharp(source)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 75 })
      .toFile(partial);
    await rename(partial, target);
  }

  return async (req: Request, res: Response, next: NextFunction) => {
    const width = req.query.w;
    if (typeof width !== 'string' || !WIDTHS.has(width)) return next();
    let target: string;
    try {
      const source = resolve(root, `.${decodeURIComponent(req.path)}`);
      if (
        !source.startsWith(root + sep) ||
        !SOURCE_TYPES.has(extname(source).toLowerCase())
      ) {
        return next();
      }
      const { mtimeMs } = await stat(source);
      const key = createHash('sha1')
        .update(`${source}:${mtimeMs}:${width}`)
        .digest('hex');
      target = join(cacheDir, `${key}.webp`);
      const cached = await stat(target).catch(() => null);
      if (!cached) {
        let job = inFlight.get(key);
        if (!job) {
          job = render(source, Number(width), target).finally(() =>
            inFlight.delete(key),
          );
          inFlight.set(key, job);
        }
        await job;
      }
    } catch {
      // Missing or unreadable photo: the static handler answers (original or 404).
      return next();
    }
    res.sendFile(
      target,
      { maxAge: '30d', immutable: true, dotfiles: 'allow' },
      (error) => error && !res.headersSent && next(),
    );
  };
}
