import { assignStaffRole } from "@/controllers/admin-users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/{id}/staff-roles – method → controller. */
export default apiRoute({ POST: assignStaffRole });
