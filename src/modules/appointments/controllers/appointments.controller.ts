import { IdParams } from "@/platform/validation/id";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import { z } from "zod";
import { appointmentsService } from "../container";
import { AppointmentListQuery, AvailabilityQuery, BookAppointmentRequest, CancelAppointmentRequest, toAppointmentResponse, toAvailabilityResponse } from "../dtos/appointments.dto";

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
