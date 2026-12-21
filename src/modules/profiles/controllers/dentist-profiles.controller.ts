import { DentistProfileRequest, toDentistProfileResponse, toMyDentistProfileResponse } from "../dtos/dentist-profiles.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { dentistProfilesService } from "../container";

/**
 * GET /api/v1/users/me/dentist-profile
 * Returns: 200 { data: { profile, suggestedDisplayName, professionallyVerified } }; profile is null before the first save.
 * Errors: 401, 403 PROFILE_NOT_AVAILABLE (not a dentist). Allowed for PENDING and RESTRICTED accounts (onboarding).
 */
export const getMyDentistProfile: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  sendData(res, 200, toMyDentistProfileResponse(await dentistProfilesService.getMine(user)));
};

/**
 * PUT /api/v1/users/me/dentist-profile
 * Body: { displayName, city, specialty, phone?, languages?, biography? } → 200 { data: DentistProfile }.
 * Errors: 400 VALIDATION_ERROR, 401, 403 PROFILE_NOT_AVAILABLE.
 */
export const saveMyDentistProfile: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const input = parseInput(DentistProfileRequest, req.body);
  const profile = await dentistProfilesService.saveMine(user, input, metaFromNodeRequest(req));
  sendData(res, 200, toDentistProfileResponse(profile));
};
