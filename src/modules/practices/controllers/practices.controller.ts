import { IdParams } from "@/platform/validation/id";
import {
  ClinicNamesRequest,
  CreateClinicRequest,
  LocateAddressRequest,
  LocationRequest,
  LocationReviewsQuery,
  ReviewLocationRequest,
  SetPinRequest,
  toClinicResponse,
  toLocationResponse,
  toLocationReviewResponse,
  toMyPracticeResponse,
  toPracticeLinkResponse,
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

/** POST /api/v1/clinics { publicName, publicNameLatin?, legalName?, location } → 201 { data: { clinic, location } } */
export const createClinic: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const input = parseInput(CreateClinicRequest, req.body);
  const { organization, location } = await practicesService.createClinic(user, input, metaFromNodeRequest(req));
  sendData(res, 201, { clinic: toClinicResponse(organization), location: toLocationResponse(location) });
};

/** PATCH /api/v1/clinics/{id} { publicName, publicNameLatin?, legalName? } – owner → 200 { data: Clinic } */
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

/** PUT /api/v1/locations/{id}/pin { latitude, longitude } – owner places the map point → 200 { data: Location } */
export const setLocationPin: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const point = parseInput(SetPinRequest, req.body);
  sendData(res, 200, toLocationResponse(await practicesService.setPin(user, id, point, metaFromNodeRequest(req))));
};

/** POST /api/v1/locations/{id}/pin/locate – owner: find the address on the map again → 200 { data: Location } */
export const locateLocationAgain: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toLocationResponse(await practicesService.locateAgain(user, id, metaFromNodeRequest(req))));
};

/** POST /api/v1/locations/locate { addressLine1, postalCode, municipality } – verified dentist → 200 { data: { latitude, longitude, municipality } } */
export const locateAddress: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const address = parseInput(LocateAddressRequest, req.body);
  sendData(res, 200, await practicesService.locateAddress(user, address));
};
