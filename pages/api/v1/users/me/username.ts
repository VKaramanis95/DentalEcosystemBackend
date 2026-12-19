import { getMyUsername, requestUsername } from "@/controllers/usernames.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/me/username – method → controller. */
export default apiRoute({ GET: getMyUsername, PUT: requestUsername });
