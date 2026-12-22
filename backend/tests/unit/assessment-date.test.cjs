const test = require('node:test');
const assert = require('node:assert/strict');
const { isEarlierAssessmentDate } = require('../../dist/modules/schools/assessment-date');

test('assessment date ordering allows the latest calendar date and later dates', () => {
  assert.equal(isEarlierAssessmentDate('2026-09-19', '2026-09-19'), false);
  assert.equal(isEarlierAssessmentDate('2026-09-20', '2026-09-19'), false);
});

test('assessment date ordering rejects dates before the latest calendar date', () => {
  assert.equal(isEarlierAssessmentDate('2026-09-18', '2026-09-19'), true);
});
