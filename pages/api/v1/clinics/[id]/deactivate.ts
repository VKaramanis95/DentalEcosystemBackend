import "@/composition/wiring";
import { deactivateClinic } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/clinics/{id}/deactivate – method → controller. */
export default apiRoute({ POST: deactivateClinic });
