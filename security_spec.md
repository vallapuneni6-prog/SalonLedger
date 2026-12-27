# SalonLedger Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Authentication & Verification**: All reads and writes require a signed-in user with a verified email (`request.auth != null && request.auth.token.email_verified == true`).
2. **Owner-Isolated Multi-Tenant Boundary**: Every business document carries an immutable `ownerUid` matching `request.auth.uid`. Bootstrapped Owner (`vallapuneni6@gmail.com`) creates `/admins/{uid}` once and owns the SalonLedger workspace.
3. **Path Variable Hardening**: Every single-document `get`, `create`, `update`, and `delete` enforces `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, length <= 128).
4. **Strict Keys & Types**: Every `create` verifies `keys().hasAll(...)` and `keys().hasOnly(...)` with explicit type checks and `.size()` limits on every string and array. Every `update` validates the entity helper and restricts modified fields using `affectedKeys().hasOnly(...)`.
5. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on `create` and remain unchanged on `update`. `updatedAt` must equal `request.time` on `create` and `update`. `id` and `ownerUid` are immutable.
6. **PII Isolation**: `/users/{userId}` holds `email` and `mobile`; reads are restricted strictly to `isOwner()` (never blanket signed-in reads).
7. **Immutable Audit Logs**: `/auditLogs/{logId}` allows `create` and Owner `list`/`get`, and forbids `update` and `delete`.
8. **Relational Existence Checks**: Branch-scoped writes (`staff`, `attendance`, `expenses`, `staffTips`, `packageIncentives`, `dailySales`, `monthlyOpeningBalances`, `pnlManualExpenses`, `savedPnLReports`) verify that the referenced `/branches/{branchId}` document exists on `create`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/branches` (`request.auth == null`).
2. **Unverified Owner email spoof** where `token.email == 'vallapuneni6@gmail.com'` and `token.email_verified == false`.
3. **Cross-user ownerUid spoofing** creating a `/branches` doc with `ownerUid: "attacker-uid"`.
4. **Ghost/shadow field injection** creating a `/staff` doc with extra key `isSuperAdmin: true`.
5. **Invalid document ID poisoning** writing to `/branches/bad$id/with spaces` or ID length > 128.
6. **Orphaned staff creation** creating `/staff` with a nonexistent `branchId`.
7. **Client-forged timestamp** creating `/dailySales` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
8. **Mutating immutable `ownerUid`** during an `update` on `/branches/{id}`.
9. **Type/size poisoning** updating `/branches/{id}` with `name: 12345` or a 500-char string.
10. **Unbounded array injection** creating `/users/{id}` with `branchIds` containing > 50 elements.
11. **Mutating an immutable audit log** via `update` or `delete` on `/auditLogs/{id}`.
12. **Blanket PII scraping** calling `list` on `/users` from a non-Owner signed-in account.
