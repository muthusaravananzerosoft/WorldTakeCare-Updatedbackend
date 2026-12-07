/**
 * Public contact form — POST /contact. Sent by anonymous visitors; the
 * message is forwarded to the admin inbox, not stored in the database.
 */

export interface ContactInput {
  name: string;
  email: string;
  subject: string;
  message: string;
  /** Honeypot — always empty for humans; bots fill it and get a fake success. */
  website?: string | undefined;
}
