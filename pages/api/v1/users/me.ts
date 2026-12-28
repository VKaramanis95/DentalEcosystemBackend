import "@/composition/wiring";
import { getMe } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me – method → controller. No logic here. */
export default apiRoute({ GET: getMe });
