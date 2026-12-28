import { env } from '../config/env.config.js';
import type { ContactInput } from '../entities/contact.types.js';
import type { MailSender } from '../integrations/mail/mail-sender.interface.js';
import { mailSender } from '../integrations/mail/index.js';
import { emailLayout, para } from '../integrations/mail/email-layout.js';
import { contactMessageRepository } from '../repositories/admin.repository.js';

export interface ContactServiceDeps {
  mail: MailSender;
  /** Admin inbox receiving the message. */
  contactTo: string;
  /**
   * Stores the submission for the admin inbox (GET /admin/contact-messages).
   * Optional — callers that only want the email path can omit it.
   */
  store?: ((input: ContactInput) => Promise<unknown>) | undefined;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Public contact form — stores the message for the admin inbox and forwards
 * it to the admin email with replyTo set to the visitor's address so a normal
 * "Reply" in the mailbox answers them. The message is stored BEFORE mailing
 * so nothing is lost when the mail server is down; honeypot submissions
 * return success without storing or sending.
 */
export function createContactService(deps: ContactServiceDeps) {
  const { mail, contactTo, store } = deps;

  return {
    async submit(input: ContactInput) {
      if (input.website) {
        return { message: 'Thank you — your message has been sent.' };
      }
      const { name, email, subject, message } = input;
      try {
        await store?.(input);
      } catch {
        // Storage is best-effort — never lose the email path over a DB hiccup.
      }
      await mail.send({
        to: contactTo,
        replyTo: `${name} <${email}>`,
        subject: `[WorldTaker Contact] ${subject}`,
        text: `From: ${name} <${email}>\nSubject: ${subject}\n\n${message}`,
        html: emailLayout({
          title: 'New contact message',
          preheader: `${name}: ${subject}`,
          bodyHtml:
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                    style="margin-bottom:16px;font-size:14px;line-height:1.6;color:#1f2937">` +
            `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap"><strong>From:</strong></td>` +
            `<td style="padding:6px 0">${esc(name)} &lt;${esc(email)}&gt;</td></tr>` +
            `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap"><strong>Subject:</strong></td>` +
            `<td style="padding:6px 0">${esc(subject)}</td></tr></table>` +
            `<div style="padding:14px 16px;background-color:#f8f9fc;border:1px solid #e5e9f0;border-radius:10px;
                        font-size:14px;line-height:1.7;color:#1f2937;white-space:pre-wrap">${esc(message).replace(/\n/g, '<br>')}</div>` +
            para('Hit reply to respond directly to the sender — their address is set as Reply-To.'),
          reason: 'This message was sent through the WorldTaker public contact form.',
        }),
      });
      return { message: 'Thank you — your message has been sent.' };
    },
  };
}

export type ContactService = ReturnType<typeof createContactService>;

export const contactService = createContactService({
  mail: mailSender,
  contactTo: env.CONTACT_TO,
  store: (input) =>
    contactMessageRepository.create({
      name: input.name,
      email: input.email,
      subject: input.subject,
      message: input.message,
    }),
});
