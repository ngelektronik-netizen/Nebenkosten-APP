/**
 * Adversarial Security Rules Specification Tests ("Dirty Dozen")
 * Verifies identity, integrity, PII isolation, and approval invariants.
 */

export const dirtyDozenPayloads = [
  {
    name: '1. Unauthenticated read of buildingConfig',
    auth: null,
    path: '/buildingConfig/main',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified email user creating accessRequest',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: false } },
    path: '/accessRequests/user1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Non-admin self-approving accessRequest on create',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/accessRequests/user1',
    operation: 'create',
    data: { status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Non-admin updating accessRequest status to approved',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/accessRequests/user1',
    operation: 'update',
    data: { status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Non-admin creating member record directly',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/members/user1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Non-admin creating admin record directly',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/admins/user1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Approved member attempting to modify nebenkostenYears',
    auth: { uid: 'member1', token: { email: 'member1@example.com', email_verified: true } },
    path: '/nebenkostenYears/2024',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Unapproved user reading nebenkostenYears',
    auth: { uid: 'stranger1', token: { email: 'stranger1@example.com', email_verified: true } },
    path: '/nebenkostenYears/2024',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Non-owner reading another user accessRequest or listing members',
    auth: { uid: 'member1', token: { email: 'member1@example.com', email_verified: true } },
    path: '/members',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Ghost shadow field injected into accessRequest',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/accessRequests/user1',
    operation: 'create',
    data: { isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Oversized note > 400 chars or invalid ID',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/accessRequests/user1',
    operation: 'create',
    data: { note: 'x'.repeat(401) },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Spoofed createdAt timestamp not equal to request.time',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    path: '/accessRequests/user1',
    operation: 'create',
    data: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
];
