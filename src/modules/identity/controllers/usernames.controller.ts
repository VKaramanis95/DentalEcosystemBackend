import { IdParams } from "@/platform/validation/id";
import { ReviewUsernameRequest, UsernameRequest, UsernameReviewsQuery, toUsernameResponse, toUsernameReviewResponse } from "../dtos/usernames.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "../middleware/require-auth";
import { requirePermission } from "../middleware/require-permission";
import { usernamesService } from "../container";

/** GET /api/v1/users/me/username → 200 { data: { username: Username | null } } */
export const getMyUsername: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const record = await usernamesService.getMine(user);
  sendData(res, 200, { username: record ? toUsernameResponse(record) : null });
};

/** PUT /api/v1/users/me/username { username } → 200 (400 USERNAME_INVALID, 409 USERNAME_TAKEN) */
export const requestUsername: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { username } = parseInput(UsernameRequest, req.body);
  sendData(res, 200, toUsernameResponse(await usernamesService.request(user, username, metaFromNodeRequest(req))));
};

/** GET /api/v1/usernames/reviews?state&page&limit – verification.review */
export const listUsernameReviews: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const query = parseInput(UsernameReviewsQuery, req.query);
  const { items, meta } = await usernamesService.listForReview(actor, { page: query.page, limit: query.limit, state: query.state });
  sendData(res, 200, items.map(toUsernameReviewResponse), { ...meta });
};

/** PATCH /api/v1/usernames/{id}/review { decision: APPROVED } or { decision: REJECTED, reason } – id is the user id */
export const reviewUsername: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const { id } = parseInput(IdParams, req.query);
  const body = parseInput(ReviewUsernameRequest, req.body);
  const record = await usernamesService.review(actor, id, body.decision, body.decision === "REJECTED" ? body.reason : null, metaFromNodeRequest(req));
  sendData(res, 200, toUsernameResponse(record));
};
