/**
 * Security Rules Verification Specification for Glyph Mania (/players/{userId})
 * Documents the 12 adversarial "Dirty Dozen" cases enforced by firestore.rules.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile read',
    operation: 'get',
    path: '/players/userA',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user profile read',
    operation: 'get',
    path: '/players/userB',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Blanket collection list scrape',
    operation: 'list',
    path: '/players',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified email profile create',
    operation: 'create',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: false },
    payload: { uid: 'userA', nickname: 'Mage', wins: 0, losses: 0, matchesPlayed: 0, forfeitsWon: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing uid mismatch',
    operation: 'create',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userB', nickname: 'Mage', wins: 0, losses: 0, matchesPlayed: 0, forfeitsWon: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injection (isAdmin)',
    operation: 'create',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', nickname: 'Mage', wins: 0, losses: 0, matchesPlayed: 0, forfeitsWon: 0, isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Invalid nickname script payload',
    operation: 'create',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', nickname: '<script>x</script>', wins: 0, losses: 0, matchesPlayed: 0, forfeitsWon: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Forged client timestamp',
    operation: 'create',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', nickname: 'Mage', wins: 0, losses: 0, matchesPlayed: 0, forfeitsWon: 0, createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning',
    operation: 'create',
    path: '/players/bad$id/..',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', nickname: 'Mage', wins: 0, losses: 0, matchesPlayed: 0, forfeitsWon: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immortal createdAt mutation',
    operation: 'update',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { createdAt: '2021-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Stat inflation attack (+999 wins)',
    operation: 'update',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { wins: 999, matchesPlayed: 999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Value type poisoning on nickname',
    operation: 'update',
    path: '/players/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { nickname: 12345 },
    expected: 'PERMISSION_DENIED',
  },
];
