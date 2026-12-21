import { listUsernameReviews } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/usernames/reviews – method → controller. */
export default apiRoute({ GET: listUsernameReviews });
