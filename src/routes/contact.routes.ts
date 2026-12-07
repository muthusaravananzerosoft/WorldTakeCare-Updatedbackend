import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { contactController } from '../controllers/contact.controller.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { contactSchema } from '../validators/contact.validation.js';

/**
 * Public contact form — no auth; anonymous visitors send a message that is
 * emailed to the admin inbox. A strict rate limit plus the `website`
 * honeypot keep spam bots out.
 */
const contactLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5 });

export const contactRouter = Router();

contactRouter.get('/', contactController.info);

contactRouter.post('/', contactLimiter, validate({ body: contactSchema }), asyncHandler(contactController.submit));
