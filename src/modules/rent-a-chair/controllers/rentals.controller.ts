import { CancelRentalRequest, CreateRentalRequest, DeclineRentalRequest, RateRentalRequest, RentalDirectoryRequest, RentalListQuery, toRentalResponse, toRentalStandingResponse, toSideStandingResponse } from "../dtos/rentals.dto";
import { IdParams } from "@/platform/validation/id";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { rentalsService } from "../container";

/**
 * Chair rentals: a verified dentist asks for a found chair; the clinic owner accepts or declines.
 * Each handler: identify the user → validate input → call the service → send the response DTO.
 */

/** POST /api/v1/chair-listings/{id}/rentals → 201 { data: Rental } (409 CHAIR_NOT_AVAILABLE, RENTAL_DUPLICATE, OWN_CHAIR; 400 RENTAL_MINIMUM, RENTAL_PERIOD) */
export const requestRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(CreateRentalRequest, req.body);
  sendData(res, 201, toRentalResponse(await rentalsService.request(user, id, input, metaFromNodeRequest(req)), user.id));
};

/** GET /api/v1/rentals/mine?status=&page=&limit= – my requests and rentals as a renter */
export const listMyRentals: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const query = parseInput(RentalListQuery, req.query);
  const { items, meta } = await rentalsService.listMine(user, { ...query, statuses: query.status });
  sendData(res, 200, items.map((view) => toRentalResponse(view, user.id)), { ...meta });
};

/** GET /api/v1/rentals/incoming?status=&chairId=&page=&limit= – requests and rentals of my clinics' chairs */
export const listIncomingRentals: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const query = parseInput(RentalListQuery, req.query);
  const { items, meta } = await rentalsService.listIncoming(user, { ...query, statuses: query.status });
  sendData(res, 200, items.map((view) => toRentalResponse(view, user.id)), { ...meta });
};

/** GET /api/v1/rentals/{id} – for the renter or an owner of the clinic */
export const getRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toRentalResponse(await rentalsService.get(user, id), user.id));
};

/** POST /api/v1/rentals/{id}/accept → 200, meta.autoDeclined = overlapping requests declined */
export const acceptRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { view, autoDeclined } = await rentalsService.accept(user, id, metaFromNodeRequest(req));
  sendData(res, 200, toRentalResponse(view, user.id), { autoDeclined });
};

/** POST /api/v1/rentals/{id}/decline { reason? } → 200 */
export const declineRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { reason } = parseInput(DeclineRentalRequest, req.body ?? {});
  sendData(res, 200, toRentalResponse(await rentalsService.decline(user, id, reason ?? null, metaFromNodeRequest(req)), user.id));
};

/** POST /api/v1/rentals/{id}/withdraw → 200 (the requester, while it waits) */
export const withdrawRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toRentalResponse(await rentalsService.withdraw(user, id, metaFromNodeRequest(req)), user.id));
};

/** PUT /api/v1/rentals/{id}/directory { shown } – renter: show these days in "Find a dentist" → 200 */
export const setRentalDirectory: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { shown } = parseInput(RentalDirectoryRequest, req.body);
  sendData(res, 200, toRentalResponse(await rentalsService.setShownInDirectory(user, id, shown, metaFromNodeRequest(req)), user.id));
};

/** POST /api/v1/rentals/{id}/review { stars, comment? } → 200 (409 RENTAL_REVIEW_NOT_ALLOWED, RENTAL_REVIEW_EXISTS) */
export const rateRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(RateRentalRequest, req.body);
  sendData(res, 200, toRentalResponse(await rentalsService.rate(user, id, input, metaFromNodeRequest(req)), user.id));
};

/** POST /api/v1/rentals/{id}/cancel { reason? } → 200, meta.standing (409 RENTAL_CANCEL_TOO_LATE, RENTAL_STATE) */
export const cancelRental: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { reason } = parseInput(CancelRentalRequest, req.body ?? {});
  const { view, standing, appointmentsCancelled } = await rentalsService.cancel(user, id, reason ?? null, metaFromNodeRequest(req));
  sendData(res, 200, toRentalResponse(view, user.id), { standing: toSideStandingResponse(standing), appointmentsCancelled });
};

/** GET /api/v1/rentals/standing → 200 { data: { renter, host } } */
export const getRentalStanding: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  sendData(res, 200, toRentalStandingResponse(await rentalsService.standing(user)));
};
