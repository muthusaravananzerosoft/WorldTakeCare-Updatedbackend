import { z } from 'zod';

/**
 * POST /contact — public contact form. `website` is a hidden honeypot:
 * real users never fill it; bots that do get a fake success (the service
 * swallows it) so the trap stays invisible. Subject is short (form offers
 * a "how can we help" prompt); message allows longer free text.
 */
export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.email('Must be a valid email address').toLowerCase(),
  subject: z.string().trim().min(2, 'Subject must be at least 2 characters').max(150),
  message: z.string().trim().min(10, 'Message must be at least 10 characters').max(5000),
  website: z.string().optional(),
});
