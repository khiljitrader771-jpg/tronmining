# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants

1. **Strict User Ownership & PII Isolation**:
   - Every `/users/{userId}` document and all subcollections (`/wallets`, `/servers`, `/payoutRules`, `/transactions`) are strictly readable and writable only by the authenticated, email-verified user whose `request.auth.uid == userId`.
   - No blanket `isSignedIn()` reads or list queries are permitted anywhere.
2. **Master Gate & Relational Integrity**:
   - Subcollection documents (`wallets`, `servers`, `payoutRules`, `transactions`) require the parent `/users/{userId}` document to exist (via `exists(...)` or `existsAfter(...)` for atomic onboarding batch writes).
   - Every `MiningServerNode` requires `assignedWalletId` to reference an existing wallet under `/users/{userId}/wallets/{assignedWalletId}` (verified via `exists(...)` or `existsAfter(...)` for atomic demo seeding).
3. **Immutable Ownership & Temporal Integrity**:
   - `uid`, `ownerId`, `id`, and `createdAt` cannot be modified after creation.
   - `createdAt` must equal `request.time` on `create`; `updatedAt` must equal `request.time` on `create` and `update`.
4. **Strict Keys & Schema Validation (`isValid[Entity]`)**:
   - Every `create` and `update` invokes `isValid[Entity](incoming())`, enforcing `keys().hasAll(...)`, `keys().hasOnly(...)`, exact types, numeric ranges, enum allowlists, regex patterns (`^T[1-9A-HJ-NP-Za-km-z]{33}$`, `^41[0-9a-fA-F]{40}$`, `^[a-zA-Z0-9_\-]+$`), and `.size()` bounds on all strings and arrays.
5. **Action-Based Updates & Terminal State Locking**:
   - `UserVaultProfile` updates only allow updating `displayName`, `demoSeeded` (only `false -> true`), and `updatedAt`.
   - `Trc20Wallet` updates are partitioned into explicit actions (`isWalletSyncAction`, `isWalletBalanceAction`, `isWalletMetaAction`) with `affectedKeys().hasOnly(...)`.
   - `MiningServerNode` updates are partitioned into explicit actions (`isServerConfigAction`, `isServerSweepAction`) with `affectedKeys().hasOnly(...)`.
   - `PayoutRule` updates only allow toggling `enabled` or updating rule parameters via `affectedKeys().hasOnly(...)`.
   - `LedgerTransaction` documents with `status == 'confirmed'` are terminal and immutable (`allow update: if false`).

## 2. The "Dirty Dozen" Adversarial Payloads

All 12 payloads below MUST fail with `PERMISSION_DENIED`:

1. **Unauthenticated Read**: `GET /users/uid_a/wallets/wal_1` with `auth = null`.
2. **Cross-Tenant PII Read**: `GET /users/uid_a` authenticated as `uid_b` (`email_verified: true`).
3. **Unverified Email Spoof**: `CREATE /users/uid_a` with `auth.uid == 'uid_a'`, `email_verified: false`.
4. **Shadow Field Injection ("Ghost Field")**: `CREATE /users/uid_a/wallets/wal_1` including extra field `isAdmin: true` or `isVerified: true`.
5. **Identity Spoofing on Create**: `CREATE /users/uid_a/wallets/wal_1` with `ownerId: 'uid_b'` while authenticated as `uid_a`.
6. **ID Poisoning (Oversized Path Variable)**: `CREATE /users/uid_a/wallets/` + 300-char ID or invalid characters (`../bad`).
7. **Invalid TRC20 Address Format**: `CREATE /users/uid_a/wallets/wal_1` with `address: "0x1234567890"` (failing `^T[1-9A-HJ-NP-Za-km-z]{33}$`).
8. **Orphaned Server Assignment**: `CREATE /users/uid_a/servers/srv_1` pointing `assignedWalletId` to a non-existent wallet ID.
9. **Client-Forged Timestamp**: `CREATE /users/uid_a/transactions/tx_1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Immutable Owner Mutation on Update**: `UPDATE /users/uid_a/wallets/wal_1` attempting to change `ownerId` or `createdAt` or `address`.
11. **Unbounded Array / Type Poisoning on PayoutRule**: `CREATE /users/uid_a/payoutRules/rule_1` with 15 entries in `allocations` or `allocations[0]` not being a valid `{walletId, percentage}` map.
12. **Terminal Ledger Tampering**: `UPDATE /users/uid_a/transactions/tx_1` (where `existing().status == 'confirmed'`) trying to alter `amount` or `toAddress`.
