import "@/composition/wiring";
import { listChairReviews } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/reviews – method → controller. */
export default apiRoute({ GET: listChairReviews });
