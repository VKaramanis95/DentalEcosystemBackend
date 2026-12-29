import "@/composition/wiring";
import { closeMyAccount } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/closure – method → controller. */
export default apiRoute({ POST: closeMyAccount });
