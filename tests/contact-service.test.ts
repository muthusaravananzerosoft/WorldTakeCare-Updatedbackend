import { describe, expect, it, vi } from 'vitest';
import type { MailMessage, MailSender } from '../src/integrations/mail/mail-sender.interface.js';
import { createContactService } from '../src/services/contact.service.js';

function fakeMail() {
  const sent: MailMessage[] = [];
  const mail: MailSender = { send: vi.fn(async (m) => void sent.push(m)) };
  return { mail, sent };
}

const INPUT = {
  name: 'Jeril Samson',
  email: 'lefor58975@linuzer.com',
  subject: 'How can we help?',
  message: 'Tell us what is on your mind.',
};

describe('contactService.submit', () => {
  it('forwards the message to the admin inbox with replyTo set to the visitor', async () => {
    const { mail, sent } = fakeMail();
    const svc = createContactService({ mail, contactTo: 'admin@test.com' });

    const res = await svc.submit(INPUT);

    expect(res.message).toContain('sent');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('admin@test.com');
    expect(sent[0]!.replyTo).toBe('Jeril Samson <lefor58975@linuzer.com>');
    expect(sent[0]!.subject).toBe('[WorldTaker Contact] How can we help?');
    expect(sent[0]!.text).toContain('Jeril Samson');
    expect(sent[0]!.text).toContain('Tell us what is on your mind.');
  });

  it('escapes HTML in the visitor fields inside the html body', async () => {
    const { mail, sent } = fakeMail();
    const svc = createContactService({ mail, contactTo: 'a@t.com' });

    await svc.submit({ ...INPUT, name: '<b>Evil</b>', message: '<script>alert(1)</script>' });

    expect(sent[0]!.html).toContain('&lt;b&gt;Evil&lt;/b&gt;');
    expect(sent[0]!.html).not.toContain('<script>');
  });

  it('honeypot submissions return success without sending mail', async () => {
    const { mail, sent } = fakeMail();
    const svc = createContactService({ mail, contactTo: 'a@t.com' });

    const res = await svc.submit({ ...INPUT, website: 'spam-bot-fill' });

    expect(res.message).toContain('sent');
    expect(sent).toHaveLength(0);
    expect(mail.send).not.toHaveBeenCalled();
  });
});
