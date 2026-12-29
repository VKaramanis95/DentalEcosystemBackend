import "@/composition/wiring";
import { exportMyData } from "@/composition/data-export";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/export – the signed-in user's data as a JSON file. */
export default apiRoute({ GET: exportMyData });
