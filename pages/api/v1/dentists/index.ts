import "@/composition/wiring";
import { searchDentists } from "@/modules/directory";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/dentists – "Find a dentist" search (public). */
export default apiRoute({ GET: searchDentists });
