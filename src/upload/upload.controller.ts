import {
  Controller,
  Post,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import { open, unlink } from 'fs/promises';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';

const UPLOAD_DIR = join(process.cwd(), 'uploads');
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

function ensureUploadDir() {
  if (!existsSync(UPLOAD_DIR)) {
    mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

export function hasValidImageMagicBytes(header: Buffer, bytesRead: number): boolean {
  if (bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return true; // JPEG
  }
  if (
    bytesRead >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    return true; // PNG
  }
  if (
    bytesRead >= 6 &&
    header[0] === 0x47 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x38 &&
    (header[4] === 0x37 || header[4] === 0x39) &&
    header[5] === 0x61
  ) {
    return true; // GIF87a / GIF89a
  }
  if (
    bytesRead >= 12 &&
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return true; // RIFF....WEBP
  }
  return false;
}

async function verifyUploadedImageFile(filePath: string): Promise<boolean> {
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, 12, 0);
    return hasValidImageMagicBytes(header, bytesRead);
  } finally {
    await handle.close();
  }
}

@Controller('upload')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'merchant')
export class UploadController {
  private readonly logger = new Logger(UploadController.name);
  private warnedMissingApiUrl = false;

  @Post('image')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 20, windowMs: 60_000 })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          ensureUploadDir();
          cb(null, UPLOAD_DIR);
        },
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname).toLowerCase() || '.jpg';
          if (!ALLOWED_EXTENSIONS.includes(ext)) {
            return cb(new BadRequestException('Formato no permitido'), '');
          }
          cb(null, `product-${randomUUID()}${ext}`);
        },
      }),
      limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
          return cb(new BadRequestException('Solo imágenes permitidas'), false);
        }
        cb(null, true);
      },
    }),
  )
  async uploadImage(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No se recibió archivo');

    let isValid = false;
    try {
      isValid = await verifyUploadedImageFile(file.path);
    } catch {
      isValid = false;
    }

    if (!isValid) {
      await unlink(file.path).catch(() => undefined);
      throw new BadRequestException('El archivo no es una imagen válida');
    }

    if (
      process.env.NODE_ENV === 'production' &&
      !process.env.API_URL &&
      !this.warnedMissingApiUrl
    ) {
      this.warnedMissingApiUrl = true;
      this.logger.warn(
        'API_URL is not set in production; falling back to http://localhost:3001 for uploaded asset URLs',
      );
    }

    const baseUrl = process.env.API_URL || 'http://localhost:3001';
    const url = `${baseUrl}/uploads/${file.filename}`;
    return { url, filename: file.filename };
  }
}
