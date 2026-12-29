import { IdParams } from "@/platform/validation/id";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { z } from "zod";
import { appointmentsService, favoritesService, reviewsService } from "../container";
import { toDentistCard } from "@/modules/directory";
import {
  AppointmentListQuery,
  AvailabilityQuery,
  BookAppointmentRequest,
  CancelAppointmentRequest,
  NextTimesQuery,
  TimeOffRequest,
  CreateReviewRequest,
  HideReviewRequest,
  ModerateReviewRequest,
  ModerationQuery,
  ReplyReviewRequest,
  ReviewsPageQuery,
  toPublicReview,
  toRatingSummary,
  toReviewResponse,
  toAppointmentResponse,
  toAvailabilityResponse,
  toNextTimesResponse,
  toTimeOffPlaces,
  toTimeOffResponse,
  StaffAppointmentListQuery,
  StaffCancelRequest,
  toStaffAppointmentResponse,
  PhoneRequest,
  RescheduleRequest,
  RescheduleTimesQuery,
} from "../dtos/appointments.dto";

/**
 * Patient appointments. Each handler: identify the user → validate input → call the service → send the response DTO.
 */

const SlugParams = z.object({ slug: z.string().min(1).max(200) });

/** GET /api/v1/dentists/{slug}/availability – public: free starts of one service at one address */
export const getAvailability: RouteHandler = async (req, res) => {
  const { slug } = parseInput(SlugParams, req.query);
  const query = parseInput(AvailabilityQuery, req.query);
  sendData(res, 200, toAvailabilityResponse(await appointmentsService.availability(slug, query)));
};

/** GET /api/v1/dentists/next-times?ids=&service=&days= – public: each card's first free times */
export const getNextTimes: RouteHandler = async (req, res) => {
  const { ids, service, days } = parseInput(NextTimesQuery, req.query);
  sendData(res, 200, toNextTimesResponse(await appointmentsService.nextTimes(ids, { service, days })));
};

/** POST /api/v1/appointments → 201 (patients; 409 SLOT_NOT_AVAILABLE, APPOINTMENT_OVERLAP, APPOINTMENT_LIMIT) */
export const bookAppointment: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const input = parseInput(BookAppointmentRequest, req.body);
  sendData(res, 201, toAppointmentResponse(await appointmentsService.book(user, input, metaFromNodeRequest(req)), user.id));
};

/** GET /api/v1/appointments/mine?scope=upcoming|past – the patient's visits */
export const listMyAppointments: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { scope, page, limit } = parseInput(AppointmentListQuery, req.query);
  const { items, meta } = await appointmentsService.listMine(user, scope, { page, limit });
  sendData(res, 200, items.map((view) => toAppointmentResponse(view, user.id)), { ...meta });
};

/** GET /api/v1/appointments/dentist?scope=upcoming|past – the dentist's visits at every address */
export const listDentistAppointments: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { scope, page, limit } = parseInput(AppointmentListQuery, req.query);
  const { items, meta } = await appointmentsService.listForDentist(user, scope, { page, limit });
  sendData(res, 200, items.map((view) => toAppointmentResponse(view, user.id)), { ...meta });
};

/** GET /api/v1/appointments/{id}/reschedule-times?from=&days= – the patient's free times to move the visit to */
export const getRescheduleTimes: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const query = parseInput(RescheduleTimesQuery, req.query);
  sendData(res, 200, await appointmentsService.rescheduleTimes(user, id, query));
};

/** POST /api/v1/appointments/{id}/reschedule { date, time } – the patient moves the visit; the dentist is told */
export const rescheduleAppointment: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(RescheduleRequest, req.body);
  sendData(res, 200, toAppointmentResponse(await appointmentsService.reschedule(user, id, input, metaFromNodeRequest(req)), user.id));
};

/** GET /api/v1/appointments/phone – the patient's own mobile for appointments */
export const getMyPhone: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  sendData(res, 200, { phone: await appointmentsService.myPhone(user) });
};

/** PUT /api/v1/appointments/phone { phone } – the patient changes it */
export const setMyPhone: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { phone } = parseInput(PhoneRequest, req.body);
  sendData(res, 200, { phone: await appointmentsService.setMyPhone(user, phone, metaFromNodeRequest(req)) });
};

/** GET /api/v1/appointments/staff?userId=&side=&scope= – staff (users.read): a person's visits and record */
export const listStaffAppointments: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { userId, side, scope, page, limit } = parseInput(StaffAppointmentListQuery, req.query);
  const { items, meta, history } = await appointmentsService.listForStaff(user, userId, side, scope, { page, limit });
  sendData(res, 200, items.map((view) => toStaffAppointmentResponse(view)), { ...meta, history });
};

/** POST /api/v1/appointments/{id}/staff-cancel { reason } – staff (support.manage), until the start */
export const staffCancelAppointment: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { reason } = parseInput(StaffCancelRequest, req.body);
  sendData(res, 200, toStaffAppointmentResponse(await appointmentsService.cancelByStaff(user, id, reason, metaFromNodeRequest(req))));
};

/** GET /api/v1/appointments/{id} – for its patient or dentist */
export const getAppointment: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toAppointmentResponse(await appointmentsService.get(user, id), user.id));
};

/** POST /api/v1/appointments/{id}/cancel { reason? } – the patient or the dentist, until the start */
export const cancelAppointment: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { reason } = parseInput(CancelAppointmentRequest, req.body ?? {});
  sendData(res, 200, toAppointmentResponse(await appointmentsService.cancel(user, id, reason ?? null, metaFromNodeRequest(req)), user.id));
};

/** POST /api/v1/appointments/{id}/complete – the dentist, from the start */
export const completeAppointment: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toAppointmentResponse(await appointmentsService.complete(user, id, metaFromNodeRequest(req)), user.id));
};

/** POST /api/v1/appointments/{id}/no-show – the dentist, 30 minutes after the start */
export const markAppointmentNoShow: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toAppointmentResponse(await appointmentsService.markNoShow(user, id, metaFromNodeRequest(req)), user.id));
};

/** GET /api/v1/appointments/time-off – the dentist's time off not yet over; meta.places = where it can be taken */
export const listTimeOff: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { items, places } = await appointmentsService.listTimeOff(user);
  sendData(res, 200, items.map(toTimeOffResponse), { places: toTimeOffPlaces(places) });
};

/** POST /api/v1/appointments/time-off → 201 (409 TIME_OFF_CONFLICTS lists booked visits; again with cancelAppointments) */
export const addTimeOff: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const input = parseInput(TimeOffRequest, req.body);
  const { timeOff, appointmentsCancelled } = await appointmentsService.addTimeOff(user, input, metaFromNodeRequest(req));
  sendData(res, 201, toTimeOffResponse(timeOff), { appointmentsCancelled });
};

/** DELETE /api/v1/appointments/time-off/{id} → 204 */
export const removeTimeOff: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  await appointmentsService.removeTimeOff(user, id, metaFromNodeRequest(req));
  res.status(204).end();
};

// ── Reviews ──────────────────────────────────────────────

/** POST /api/v1/appointments/{id}/review → 201 – the patient of a completed visit, within 30 days, once */
export const createReview: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(CreateReviewRequest, req.body);
  sendData(res, 201, toReviewResponse(await reviewsService.create(user, id, input, metaFromNodeRequest(req))));
};

/** GET /api/v1/reviews/received – the dentist's reviews (all states); meta.summary */
export const listReceivedReviews: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { page, limit } = parseInput(ReviewsPageQuery, req.query);
  const { items, meta, summary } = await reviewsService.listReceived(user, { page, limit });
  sendData(res, 200, items.map(toReviewResponse), { ...meta, summary: toRatingSummary(summary) });
};

/** GET /api/v1/reviews/mine – the patient's own reviews with their states */
export const listMyReviews: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { page, limit } = parseInput(ReviewsPageQuery, req.query);
  const { items, meta } = await reviewsService.listMine(user, { page, limit });
  sendData(res, 200, items.map(toReviewResponse), { ...meta });
};

// ── Favourite dentists ───────────────────────────────────

/** GET /api/v1/favorites – the patient's saved dentists still listed, as search cards */
export const listFavorites: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  sendData(res, 200, (await favoritesService.list(user)).map((dentist) => toDentistCard(dentist, true)));
};

/** GET /api/v1/favorites/ids – the saved dentist ids (for the hearts) */
export const listFavoriteIds: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  sendData(res, 200, { ids: await favoritesService.ids(user) });
};

/** PUT /api/v1/favorites/{id} – save a listed dentist; DELETE removes it */
export const addFavorite: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  await favoritesService.add(user, id);
  sendData(res, 200, { ids: await favoritesService.ids(user) });
};

export const removeFavorite: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  await favoritesService.remove(user, id);
  sendData(res, 200, { ids: await favoritesService.ids(user) });
};

/** POST /api/v1/reviews/{id}/reply – the dentist's one reply (public once approved) */
export const replyToReview: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { reply } = parseInput(ReplyReviewRequest, req.body);
  sendData(res, 200, toReviewResponse(await reviewsService.reply(user, id, reply, metaFromNodeRequest(req))));
};

/** GET /api/v1/dentists/{slug}/reviews – public; meta.summary */
export const listDentistReviews: RouteHandler = async (req, res) => {
  const { slug } = parseInput(SlugParams, req.query);
  const { page, limit } = parseInput(ReviewsPageQuery, req.query);
  const { items, meta, summary } = await reviewsService.listPublic(slug, { page, limit });
  sendData(res, 200, items.map(toPublicReview), { ...meta, summary: toRatingSummary(summary) });
};

/** GET /api/v1/reviews/moderation?state= – staff (verification.review) */
export const listReviewsForModeration: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { state, page, limit } = parseInput(ModerationQuery, req.query);
  const { items, meta } = await reviewsService.listForModeration(user, state, { page, limit });
  sendData(res, 200, items.map(toReviewResponse), { ...meta });
};

/** POST /api/v1/reviews/{id}/moderate { part, decision, reason? } – staff */
export const moderateReview: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const input = parseInput(ModerateReviewRequest, req.body);
  sendData(res, 200, toReviewResponse(await reviewsService.moderate(user, id, input, metaFromNodeRequest(req))));
};

/** POST /api/v1/reviews/{id}/hide { hidden, reason? } – staff */
export const hideReview: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const { hidden, reason } = parseInput(HideReviewRequest, req.body);
  sendData(res, 200, toReviewResponse(await reviewsService.setHidden(user, id, hidden, reason ?? null, metaFromNodeRequest(req))));
};
