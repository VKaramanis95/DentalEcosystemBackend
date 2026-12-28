import "@/composition/wiring";
import { getMyUsername, requestUsername } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/username – method → controller. */
export default apiRoute({ GET: getMyUsername, PUT: requestUsername });
