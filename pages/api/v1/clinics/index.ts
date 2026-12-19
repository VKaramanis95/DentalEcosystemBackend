import { createClinic } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/clinics – method → controller. */
export default apiRoute({ POST: createClinic });
