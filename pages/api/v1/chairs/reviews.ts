import { listChairReviews } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chairs/reviews – method → controller. */
export default apiRoute({ GET: listChairReviews });
