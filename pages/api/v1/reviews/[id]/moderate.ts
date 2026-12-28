import "@/composition/wiring";
import { moderateReview } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/reviews/{id}/moderate – staff approve or reject a text. */
export default apiRoute({ POST: moderateReview });
