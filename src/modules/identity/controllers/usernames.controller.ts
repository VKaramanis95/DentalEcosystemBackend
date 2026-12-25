import { UsernameCheckRequest, UsernameRequest, toUsernameResponse } from "../dtos/usernames.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "../middleware/require-auth";
import { usernamesService } from "../container";

/** GET /api/v1/users/me/username → 200 { data: { username: Username | null } } */
export const getMyUsername: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const record = await usernamesService.getMine(user);
  sendData(res, 200, { username: record ? toUsernameResponse(record) : null });
};

/** POST /api/v1/usernames/check { username, firstName?, lastName? } – public, for the registration form → 200 { data: { available: true } } */
export const checkUsername: RouteHandler = async (req, res) => {
  const { username, firstName, lastName } = parseInput(UsernameCheckRequest, req.body);
  await usernamesService.checkAvailable(username, [firstName, lastName]);
  sendData(res, 200, { available: true });
};

/**
 * PUT /api/v1/users/me/username { username } → 200 (400 USERNAME_INVALID, 409 USERNAME_TAKEN).
 * Also right after signing up, before the email is confirmed (limited access). Public at once; no staff approval.
 */
export const requestUsername: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const { username } = parseInput(UsernameRequest, req.body);
  sendData(res, 200, toUsernameResponse(await usernamesService.request(user, username, metaFromNodeRequest(req))));
};
