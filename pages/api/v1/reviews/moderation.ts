import "@/composition/wiring";
import { listReviewsForModeration } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/reviews/moderation – staff: reviews to check. */
export default apiRoute({ GET: listReviewsForModeration });
