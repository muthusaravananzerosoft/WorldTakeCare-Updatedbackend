import { env } from '../config/env.config.js';
import type { ContactInput } from '../entities/contact.types.js';
import type { MailSender } from '../integrations/mail/mail-sender.interface.js';
import { mailSender } from '../integrations/mail/index.js';

export interface ContactServiceDeps {
  mail: MailSender;
  /** Admin inbox receiving the message. */
  contactTo: string;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Public contact form — forwards the visitor's message to the admin
 * inbox with replyTo set to the visitor's email so a normal "Reply" in
 * the mailbox answers them. Nothing is stored; the request is stateless.
 * Honeypot submissions return success without sending.
 */
export function createContactService(deps: ContactServiceDeps) {
  const { mail, contactTo } = deps;

  return {
    async submit(input: ContactInput) {
      if (input.website) {
        return { message: 'Thank you — your message has been sent.' };
      }
      const { name, email, subject, message } = input;
      await mail.send({
        to: contactTo,
        replyTo: `${name} <${email}>`,
        subject: `[WorldTaker Contact] ${subject}`,
        text: `From: ${name} <${email}>\nSubject: ${subject}\n\n${message}`,
        html:
          `<p><strong>From:</strong> ${esc(name)} &lt;${esc(email)}&gt;</p>` +
          `<p><strong>Subject:</strong> ${esc(subject)}</p>` +
          `<hr><p>${esc(message).replace(/\n/g, '<br>')}</p>`,
      });
      return { message: 'Thank you — your message has been sent.' };
    },
  };
}

export type ContactService = ReturnType<typeof createContactService>;

export const contactService = createContactService({
  mail: mailSender,
  contactTo: env.CONTACT_TO,
});
