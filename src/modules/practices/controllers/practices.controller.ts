import { IdParams } from "@/platform/validation/id";
import {
  ClinicNamesRequest,
  CreateClinicRequest,
  DecidePracticeRequest,
  LocationRequest,
  LocationReviewsQuery,
  PracticeRequestsQuery,
  ReviewLocationRequest,
  SearchLocationsQuery,
  toClinicResponse,
  toLocationResponse,
  toLocationReviewResponse,
  toMyPracticeResponse,
  toPracticeLinkResponse,
  toPracticeRequestResponse,
  toPublicLocationResponse,
} from "../dtos/practices.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { requirePermission } from "@/modules/identity";
import { practicesService } from "../container";

/**
 * Clinics, their addresses (premises) and where dentists practise.
 * Each handler: identify the user → validate input → call the service → send the response DTO.
 * The service checks that the dentist's licence is VERIFIED (403 PROFESSIONAL_NOT_VERIFIED) and who owns what.
 */

/** GET /api/v1/practices/mine → 200 { data: MyPractice[] } (also for PENDING / RESTRICTED accounts). */
export const listMyPractices: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  sendData(res, 200, (await practicesService.listMine(user)).map(toMyPracticeResponse));
};

/** POST /api/v1/clinics { publicName, legalName?, location } → 201 { data: { clinic, location } } */
export const createClinic: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const input = parseInput(CreateClinicRequest, req.body);
  const { organization, location } = await practicesService.createClinic(user, input, metaFromNodeRequest(req));
  sendData(res, 201, { clinic: toClinicResponse(organization), location: toLocationResponse(location) });
};

/** PATCH /api/v1/clinics/{id} { publicName, legalName? } – owner → 200 { data: Clinic } */
export const updateClinic: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const names = parseInput(ClinicNamesRequest, req.body);
  sendData(res, 200, toClinicResponse(await practicesService.updateClinic(user, id, names, metaFromNodeRequest(req))));
};

/** POST /api/v1/clinics/{id}/locations { address… } – owner → 201 { data: Location } */
export const addLocation: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(LocationRequest, req.body);
  sendData(res, 201, toLocationResponse(await practicesService.addLocation(user, id, input, metaFromNodeRequest(req))));
};

/** PATCH /api/v1/locations/{id} { address… } – owner → 200 { data: Location, meta: { backToReview } } */
export const updateLocation: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(LocationRequest, req.body);
  const { location, backToReview } = await practicesService.updateLocation(user, id, input, metaFromNodeRequest(req));
  sendData(res, 200, toLocationResponse(location), { backToReview });
};

/** GET /api/v1/locations?q&page&limit – approved practices a verified dentist can ask to join. */
export const searchLocations: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const query = parseInput(SearchLocationsQuery, req.query);
  const { items, meta } = await practicesService.searchLocations(user, { page: query.page, limit: query.limit, q: query.q });
  sendData(res, 200, items.map(toPublicLocationResponse), { ...meta });
};

/** POST /api/v1/locations/{id}/practice-requests → 201 { data: PracticeLink } */
export const requestToPractise: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 201, toPracticeLinkResponse(await practicesService.requestToPractise(user, id, metaFromNodeRequest(req))));
};

/** GET /api/v1/practice-requests?state – requests and associates at the owner's locations. */
export const listPracticeRequests: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { state } = parseInput(PracticeRequestsQuery, req.query);
  sendData(res, 200, (await practicesService.listRequests(user, state)).map(toPracticeRequestResponse));
};

/** PATCH /api/v1/practice-requests/{id} { decision: APPROVED | DECLINED } – owner. */
export const decidePracticeRequest: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { decision } = parseInput(DecidePracticeRequest, req.body);
  sendData(res, 200, toPracticeLinkResponse(await practicesService.decideRequest(user, id, decision, metaFromNodeRequest(req))));
};

/** DELETE /api/v1/practice-requests/{id} – the dentist withdraws or leaves; the owner revokes an associate. */
export const endPractice: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toPracticeLinkResponse(await practicesService.endPractice(user, id, metaFromNodeRequest(req))));
};

/** GET /api/v1/locations/reviews?state&page&limit – verification.review */
export const listLocationReviews: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const query = parseInput(LocationReviewsQuery, req.query);
  const { items, meta } = await practicesService.listForReview(actor, { page: query.page, limit: query.limit, state: query.state });
  sendData(res, 200, items.map(toLocationReviewResponse), { ...meta });
};

/** PATCH /api/v1/locations/{id}/review { decision: APPROVED } or { decision: REJECTED, reason } – verification.review */
export const reviewLocation: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const { id } = parseInput(IdParams, req.query);
  const body = parseInput(ReviewLocationRequest, req.body);
  const reason = body.decision === "REJECTED" ? body.reason : null;
  sendData(res, 200, toLocationResponse(await practicesService.reviewLocation(actor, id, body.decision, reason, metaFromNodeRequest(req))));
};

/** POST /api/v1/locations/{id}/deactivate – owner → 200 { data: Location } (409 LOCATION_IN_USE, details.blockers) */
export const deactivateLocation: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toLocationResponse(await practicesService.setLocationActive(user, id, false, metaFromNodeRequest(req))));
};

/** POST /api/v1/locations/{id}/reactivate – owner (verified) → 200 { data: Location } */
export const reactivateLocation: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toLocationResponse(await practicesService.setLocationActive(user, id, true, metaFromNodeRequest(req))));
};

/** DELETE /api/v1/locations/{id} – owner → 204 (409 LOCATION_IN_USE, 409 LAST_LOCATION) */
export const deleteLocation: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  await practicesService.deleteLocation(user, id, metaFromNodeRequest(req));
  res.status(204).end();
};

/** POST /api/v1/clinics/{id}/deactivate – owner → 200 { data: Location[] } (409 LOCATION_IN_USE) */
export const deactivateClinic: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, (await practicesService.setClinicActive(user, id, false, metaFromNodeRequest(req))).map(toLocationResponse));
};

/** POST /api/v1/clinics/{id}/reactivate – owner (verified) → 200 { data: Location[] } */
export const reactivateClinic: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, (await practicesService.setClinicActive(user, id, true, metaFromNodeRequest(req))).map(toLocationResponse));
};

/** DELETE /api/v1/clinics/{id} – owner → 204 (409 LOCATION_IN_USE) */
export const deleteClinic: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  await practicesService.deleteClinic(user, id, metaFromNodeRequest(req));
  res.status(204).end();
};
