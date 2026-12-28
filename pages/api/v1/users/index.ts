import "@/composition/wiring";
import { listUsers } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users – method → controller. */
export default apiRoute({ GET: listUsers });
