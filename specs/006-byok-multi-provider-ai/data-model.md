# Data Model: Phase 4.3 BYOK Multi-Provider AI

**Feature Directory:** `specs/006-byok-multi-provider-ai`

## Entities
- `ByokProvider`: `"openai" | "google"`
- `EncryptedSecret`: `{ iv: string; tag: string; ciphertext: string }`
- `ByokKeyMetadata`: `{ provider: ByokProvider; maskedKey: string; model: string | null; updatedAt: string }`
- `ByokLocalConfig`: `{ storageMode: "browser" | "server"; provider: ByokProvider; browserApiKey: string; serverHasKey: boolean; userId: string }`
