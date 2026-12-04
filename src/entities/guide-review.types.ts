/** Guide review domain types. */

export const GUIDE_REVIEW_STATUSES = ['published', 'hidden'] as const;
export type GuideReviewStatus = (typeof GUIDE_REVIEW_STATUSES)[number];

export interface GuideReviewRecord {
  id: number;
  bookingId: number;
  memberId: number;
  guideId: number;
  rating: number;
  comment: string | null;
  status: GuideReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface GuideReviewAuthor {
  id: number;
  firstName: string;
  lastName: string;
}

/** Public review row — booking/member internal ids are not exposed. */
export interface GuideReviewPublic {
  id: number;
  guideId: number;
  rating: number;
  comment: string | null;
  member: GuideReviewAuthor;
  createdAt: string;
  updatedAt: string;
}

/** Validated POST /guide-reviews body. */
export interface CreateGuideReviewInput {
  bookingId: number;
  rating: number;
  comment?: string | undefined;
}

/** Validated PATCH /guide-reviews/:id body. At least one key is present. */
export interface UpdateGuideReviewInput {
  rating?: number | undefined;
  comment?: string | null | undefined;
}
