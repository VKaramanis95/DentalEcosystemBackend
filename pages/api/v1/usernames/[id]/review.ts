import { reviewUsername } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/usernames/{id}/review – method → controller. */
export default apiRoute({ PATCH: reviewUsername });
