import "@/composition/wiring";
import { listLocationReviews } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/reviews – method → controller. */
export default apiRoute({ GET: listLocationReviews });
