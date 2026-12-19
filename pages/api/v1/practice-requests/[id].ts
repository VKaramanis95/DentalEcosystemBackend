import { decidePracticeRequest, endPractice } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/practice-requests/{id} – method → controller. */
export default apiRoute({ PATCH: decidePracticeRequest, DELETE: endPractice });
