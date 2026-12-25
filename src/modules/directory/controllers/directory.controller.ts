import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { optionalAuth } from "@/modules/identity";
import { AreasResponse, DentistSearchQuery, DentistSlugParams, toDentistCard, toMapPin, toPublicDentist } from "../dtos/directory.dto";
import { directoryService } from "../container";

/**
 * "Find a dentist": public, no sign-in needed. A signed-in visitor also sees the prices dentists show to signed-in users;
 * `meta.signedIn` tells the website whether to offer "sign in to see prices".
 */

/** GET /api/v1/dentists?q=&area=&specialty=&service=&language=&page=&limit= → 200 { data: { items, pins }, meta } */
export const searchDentists: RouteHandler = async (req, res) => {
  const query = parseInput(DentistSearchQuery, req.query);
  const [viewer, result] = await Promise.all([optionalAuth(req), directoryService.search(query)]);
  const signedIn = viewer !== null;
  sendData(res, 200, { items: result.items.map((dentist) => toDentistCard(dentist, signedIn, query.service)), pins: result.pins.map(toMapPin) }, { ...result.meta, signedIn });
};

/** GET /api/v1/dentists/{slug} → 200 { data: PublicDentist, meta: { signedIn } } or 404 */
export const getPublicDentist: RouteHandler = async (req, res) => {
  const { slug } = parseInput(DentistSlugParams, req.query);
  const [viewer, dentist] = await Promise.all([optionalAuth(req), directoryService.findBySlug(slug)]);
  sendData(res, 200, toPublicDentist(dentist, viewer !== null), { signedIn: viewer !== null });
};

/** GET /api/v1/dentists/areas → 200 { data: [{ municipality, dentists }] } */
export const listDentistAreas: RouteHandler = async (_req, res) => {
  sendData(res, 200, AreasResponse.parse(await directoryService.areas()));
};
