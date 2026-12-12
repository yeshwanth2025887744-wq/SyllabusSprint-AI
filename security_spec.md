# Firestore Security Specification (`SyllabusSprint AI`)

## 1. Data Invariants
1. **Owner-Only Profile & PII Isolation**: Every `/users/{userId}` document and `/users/{userId}/private/info` document belongs exclusively to `request.auth.uid == userId`. Raw `email` and `phoneNumber` fields are strictly isolated inside `/users/{userId}/private/info` and never stored on `/users/{userId}`.
2. **Verified Identity Gate**: Writes to `/users/{userId}` and `/users/{userId}/private/info` require a verified Firebase identity (`email_verified == true` or verified SMS `phone_number` claim).
3. **Immutable Ownership & Temporal Integrity**: `uid` and `createdAt` cannot change after creation; `createdAt` (on create) and `updatedAt` (on create/update) must equal `request.time`.
4. **No Collection Enumeration**: `allow list: if false` on `/users` and `/users/{userId}/private` prevents account scraping.
5. **Strict Schema & Bounds**: Every string has bounded `.size()`, allowed providers use an explicit allowlist, and extra/ghost fields are blocked via `keys().hasAll(...)`, `keys().hasOnly(...)`, and `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Rejection Payloads
1. Unauthenticated `get` on `/users/uid123` -> `PERMISSION_DENIED`.
2. Cross-user `get` on `/users/victimUid/private/info` by `attackerUid` -> `PERMISSION_DENIED`.
3. Collection `list` query on `/users` by any signed-in user -> `PERMISSION_DENIED`.
4. Shadow/ghost field injection (`{ ..., isAdmin: true }`) on `/users/uid123` create -> `PERMISSION_DENIED`.
5. Shadow/ghost field injection on `/users/uid123` update -> `PERMISSION_DENIED`.
6. Identity spoofing (`uid: "otherUser"`) on `/users/uid123` -> `PERMISSION_DENIED`.
7. Unverified email account (`email_verified: false`, no `phone_number`) creating `/users/uid123` -> `PERMISSION_DENIED`.
8. Oversized `maskedIdentifier` (> 120 chars) or invalid `userId` containing `/` / spaces -> `PERMISSION_DENIED`.
9. Forged client timestamp (`createdAt: "2020-01-01T00:00:00Z"`) instead of `request.time` -> `PERMISSION_DENIED`.
10. Mutating immutable `uid` or `createdAt` on update -> `PERMISSION_DENIED`.
11. Writing arbitrary `docId` (`/users/uid123/private/extra`) instead of `info` -> `PERMISSION_DENIED`.
12. Creating `/users/uid123/private/info` when parent `/users/uid123` does not exist in batch or database -> `PERMISSION_DENIED`.
