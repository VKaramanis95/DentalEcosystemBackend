import {
  LicenceDetailsRequest,
  LicenceIdParams,
  ListLicencesQuery,
  ReviewLicenceRequest,
  toAdminLicenceResponse,
  toLicenceResponse,
  toMyLicenceResponse,
} from "../dtos/licences.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { requirePermission } from "@/modules/identity";
import { licencesService } from "../container";

/**
 * Professional licence verification.
 * Each handler: identify the user → validate input → call a service → send the response DTO.
 */

/**
 * GET /api/v1/users/me/licence
 * Returns: 200 { data: { required, licence } } – licence is the newest submission or null.
 * Allowed for PENDING and RESTRICTED users too (part of onboarding).
 */
export const getMyLicence: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  sendData(res, 200, toMyLicenceResponse(await licencesService.getMine(user)));
};

/**
 * PUT /api/v1/users/me/licence
 * Body: { registrationNumber, issuingBody, country } → 200 { data: Licence }.
 * Errors: 400 VALIDATION_ERROR, 401, 403 LICENCE_NOT_REQUIRED, 409 LICENCE_ALREADY_VERIFIED.
 * Allowed for PENDING users too, so the website can save it right after registration.
 */
export const submitMyLicence: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const details = parseInput(LicenceDetailsRequest, req.body);
  const licence = await licencesService.submit(user, details, metaFromNodeRequest(req));
  sendData(res, 200, toLicenceResponse(licence));
};

/** GET /api/v1/licences?status&page&limit – permission verification.review → 200 { data: AdminLicence[], meta } */
export const listLicences: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const query = parseInput(ListLicencesQuery, req.query);
  const { items, meta } = await licencesService.listForReview(actor, { page: query.page, limit: query.limit, status: query.status });
  sendData(res, 200, items.map(toAdminLicenceResponse), { ...meta });
};

/**
 * PATCH /api/v1/licences/{id} – permission verification.review
 * Body: { decision: "VERIFIED" } or { decision: "REJECTED", reason } → 200 { data: Licence }.
 * Errors: 400, 401, 403, 404, 409 LICENCE_NOT_PENDING.
 */
export const reviewLicence: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const { id } = parseInput(LicenceIdParams, req.query);
  const body = parseInput(ReviewLicenceRequest, req.body);
  const reason = body.decision === "REJECTED" ? body.reason : null;
  const licence = await licencesService.review(actor, id, body.decision, reason, metaFromNodeRequest(req));
  sendData(res, 200, toLicenceResponse(licence));
};
