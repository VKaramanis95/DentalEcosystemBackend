import "@/composition/wiring";
import { replyToReview } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/reviews/{id}/reply – the dentist's reply. */
export default apiRoute({ POST: replyToReview });
