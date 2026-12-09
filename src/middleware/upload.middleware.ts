import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import { env } from '../config/env.config.js';

/** MIME types for member photos (legacy accepted jpg/png/gif with no checks — see bug B-15). */
export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;

/** MIME types for member background music (legacy accepted mp3 with no checks). */
export const AUDIO_MIME_TYPES = ['audio/mpeg'] as const;

export interface UploadOptions {
  /** Allowed MIME types for this route. Omit to accept any type. */
  allowedMimeTypes?: readonly string[];
  /** Per-file size cap in bytes. Defaults to UPLOAD_MAX_FILE_SIZE_MB. */
  maxFileSizeBytes?: number;
  /**
   * 'memory' (default) buffers the file — fine for images. 'disk' streams the
   * upload to a temp file next to MEDIA_STORAGE_DIR: the service reads
   * req.file.path instead of req.file.buffer, so large videos never sit in RAM.
   * The service must delete the temp file after storing it.
   */
  storage?: 'memory' | 'disk';
}

/** Temp landing zone for disk-buffered uploads — same filesystem as the final store so a rename() can move them in place. */
const DISK_TMP_DIR = resolve(env.MEDIA_STORAGE_DIR, '..', '.wt-upload-tmp');
const diskStorage = multer.diskStorage({
  destination: DISK_TMP_DIR,
  filename: (_req, _file, cb) => cb(null, randomUUID()),
});

/**
 * Multer configured for a route's upload needs. Files are held in memory
 * (buffer) so they can be forwarded to the MediaStorage adapter — nothing is
 * written to local disk and type/size checks run on every file (the legacy
 * app performed neither). Large uploads (video) pass storage: 'disk' to
 * stream to a temp file instead of holding the body in RAM.
 */
export function createUpload(options: UploadOptions = {}) {
  const allowed = options.allowedMimeTypes;
  return multer({
    storage: options.storage === 'disk' ? diskStorage : multer.memoryStorage(),
    limits: {
      fileSize: options.maxFileSizeBytes ?? env.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024,
    },
    fileFilter(_req, file, callback) {
      if (allowed && !allowed.includes(file.mimetype)) {
        callback(
          new AppError(
            HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE,
            ERROR_CODES.UNSUPPORTED_FILE_TYPE,
            `File type ${file.mimetype} is not allowed`,
          ),
        );
        return;
      }
      callback(null, true);
    },
  });
}

/**
 * Mount after a disk-buffered multer stage: deletes leftover temp upload files
 * when the response finishes or the connection drops, so failures after multer
 * (validation errors, mid-request aborts) can never leak temp files. No-op for
 * memory-buffered uploads (path is unset). The service consumes/moves the file
 * first — unlink then fails silently.
 */
export function cleanupUploadTempFiles(req: Request, res: Response, next: NextFunction) {
  const sweep = () => {
    const files = [
      ...(req.file ? [req.file] : []),
      ...Object.values(req.files ?? {}).flat(),
    ];
    for (const file of files) {
      if (file.path) void unlink(file.path).catch(() => {});
    }
  };
  res.once('finish', sweep);
  res.once('close', sweep);
  next();
}
