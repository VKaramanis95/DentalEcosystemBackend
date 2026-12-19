import { reviewUsername } from "@/controllers/usernames.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/usernames/{id}/review – method → controller. */
export default apiRoute({ PATCH: reviewUsername });
