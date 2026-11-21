/**
 * Security Rules Specification Verification Suite (Dirty Dozen Payloads)
 * Verifies all 12 adversarial payloads against the WorkOrder & ActivityLog schemas.
 */

export const DIRTY_DOZEN_PAYLOADS = [
  {
    name: '1. Shadow Field Injection',
    path: '/workOrders/spk_test_01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { noSpk: 'SPK-01', namaSpk: 'Test', isAdmin: true },
  },
  {
    name: '2. Unlisted Collection Access',
    path: '/secrets/config',
    operation: 'read',
    expected: 'PERMISSION_DENIED',
    payload: null,
  },
  {
    name: '3. ID Poisoning',
    path: '/workOrders/invalid$id with spaces',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { noSpk: 'SPK-01' },
  },
  {
    name: '4. Invalid Branch Enum',
    path: '/workOrders/spk_test_04',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { branch: 'Bordir Palsu' },
  },
  {
    name: '5. Empty Active Points',
    path: '/workOrders/spk_test_05',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { activePoints: [] },
  },
  {
    name: '6. Unauthorized Point Name',
    path: '/workOrders/spk_test_06',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { activePoints: ['Topi'] },
  },
  {
    name: '7. Negative Target Qty',
    path: '/workOrders/spk_test_07',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { targetQty: -50 },
  },
  {
    name: '8. Oversized Design Image (DoW)',
    path: '/workOrders/spk_test_08',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { designImageLength: 500000 },
  },
  {
    name: '9. Malformed Deadline Date',
    path: '/workOrders/spk_test_09',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { deadline: 'besok' },
  },
  {
    name: '10. Immutable createdAt Tampering',
    path: '/workOrders/spk_test_10',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: 'modified' },
  },
  {
    name: '11. Progress Percent Out of Bounds',
    path: '/workOrders/spk_test_11',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { progressPercent: 150 },
  },
  {
    name: '12. Activity Log Mutation Tampering',
    path: '/workOrders/spk_test_01/logs/log_01',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { message: 'Altered history' },
  },
] as const;
