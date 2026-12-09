import { createReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, normalize, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { env } from '../../config/env.config.js';

/**
 * Private file store for chat attachments. Unlike MediaStorage (public
 * /uploads), objects here are never served statically — the API streams them
 * through an authenticated route after checking conversation membership.
 */
export interface ChatMediaStorage {
  put(key: string, data: Buffer): Promise<void>;
  /** Absolute path + byte size for streaming via res.sendFile / streams. */
  resolve(key: string): string;
  openRead(key: string): Promise<Readable>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

const ROOT = resolve(env.CHAT_STORAGE_DIR);

/** Resolves a key to a path inside ROOT, refusing traversal outside it. */
function safePath(key: string): string {
  const path = resolve(ROOT, normalize(key));
  if (!path.startsWith(ROOT + '\\') && !path.startsWith(ROOT + '/')) {
    throw new Error(`Unsafe storage key: ${key}`);
  }
  return path;
}

export const chatMediaStorage: ChatMediaStorage = {
  async put(key, data) {
    const path = safePath(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  },

  resolve(key) {
    return safePath(key);
  },

  async openRead(key) {
    return createReadStream(safePath(key));
  },

  async exists(key) {
    try {
      return (await stat(safePath(key))).isFile();
    } catch {
      return false;
    }
  },

  async delete(key) {
    try {
      await unlink(safePath(key));
    } catch {
      // already gone — deletes are best-effort
    }
  },
};
