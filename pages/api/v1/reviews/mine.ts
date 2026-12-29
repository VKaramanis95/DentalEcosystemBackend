import "@/composition/wiring";
import { listMyReviews } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/reviews/mine – the patient's reviews. */
export default apiRoute({ GET: listMyReviews });
