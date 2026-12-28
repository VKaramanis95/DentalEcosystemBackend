import "@/composition/wiring";
import { deleteUser, getUser } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/{id} – method → controller. */
export default apiRoute({ GET: getUser, DELETE: deleteUser });
