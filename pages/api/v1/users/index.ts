import { listUsers } from "@/controllers/admin-users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users – method → controller. */
export default apiRoute({ GET: listUsers });
