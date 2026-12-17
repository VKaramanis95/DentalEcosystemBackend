import { setUserVerification } from "@/controllers/admin-users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/{id}/verification – method → controller. */
export default apiRoute({ PATCH: setUserVerification });
