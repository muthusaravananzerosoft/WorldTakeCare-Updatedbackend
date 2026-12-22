export type MemberMediaKind = 'image' | 'video';

/** One photo or video in a member's profile gallery (member_media). */
export interface MemberMediaRecord {
  id: number;
  userId: number;
  kind: MemberMediaKind;
  url: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}
