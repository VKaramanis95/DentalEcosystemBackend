import "@/composition/wiring";
import { createReview } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/review – the patient reviews a completed visit. */
export default apiRoute({ POST: createReview });
