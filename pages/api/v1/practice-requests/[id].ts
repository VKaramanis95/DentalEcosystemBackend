import { decidePracticeRequest, endPractice } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/practice-requests/{id} – method → controller. */
export default apiRoute({ PATCH: decidePracticeRequest, DELETE: endPractice });
