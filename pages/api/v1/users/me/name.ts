import "@/composition/wiring";
import { updateMyName } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/name – method → controller. */
export default apiRoute({ PATCH: updateMyName });
