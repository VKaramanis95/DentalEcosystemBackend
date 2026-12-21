import { z } from "zod";
import { paginationQuery } from "@/platform/validation/pagination";
import { MAX_USERNAME_LENGTH, MAX_USERNAME_REASON_LENGTH, USERNAME_STATES, type PublicUsername } from "../models/username.model";
import type { UsernameReviewItem } from "../repositories/usernames.repository";

/** PUT /api/v1/users/me/username – the rules themselves are checked by the model (400 USERNAME_INVALID, details.reason). */
export const UsernameRequest = z.object({ username: z.string().trim().min(1).max(MAX_USERNAME_LENGTH) });

/** GET /api/v1/usernames/reviews?state=&page=&limit= */
export const UsernameReviewsQuery = paginationQuery(["submittedAt"]).extend({ state: z.enum(USERNAME_STATES).optional() });

/** PATCH /api/v1/usernames/{id}/review */
export const ReviewUsernameRequest = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("APPROVED") }),
  z.object({ decision: z.literal("REJECTED"), reason: z.string().trim().min(3).max(MAX_USERNAME_REASON_LENGTH) }),
]);

export const UsernameResponse = z.object({
  /** The latest requested name. */
  username: z.string(),
  state: z.enum(USERNAME_STATES),
  /** What others see; null until a username has been approved. */
  approvedUsername: z.string().nullable(),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
});

/** GET /api/v1/users/me/username – `username` is null before the first request. */
export const MyUsernameResponse = z.object({ username: UsernameResponse.nullable() });

export const UsernameReviewResponse = UsernameResponse.extend({
  user: z.object({
    id: z.string(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    name: z.string(),
    email: z.email(),
    accountType: z.string().nullable(),
  }),
});

export function toUsernameResponse(record: PublicUsername): z.infer<typeof UsernameResponse> {
  return {
    username: record.username,
    state: record.state,
    approvedUsername: record.approvedUsername,
    submittedAt: record.submittedAt.toISOString(),
    reviewedAt: record.reviewedAt?.toISOString() ?? null,
    rejectionReason: record.rejectionReason,
  };
}

export const toUsernameReviewResponse = ({ username, user }: UsernameReviewItem): z.infer<typeof UsernameReviewResponse> => ({
  ...toUsernameResponse(username),
  user: { ...user },
});
