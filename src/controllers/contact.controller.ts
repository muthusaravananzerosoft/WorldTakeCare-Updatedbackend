import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import type { ContactInput } from '../entities/contact.types.js';
import { contactService } from '../services/contact.service.js';

const body = <T>(res: Response) => res.locals.validated.body as T;

export const contactController = {
  async submit(req: Request, res: Response) {
    sendSuccess(req, res, await contactService.submit(body<ContactInput>(res)));
  },

  info(req: Request, res: Response) {
    sendSuccess(req, res, {
      service: 'contact',
      endpoints: ['POST /'],
    });
  },
};
