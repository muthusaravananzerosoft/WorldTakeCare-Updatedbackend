import { ERROR_CODES } from '../../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../../common/constants/http-status.constants.js';
import { AppError } from '../../common/errors/app-error.js';

/** MP3 signatures: ID3v2 tag ("ID3") or an MPEG audio frame sync (0xFF Ex). */
const MAGIC: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  {
    mime: 'audio/mpeg',
    ext: 'mp3',
    test: (b) =>
      b.length > 3 &&
      (b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)),
  },
];

/** Legacy allowed MP3 up to 10 MB (R-13). */
export const AUDIO_MAX_BYTES = 10 * 1024 * 1024;

/** Validates an uploaded MP3 buffer by signature; returns the real type + narrowed file. */
export function validateAudioUpload(file: Express.Multer.File | undefined): {
  mime: string;
  ext: string;
  file: Express.Multer.File;
} {
  if (!file) throw AppError.badRequest('An audio file is required');
  if (file.size > AUDIO_MAX_BYTES || file.buffer.length > AUDIO_MAX_BYTES) {
    throw AppError.badRequest('Audio must be 10 MB or smaller');
  }
  const type = MAGIC.find((m) => m.mime === file.mimetype && m.test(file.buffer));
  if (!type) {
    throw new AppError(
      HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE,
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      'File content is not a valid MP3',
    );
  }
  return { ...type, file };
}
