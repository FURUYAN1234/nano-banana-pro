import {test} from 'node:test';
import assert from 'node:assert/strict';
import { planSavedReview, combineSavedReviews } from '../src/lib/mcp/saved-review-budget.js';

const current = 'a'.repeat(11), previous = 'p'.repeat(12);
const references = [10, 14, 10].map(n => ({ dataUrl: 'r'.repeat(n) }));
const full = { current, previous, references };
test('keep all evidence within the limit, no second charge on the boundary', () => {
  assert.deepEqual(planSavedReview(full, 57), [{previous, references}]);
  assert.equal(planSavedReview({...full, gemini:true}, 1).length, 1);
});
test('group reference evidence without losing order, the previous page or the original size', () => {
  const groups = planSavedReview(full, 35);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(g => g.previous), [previous, null]);
  assert.deepEqual(groups.flatMap(g => g.references), references);
  assert.equal(groups[1].references[0], references[1]);
  assert.equal(planSavedReview({...full, previous:null}, 35).length, 2);
  assert.deepEqual(planSavedReview({current, references:[]},11), [{previous:undefined, references:[]}]);
});
test('reject an oversized pair before starting, even if an earlier pair fits', () => {
  assert.throws(() => planSavedReview(full, 22), {code:'BOOK_REVIEW_IMAGE_LIMIT'});
  assert.throws(() => planSavedReview(full, 24), {code:'BOOK_REVIEW_IMAGE_LIMIT'});
});
test('retain every observation and never replace a failed or uncertain comparison with a later pass', () => {
  const row = (status, findings=[]) => ({status, findings});
  const pass = row('pass'), maybe = row('unverified', ['hands']), fail = row('defect',['folio']);
  assert.throws(() => combineSavedReviews([]));
  assert.equal(combineSavedReviews([pass]), pass);
  assert.equal(combineSavedReviews([pass,pass]).status, 'pass');
  assert.equal(combineSavedReviews([maybe,pass]).status, 'unverified');
  const merged = combineSavedReviews([fail, maybe, pass]);
  assert.equal(merged.status, 'defect');
  assert.deepEqual(merged.findings, ['folio','hands']);
  assert.equal(merged.comparisons.length, 3);
});
