import { listLocationReviews } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/locations/reviews – method → controller. */
export default apiRoute({ GET: listLocationReviews });
