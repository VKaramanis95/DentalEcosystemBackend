import "@/composition/wiring";
import { createClinic } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/clinics – method → controller. */
export default apiRoute({ POST: createClinic });
