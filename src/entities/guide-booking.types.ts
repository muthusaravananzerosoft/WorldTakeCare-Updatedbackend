/** Guide booking request domain types. */

export const GUIDE_BOOKING_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'] as const;
export type GuideBookingStatus = (typeof GUIDE_BOOKING_STATUSES)[number];

export interface GuideBookingRecord {
  id: number;
  memberId: number;
  guideId: number;
  startDate: string;
  endDate: string;
  travelers: number;
  meetingPoint: string | null;
  message: string | null;
  status: GuideBookingStatus;
  requestedAt: string;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GuideBookingParty {
  id: number;
  firstName: string;
  lastName: string;
}

/** List/detail row — base record joined with member/guide display info. */
export interface GuideBookingDetail extends GuideBookingRecord {
  member: GuideBookingParty;
  guide: GuideBookingParty;
}

/** Validated POST /guide-bookings body. Dates are ISO YYYY-MM-DD. */
export interface CreateGuideBookingInput {
  guideId: number;
  startDate: string;
  endDate: string;
  travelers: number;
  meetingPoint?: string | undefined;
  message?: string | undefined;
}

export type GuideBookingListType = 'sent' | 'received' | 'all';

export interface GuideBookingListFilters {
  status?: GuideBookingStatus | undefined;
  type: GuideBookingListType;
}
