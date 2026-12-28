import { IdParams } from "@/platform/validation/id";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "@/modules/identity";
import {
  LocationServicesRequest,
  OpeningHoursRequest,
  serviceCatalog,
  toLocationServiceResponse,
  toOpeningDays,
  toOpeningHoursResponse,
  toServiceInputs,
} from "../dtos/location-details.dto";
import { locationDetailsService } from "../container";

/** Opening hours and services of an address; the clinic owner reads and replaces them. */

/** GET /api/v1/locations/{id}/hours → 200 { data: { timezone, days } } – when the dentist sees his own patients */
export const getOpeningHours: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, toOpeningHoursResponse(await locationDetailsService.getOpeningHours(user, id)));
};

/** PUT /api/v1/locations/{id}/hours { days } → 200 (400 OPENING_HOURS_INVALID, details.reason, details.weekday) */
export const setOpeningHours: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const body = parseInput(OpeningHoursRequest, req.body);
  const saved = await locationDetailsService.setOpeningHours(user, id, toOpeningDays(body), metaFromNodeRequest(req));
  sendData(res, 200, toOpeningHoursResponse(saved));
};

/** GET /api/v1/locations/{id}/services → 200 { data: Service[] } */
export const getLocationServices: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  sendData(res, 200, (await locationDetailsService.getServices(user, id)).map(toLocationServiceResponse));
};

/** PUT /api/v1/locations/{id}/services { services } → 200 (400 LOCATION_SERVICES_INVALID, details.reason, details.index) */
export const setLocationServices: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const { id } = parseInput(IdParams, req.query);
  const body = parseInput(LocationServicesRequest, req.body);
  const saved = await locationDetailsService.setServices(user, id, toServiceInputs(body), metaFromNodeRequest(req));
  sendData(res, 200, saved.map(toLocationServiceResponse));
};

/** GET /api/v1/users/me/services → 200 { data: Service[] } – a dentist's own services (shown where they rent a chair) */
export const getMyServices: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  sendData(res, 200, (await locationDetailsService.getMyServices(user)).map(toLocationServiceResponse));
};

/** PUT /api/v1/users/me/services { services } → 200 (400 LOCATION_SERVICES_INVALID) */
export const setMyServices: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req);
  const body = parseInput(LocationServicesRequest, req.body);
  const saved = await locationDetailsService.setMyServices(user, toServiceInputs(body), metaFromNodeRequest(req));
  sendData(res, 200, saved.map(toLocationServiceResponse));
};

/** GET /api/v1/service-catalog → 200 { data: [{ code, durationMinutes }] } (names are translated in the apps) */
export const getServiceCatalog: RouteHandler = async (req, res) => {
  await requireAuth(req, { allowLimitedAccess: true });
  sendData(res, 200, serviceCatalog());
};
