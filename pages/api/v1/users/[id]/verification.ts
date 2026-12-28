import "@/composition/wiring";
import { setUserVerification } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/{id}/verification – method → controller. */
export default apiRoute({ PATCH: setUserVerification });
