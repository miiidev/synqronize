# Contract: BYOK Key Management & Routing API

## Headers
- `X-User-Id?: string` (defaults to `"default-user"`)
- `X-BYOK-Key?: string` (ephemeral browser key for `/api/ai/*`)
- `X-BYOK-Provider?: "openai" | "google"`

## Endpoints
- `GET /api/byok/keys` → `200` `{ keys: ByokKeyMetadata[] }`
- `POST /api/byok/keys` → `{ provider, apiKey, model? }` → `201` `{ key: ByokKeyMetadata }` (never returns raw key)
- `DELETE /api/byok/keys/:provider` → `204` (`404` if not found)
- `POST /api/byok/test` → `{ provider, apiKey?, model? }` → `200` `{ ok: true, provider, latencyMs }` or `502` `{ ok: false, error }` (raw key redacted)
