import "@/composition/wiring";
import { changeUserStatus } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/{id}/status – method → controller. */
export default apiRoute({ PATCH: changeUserStatus });
