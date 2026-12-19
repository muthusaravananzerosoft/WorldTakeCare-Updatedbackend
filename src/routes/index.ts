import { Router } from 'express';
import { adminRouter } from './admin.routes.js';
import { authRouter } from './auth.routes.js';
import { callRouter } from './call.routes.js';
import { chatRouter } from './chat.routes.js';
import { connectionRouter } from './connection.routes.js';
import { contactRouter } from './contact.routes.js';
import { contentRouter } from './content.routes.js';
import { discoveryRouter } from './discovery.routes.js';
import { favoriteRouter } from './favorite.routes.js';
import { guideBookingRouter } from './guide-booking.routes.js';
import { friendRouter } from './friend.routes.js';
import { guideProfileRouter } from './guide-profile.routes.js';
import { guideReviewRouter } from './guide-review.routes.js';
import { guideRouter } from './guide.routes.js';
import { healthRouter } from './health.routes.js';
import { notificationRouter } from './notification.routes.js';
import { postRouter } from './post.routes.js';
import { presenceRouter } from './presence.routes.js';
import { referenceRouter } from './reference.routes.js';
import { userRouter } from './user.routes.js';

/**
 * Central route registration for /api/v1.
 * Mount implemented feature routers here at their registered base paths.
 */
export const apiRouter = Router();

apiRouter.use('/auth', authRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/health', healthRouter);
apiRouter.use('/posts', postRouter);
apiRouter.use('/connections', connectionRouter);
apiRouter.use('/discovery', discoveryRouter);
apiRouter.use('/contact', contactRouter);
apiRouter.use('/content', contentRouter);
apiRouter.use('/favorites', favoriteRouter);
apiRouter.use('/friends', friendRouter);
// Public routes mount first — guideProfileRouter applies auth at router level
// and would 401 public paths. /me/* still reaches it (/:id can't match 2+ segments).
apiRouter.use('/guides', guideRouter);
apiRouter.use('/guides', guideProfileRouter);
apiRouter.use('/guide-bookings', guideBookingRouter);
apiRouter.use('/guide-reviews', guideReviewRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/reference', referenceRouter);
apiRouter.use('/chat', chatRouter);
apiRouter.use('/calls', callRouter);
apiRouter.use('/presence', presenceRouter);
apiRouter.use('/notifications', notificationRouter);
