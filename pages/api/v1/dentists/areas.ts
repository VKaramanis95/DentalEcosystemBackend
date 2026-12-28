import "@/composition/wiring";
import { listDentistAreas } from "@/modules/directory";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/dentists/areas – municipalities with listed dentists (public). */
export default apiRoute({ GET: listDentistAreas });
