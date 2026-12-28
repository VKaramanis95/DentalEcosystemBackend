import "@/composition/wiring";
import { reactivateClinic } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/clinics/{id}/reactivate – method → controller. */
export default apiRoute({ POST: reactivateClinic });
