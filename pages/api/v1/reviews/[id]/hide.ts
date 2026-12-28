import "@/composition/wiring";
import { hideReview } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/reviews/{id}/hide – staff hide or show a review. */
export default apiRoute({ POST: hideReview });
