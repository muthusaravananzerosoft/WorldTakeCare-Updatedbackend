import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import type { CreatePostRequest, UpdatePostInput } from '../entities/post.types.js';
import { postService } from '../services/post.service.js';
import type {
  AdminPostsQuery,
  CreateCommentBody,
  ListCommentsQuery,
  ListPostsQuery,
  ListReportsQuery,
  PaginationQuery,
  ReportBody,
} from '../validators/post.validation.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;
const page = (res: Response) => {
  const { page, limit } = query<PaginationQuery>(res);
  return { page, pageSize: limit };
};

/** Single uploaded file from `upload.single('image')`. */
const file = (req: Request) => req.file ?? undefined;

type PostParams = { id: number };
type CommentParams = { id: number; commentId: number };

export const postController = {
  async create(req: Request, res: Response) {
    const result = await postService.create(req.user!, body<CreatePostRequest>(res), file(req));
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async list(req: Request, res: Response) {
    const { userId, type, feed, source } = query<ListPostsQuery>(res);
    sendSuccess(req, res, await postService.list(req.user, { userId, type, feed, source }, page(res)));
  },

  /** GET /admin/posts — every post authored by ANY admin account (visibility bypassed). */
  async listAdmin(req: Request, res: Response) {
    const { type, source } = query<AdminPostsQuery>(res);
    sendSuccess(
      req,
      res,
      await postService.list(req.user!, { authorRole: 'admin', type, source }, page(res)),
    );
  },

  async listSaved(req: Request, res: Response) {
    sendSuccess(req, res, await postService.listSaved(req.user!, page(res)));
  },

  async getById(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.getById(id, req.user));
  },

  async update(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.update(id, req.user!, body<UpdatePostInput>(res)));
  },

  async remove(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    await postService.delete(id, req.user!);
    sendSuccess(req, res, { deleted: true });
  },

  async setImage(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.setImage(id, req.user!, file(req)));
  },

  async setPhoto(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.setImage(id, req.user!, file(req), 'image'));
  },

  async setVideo(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.setImage(id, req.user!, file(req), 'video'));
  },

  async removeImage(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.removeImage(id, req.user!));
  },

  async like(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.like(id, req.user!));
  },

  async unlike(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.unlike(id, req.user!));
  },

  async save(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.save(id, req.user!));
  },

  async unsave(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    sendSuccess(req, res, await postService.unsave(id, req.user!));
  },

  async report(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    const result = await postService.report(id, req.user!, body<ReportBody>(res));
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async listReports(req: Request, res: Response) {
    const { status } = query<ListReportsQuery>(res);
    sendSuccess(req, res, await postService.listReports(status, page(res)));
  },

  async updateReport(req: Request, res: Response) {
    const { reportId } = params<{ reportId: number }>(res);
    const { status } = body<{ status: ListReportsQuery['status'] & string }>(res);
    sendSuccess(req, res, await postService.updateReportStatus(reportId, status, req.user!));
  },

  async addComment(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    const { comment, parentId } = body<CreateCommentBody>(res);
    const result = await postService.addComment(id, req.user!, comment, parentId);
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async addReply(req: Request, res: Response) {
    const { id, commentId } = params<CommentParams>(res);
    const { comment } = body<{ comment: string }>(res);
    const result = await postService.addComment(id, req.user!, comment, commentId);
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async listComments(req: Request, res: Response) {
    const { id } = params<PostParams>(res);
    const { sort } = query<ListCommentsQuery>(res);
    sendSuccess(req, res, await postService.listComments(id, req.user, sort, page(res)));
  },

  async listReplies(req: Request, res: Response) {
    const { id, commentId } = params<CommentParams>(res);
    sendSuccess(req, res, await postService.listReplies(id, commentId, req.user, page(res)));
  },

  async updateComment(req: Request, res: Response) {
    const { id, commentId } = params<CommentParams>(res);
    const { comment } = body<{ comment: string }>(res);
    sendSuccess(req, res, await postService.updateComment(id, commentId, req.user!, comment));
  },

  async deleteComment(req: Request, res: Response) {
    const { id, commentId } = params<CommentParams>(res);
    await postService.deleteComment(id, commentId, req.user!);
    sendSuccess(req, res, { deleted: true });
  },

  async likeComment(req: Request, res: Response) {
    const { id, commentId } = params<CommentParams>(res);
    sendSuccess(req, res, await postService.likeComment(id, commentId, req.user!));
  },

  async unlikeComment(req: Request, res: Response) {
    const { id, commentId } = params<CommentParams>(res);
    sendSuccess(req, res, await postService.unlikeComment(id, commentId, req.user!));
  },
};
