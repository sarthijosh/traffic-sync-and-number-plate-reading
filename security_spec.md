# Security Specification — VahanSight ANPR

## 1. Data Invariants
1. Every document under `/users/{userId}/...` belongs exclusively to the authenticated, email-verified user matching `userId == request.auth.uid`.
2. PII (`email`, `displayName`) lives only in `/users/{userId}/private/{profileId}` and is never readable or writable by other accounts.
3. All document IDs match `^[a-zA-Z0-9_\-]+$` with maximum length `128`.
4. All strings enforce strict upper length bounds synchronized with `firebase-blueprint.json` to prevent resource poisoning.
5. `ownerId` and `createdAt` / `firstSeenAt` fields are immutable after creation; timestamps must equal `request.time`.
6. Raw video blobs and large base64 images are prohibited inside Firestore documents (kept in local IndexedDB).
7. RTSP camera credentials are never persisted in `sourceLabel`; only the redacted endpoint and `hasCredentials` boolean flag are stored.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Be Denied)
1. Unauthenticated read of `/users/alice/detections`.
2. Cross-tenant list/get of `/users/alice/vehicles` by authenticated user `bob`.
3. Unverified email user creating a camera under `/users/alice/cameras/cam1`.
4. Shadow field injection: `isAdmin: true` added when creating `/users/alice/private/profile`.
5. Role escalation: creating profile with `role: "admin"` instead of `"operator"`.
6. Owner spoofing: writing a detection with `ownerId: "alice"` while signed in as `bob`.
7. Timestamp spoofing: creating an audit log with a backdated client timestamp instead of `request.time`.
8. Immutable field tampering: updating `ownerId` or `firstSeenAt` on `/users/alice/vehicles/VEH_GJ01AB1234`.
9. Audit log mutation/deletion: attempting `update` or `delete` on `/users/alice/auditLogs/log1`.
10. ID poisoning: creating a camera document with a 200-character or symbol-injected ID.
11. Value poisoning: updating `entryLineY` to `"invalid"` or `999`, or `plateNumber` to a 5KB string.
12. Unlisted collection write: attempting to write to `/globalLogs/test` or `/admins/bob` (caught by default-deny catch-all).
