import "@/composition/wiring";
import { listMyPractices } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/practices/mine – method → controller. */
export default apiRoute({ GET: listMyPractices });
