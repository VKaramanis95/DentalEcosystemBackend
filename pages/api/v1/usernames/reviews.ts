import { listUsernameReviews } from "@/controllers/usernames.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/usernames/reviews – method → controller. */
export default apiRoute({ GET: listUsernameReviews });
