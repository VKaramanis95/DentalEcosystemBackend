import { getMe } from "@/controllers/users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/me – method → controller. No logic here. */
export default apiRoute({ GET: getMe });
