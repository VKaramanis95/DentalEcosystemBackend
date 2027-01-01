import { CloseMyAccountRequest, UpdateMyLocaleRequest, UpdateMyNameRequest, toMeResponse } from "../dtos/users.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { accountClosureService, usersService } from "../container";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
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

/**
 * PATCH /api/v1/users/me/name { firstName, lastName, nameLatin? }
 * Patients only (403 FORBIDDEN otherwise): professionals' names are checked against their licence.
 * Returns 200 { data: MeResponse }. Errors: 400 VALIDATION_ERROR (1–80 characters each), 401, 403.
 */
export const updateMyName: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { firstName, lastName, nameLatin } = parseInput(UpdateMyNameRequest, req.body);
  sendData(res, 200, toMeResponse(await usersService.renameMe(user.id, firstName, lastName, metaFromNodeRequest(req), nameLatin)));
};

/**
 * PUT /api/v1/users/me/locale { locale: "el" | "en" }
 * The language the user reads the platform in; emails are written in it. The website sends it at sign-in and when
 * the user switches language. Returns 200 { data: MeResponse }. Errors: 400 VALIDATION_ERROR, 401.
 */
export const updateMyLocale: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const { locale } = parseInput(UpdateMyLocaleRequest, req.body);
  sendData(res, 200, toMeResponse(await usersService.setMyLocale(user.id, locale)));
};

/**
 * POST /api/v1/users/me/closure { password }
 * The user closes their own account: sessions end, upcoming appointments and chair rentals are cancelled, sign-in
 * stops, and the personal data is erased after 30 days. Returns 200 { data: { erasureAfter }, meta: { appointmentsCancelled,
 * rentalsCancelled, rentalRequestsClosed } }. Errors: 400 WRONG_PASSWORD, 401, 403 (staff), 422 (already closing).
 */
export const closeMyAccount: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const { password } = parseInput(CloseMyAccountRequest, req.body);
  const { effects, erasureAfter } = await accountClosureService.closeMyAccount(user.id, password, metaFromNodeRequest(req));
  sendData(res, 200, { erasureAfter: erasureAfter.toISOString() }, {
    appointmentsCancelled: effects.appointmentsCancelled ?? 0,
    rentalsCancelled: effects.rentalsCancelled ?? 0,
    rentalRequestsClosed: effects.rentalRequestsClosed ?? 0,
  });
};
