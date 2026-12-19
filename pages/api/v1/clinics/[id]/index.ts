import { updateClinic } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/clinics/{id} – method → controller. */
export default apiRoute({ PATCH: updateClinic });
