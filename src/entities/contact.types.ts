/**
 * Public contact form — POST /contact. Sent by anonymous visitors; the
 * message is stored in `contact_messages` (admin inbox) and forwarded to
 * the admin email.
 */

export interface ContactInput {
  name: string;
  email: string;
  subject: string;
  message: string;
  /** Honeypot — always empty for humans; bots fill it and get a fake success. */
  website?: string | undefined;
}
