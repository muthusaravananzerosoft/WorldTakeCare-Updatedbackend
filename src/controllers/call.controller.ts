import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import { callService } from '../services/call.service.js';

const query = <T>(res: Response) => res.locals.validated.query as T;

export const callController = {
  /** STUN + optional TURN for RTCPeerConnection({ iceServers }). */
  async iceServers(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    sendSuccess(req, res, callService.getIceServers());
  },

  async history(req: Request, res: Response) {
    const q = query<{ before?: number; limit: number }>(res);
    sendSuccess(req, res, await callService.history(req.user!.id, q.before, q.limit));
  },
};
