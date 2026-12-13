import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatus } from '../extension/src/status.js';

test('plain AGREED on last line', () => assert.deepEqual(parseStatus('ANSWER: x\nSTATUS: AGREED'), { kind: 'AGREED', claims: null, missing: false }));
test('DISPUTED with claims', () => assert.deepEqual(parseStatus('…\nSTATUS: DISPUTED: 2, 4'), { kind: 'DISPUTED', claims: '2, 4', missing: false }));
test('OPEN', () => assert.equal(parseStatus('STATUS: OPEN').kind, 'OPEN'));
test('tolerant: markdown, case, spaces, trailing blank lines', () => {
  assert.equal(parseStatus('x\n**status:  agreed**\n\n  \n').kind, 'AGREED');
  assert.equal(parseStatus('x\n`STATUS: AGREED`').kind, 'AGREED');
  assert.equal(parseStatus('x\n_Status_: Disputed: 3').claims, '3');
});
test('only the last non-empty line counts', () => {
  assert.deepEqual(parseStatus('STATUS: AGREED\nmore\ntext\nhere'), { kind: 'DISPUTED', claims: null, missing: true });
});
test('missing or empty → DISPUTED missing', () => {
  assert.deepEqual(parseStatus(''), { kind: 'DISPUTED', claims: null, missing: true });
  assert.equal(parseStatus('STATUS: MAYBE').missing, true);
});
test('tolerant: trailing punctuation and quotes', () => {
  assert.equal(parseStatus('x\nSTATUS: AGREED.').kind, 'AGREED');
  assert.equal(parseStatus('x\n"STATUS: AGREED"').kind, 'AGREED');
  assert.equal(parseStatus('x\nSTATUS: DISPUTED: commissions.').claims, 'commissions');
});
