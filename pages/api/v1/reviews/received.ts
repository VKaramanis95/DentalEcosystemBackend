import "@/composition/wiring";
import { listReceivedReviews } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/reviews/received – the dentist's reviews. */
export default apiRoute({ GET: listReceivedReviews });
