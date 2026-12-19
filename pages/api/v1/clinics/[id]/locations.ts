import { addLocation } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/clinics/{id}/locations – method → controller. */
export default apiRoute({ POST: addLocation });
