import { deleteUser, getUser } from "@/controllers/admin-users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/{id} – method → controller. */
export default apiRoute({ GET: getUser, DELETE: deleteUser });
