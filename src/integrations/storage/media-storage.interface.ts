/**
 * Binary object storage for member media. Replaces legacy local-disk folders
 * (`users/{id}/`, `users/{id}/avata/`, `img/node/`) which stored uploads —
 * including scripts — inside the public web root.
 */
export interface StoredObject {
  key: string;
  url: string;
  contentType: string;
  sizeBytes: number;
}

export interface MediaStorage {
  put(key: string, data: Buffer, contentType: string): Promise<StoredObject>;
  /**
   * Store an object already on local disk (disk-buffered multer uploads).
   * Implementations should move/rename rather than read into memory; callers
   * fall back to put() when this is not implemented.
   */
  putFile?(key: string, sourcePath: string, contentType: string): Promise<StoredObject>;
  delete(key: string): Promise<void>;
  /** Public or signed URL served back to clients. */
  getUrl(key: string): string;
}
