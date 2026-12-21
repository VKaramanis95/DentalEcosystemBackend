import { toMeResponse } from "../dtos/users.dto";
import { sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "../middleware/require-auth";

/**
 * The signed-in user's own account.
 * Each handler: identify the user → validate input → call a service → send the response DTO.
 */

/**
 * GET /api/v1/users/me
 * Receives: nothing (identity comes from the session cookie or `Authorization: Bearer <token>`).
 * Returns:  200 { data: MeResponse } (src/modules/identity/dtos/users.dto.ts). Allowed for PENDING and RESTRICTED users too.
 * Errors:   401 UNAUTHORIZED
 */
export const getMe: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  sendData(res, 200, toMeResponse(user));
};
