import { z } from "zod";
import { MAX_USERNAME_LENGTH, USERNAME_STATES, type PublicUsername } from "../models/username.model";

/** PUT /api/v1/users/me/username – the rules themselves are checked by the model (400 USERNAME_INVALID, details.reason). */
export const UsernameRequest = z.object({ username: z.string().trim().min(1).max(MAX_USERNAME_LENGTH) });

/** POST /api/v1/usernames/check – before signing up: is this username allowed and free? The names are checked against it. */
export const UsernameCheckRequest = UsernameRequest.extend({
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
});

export const UsernameResponse = z.object({
  /** The username (public at once since 25 Dec 2026). */
  username: z.string(),
  /** APPROVED; PENDING/REJECTED only on accounts from before usernames stopped needing approval. */
  state: z.enum(USERNAME_STATES),
  /** What others see. */
  approvedUsername: z.string().nullable(),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
});

/** GET /api/v1/users/me/username – `username` is null before the first request. */
export const MyUsernameResponse = z.object({ username: UsernameResponse.nullable() });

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
