import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSourceAliases } from '../src/index.ts';
test('rejects ambiguous source bindings', () => {
  assert.throws(() => validateSourceAliases(['company', 'company']), /Duplicate/);
  assert.throws(() => validateSourceAliases(['../private']), /Invalid/);
  assert.doesNotThrow(() => validateSourceAliases(['company', 'daily_1']));
});
