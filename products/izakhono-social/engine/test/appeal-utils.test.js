import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAppealDecision, parseAppealPagination } from '../src/appeal-utils.js';

test('appeal decisions accept only upheld or reversed', () => {
  assert.equal(parseAppealDecision('UPHELD'), 'upheld');
  assert.equal(parseAppealDecision(' reversed '), 'reversed');
  assert.equal(parseAppealDecision('clear'), null);
  assert.equal(parseAppealDecision('disable'), null);
});

test('appeal pagination applies safe defaults and caps', () => {
  assert.deepEqual(parseAppealPagination(null, null), { limit: 50, offset: 0 });
  assert.deepEqual(parseAppealPagination('1000', '-5'), { limit: 100, offset: 0 });
  assert.deepEqual(parseAppealPagination('25', '75'), { limit: 25, offset: 75 });
});
