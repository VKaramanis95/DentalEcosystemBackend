import { reviewLicence } from "@/controllers/licences.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/licences/{id} – method → controller. */
export default apiRoute({ PATCH: reviewLicence });
