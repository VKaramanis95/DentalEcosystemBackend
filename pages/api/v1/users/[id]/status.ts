import { changeUserStatus } from "@/controllers/admin-users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/{id}/status – method → controller. */
export default apiRoute({ PATCH: changeUserStatus });
