import "@/composition/wiring";
import { addLocation } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/clinics/{id}/locations – method → controller. */
export default apiRoute({ POST: addLocation });
