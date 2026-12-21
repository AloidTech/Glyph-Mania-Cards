# Firestore Security Specification — Glyph Mania

## 1. Data Invariants
1. Every document under `/players/{userId}` belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. `uid` and `createdAt` are immortal fields: they must match `userId` and `request.time` on creation and can never be modified on update.
3. `updatedAt` must always equal `request.time` (server timestamp).
4. `nickname` must be 1–16 characters matching `^[a-zA-Z0-9 _-]+$`.
5. No shadow/ghost fields (such as `isAdmin`, `role`, `email`, or `rank`) may ever be written; strict `hasAll` + `hasOnly` on create and action-scoped `affectedKeys().hasOnly(...)` on update.
6. Stat updates are strictly monotonic per match: `matchesPlayed` increments by exactly 1, and `wins`, `losses`, and `forfeitsWon` may each increment by 0 or 1.
7. List queries on `/players` and all reads/writes to any other collection are strictly denied.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /players/userA` with `auth = null`.
2. **Cross-User Read**: `GET /players/userB` as `userA`.
3. **Collection Scrape**: `LIST /players` as `userA`.
4. **Unverified Email Write**: `CREATE /players/userA` with `email_verified = false`.
5. **Identity Spoofing on Create**: `CREATE /players/userA` with `uid = "userB"`.
6. **Shadow Field Injection on Create**: `CREATE /players/userA` with extra key `isAdmin: true`.
7. **Invalid Nickname / XSS Payload**: `CREATE /players/userA` with `nickname: "<script>alert(1)</script>"`.
8. **Forged Client Timestamp**: `CREATE /players/userA` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **ID Poisoning**: `CREATE /players/../../../etc/passwd` (fails `isValidId`).
10. **Immortal Field Mutation**: `UPDATE /players/userA` changing `createdAt` or `uid`.
11. **Stat Inflation Attack**: `UPDATE /players/userA` jumping `wins` from `0` to `999`.
12. **Type Poisoning on Allowed Key**: `UPDATE /players/userA` setting `nickname: 12345` or a 500-char string.
