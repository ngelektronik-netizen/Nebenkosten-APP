# Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: Any unmatched path is denied (`allow read, write: if false;`).
2. **Verified Identity**: All reads and writes require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Bootstrapped & Role-Based Admin**: Admin privileges belong exclusively to the verified primary admin email (`ngelektronik@gmail.com`) or users present in `/admins/{request.auth.uid}`. Non-admin users can never elevate themselves.
4. **PII Isolation**: `accessRequests` and `members` contain email addresses; `get` is restricted to the owner (`uid == request.auth.uid`) or `isAdmin()`, and `list` is restricted solely to `isAdmin()`.
5. **Approval Gate**: Building data (`buildingConfig`, `nebenkostenYears`, `wasteCalendarYears`, `months`) can only be read by `isAdmin()` or `isApprovedMember()` (whose `/members/{uid}` document has `status == 'approved'`). Only `isAdmin()` can create, update, or delete building data.
6. **Self-Request Integrity**: A signed-in user may only create `accessRequests/{uid}` where `uid == request.auth.uid`, `status == 'pending'`, `createdAt == request.time`, and `updatedAt == request.time`. They cannot self-approve (`status: 'approved'`).
7. **Strict Validation & Size Bounds**: Every document path ID passes `isValidId()`, every string checks `.size()`, every array checks `.size() <= MAX`, and every create/update verifies exact allowed keys (`hasAll` / `hasOnly`).

## 2. Dirty Dozen Adversarial Payloads (Must All Be Rejected)
1. Unauthenticated read of `/buildingConfig/main` -> `PERMISSION_DENIED`.
2. Unverified email user attempting to create `/accessRequests/{uid}` -> `PERMISSION_DENIED`.
3. Non-admin user creating `/accessRequests/{uid}` with `status: "approved"` -> `PERMISSION_DENIED`.
4. Non-admin user updating `/accessRequests/{uid}` from `pending` to `approved` -> `PERMISSION_DENIED`.
5. Non-admin user creating `/members/{uid}` directly -> `PERMISSION_DENIED`.
6. Non-admin user creating `/admins/{uid}` directly -> `PERMISSION_DENIED`.
7. Approved member attempting to update `/nebenkostenYears/2024` -> `PERMISSION_DENIED`.
8. Unapproved (pending) user reading `/nebenkostenYears/2024` -> `PERMISSION_DENIED`.
9. Non-owner user reading `/accessRequests/otherUid` or listing `/members` -> `PERMISSION_DENIED`.
10. Admin or user injecting an unexpected shadow field (e.g., `isAdmin: true`) into `/accessRequests/{uid}` -> `PERMISSION_DENIED`.
11. User submitting oversized `note` (> 400 chars) or invalid document ID (`../bad`) -> `PERMISSION_DENIED`.
12. User forging `createdAt` or `updatedAt` timestamp not equal to `request.time` -> `PERMISSION_DENIED`.
