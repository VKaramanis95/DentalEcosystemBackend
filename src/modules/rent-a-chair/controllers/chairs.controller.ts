import {
  ChairReviewsQuery,
  ChairSearchQuery,
  toPublicChairResponse,
  CreateChairRequest,
  ReviewChairRequest,
  SetChairHoursRequest,
  SetChairRatesRequest,
  UpdateChairRequest,
  toChairHours,
  toChairReviewResponse,
  toOwnedChairResponse,
} from "../dtos/chairs.dto";
import { IdParams } from "@/platform/validation/id";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { requirePermission } from "@/modules/identity";
import { chairsService } from "../container";

/**
 * Chairs of a clinic's address. The service checks that the user is a verified dentist who owns the clinic.
 * Each handler: identify the user → validate input → call the service → send the response DTO.
 */

/** GET /api/v1/locations/{id}/chairs → 200 { data: Chair[] } */
export const listChairs: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, (await chairsService.listForLocation(user, id)).map(toOwnedChairResponse));
};

/** POST /api/v1/locations/{id}/chairs { code, description?, conditions?, exclusions?, facilities?, rates? } → 201 */
export const createChair: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(CreateChairRequest, req.body);
  sendData(res, 201, toOwnedChairResponse(await chairsService.create(user, id, input, metaFromNodeRequest(req))));
};

/** PATCH /api/v1/chairs/{id} { code, description, conditions, exclusions, facilities } → 200, meta.changedLive */
export const updateChair: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(UpdateChairRequest, req.body);
  const { changedLive, ...owned } = await chairsService.update(user, id, input, metaFromNodeRequest(req));
  sendData(res, 200, toOwnedChairResponse(owned), { changedLive });
};

/** DELETE /api/v1/chairs/{id} → 204 */
export const deleteChair: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  await chairsService.delete(user, id, metaFromNodeRequest(req));
  res.status(204).end();
};

/** PUT /api/v1/chairs/{id}/rates { rates: [...] } → 200 */
export const setChairRates: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { rates } = parseInput(SetChairRatesRequest, req.body);
  sendData(res, 200, toOwnedChairResponse(await chairsService.setRates(user, id, rates, metaFromNodeRequest(req))));
};

/** PUT /api/v1/chairs/{id}/hours { days } → 200 (400 OPENING_HOURS_INVALID) – when the chair can be rented */
export const setChairHours: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const body = parseInput(SetChairHoursRequest, req.body);
  sendData(res, 200, toOwnedChairResponse(await chairsService.setHours(user, id, toChairHours(body), metaFromNodeRequest(req))));
};

/** POST /api/v1/chairs/{id}/publish → 200 (409 CHAIR_NOT_READY with details.missing, 400 CHAIR_CONTACT_DETAILS) */
export const publishChair: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { waitingForAddress, ...owned } = await chairsService.publish(user, id, metaFromNodeRequest(req));
  sendData(res, 200, toOwnedChairResponse(owned), { waitingForAddress });
};

/** POST /api/v1/chairs/{id}/unpublish → 200 */
export const unpublishChair: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toOwnedChairResponse(await chairsService.unpublish(user, id, metaFromNodeRequest(req))));
};

/** GET /api/v1/chairs/reviews?toCheck&state&page&limit – verification.review */
export const listChairReviews: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const query = parseInput(ChairReviewsQuery, req.query);
  const { items, meta } = await chairsService.listForReview(actor, { page: query.page, limit: query.limit, state: query.state, toCheck: query.toCheck });
  sendData(res, 200, items.map(toChairReviewResponse), { ...meta });
};

/** PATCH /api/v1/chairs/{id}/review { decision: APPROVED } or { decision: REJECTED, reason } – verification.review */
export const reviewChair: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const { id } = parseInput(IdParams, req.query);
  const body = parseInput(ReviewChairRequest, req.body);
  const chair = await chairsService.review(actor, id, body.decision, body.decision === "REJECTED" ? body.reason : null, metaFromNodeRequest(req));
  sendData(res, 200, { id: chair.id, state: chair.listing.state, reviewedAt: chair.listing.reviewedAt?.toISOString() ?? null, rejectionReason: chair.listing.rejectionReason });
};

/** GET /api/v1/chair-listings – Find a chair (verified dentists); published chairs of other clinics. */
export const searchChairListings: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const query = parseInput(ChairSearchQuery, req.query);
  const { items, meta } = await chairsService.searchPublished(user, query);
  sendData(res, 200, items.map(toPublicChairResponse), { ...meta });
};

/** GET /api/v1/chair-listings/{id} – one published chair (verified dentists). */
export const getChairListing: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toPublicChairResponse(await chairsService.findPublished(user, id)));
};
