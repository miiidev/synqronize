# Contract: Resource Hub API

- `GET /api/assignments/:assignmentId/resources?kind=CODE|DIAGRAM|LINK` → `200` `ResourceItem[]`
- `POST /api/assignments/:assignmentId/resources` → `{ kind, title, content?, url?, language? }` → `201` `ResourceItem` (`400` on invalid kind, blank title, missing content for CODE/DIAGRAM, or unsafe URL)
- `DELETE /api/resources/:resourceId` → `204` (`404` if not found)
