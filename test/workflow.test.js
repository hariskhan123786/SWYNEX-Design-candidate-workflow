'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { transition, canTransition, isTerminal } = require('../src/workflow');

const app = (stage) => ({ id: 'app-1', candidateId: 'cand-1', jobId: 'job-1', stage, history: [] });
const by = (extra = {}) => ({ actorId: 'recruiter-1', ...extra });

test('happy path: draft to hired, with a full audit trail', () => {
  let a = app('draft');
  for (const stage of ['submitted', 'screening', 'shortlisted', 'interview', 'offer', 'hired']) {
    a = transition(a, stage, by());
  }
  assert.equal(a.stage, 'hired');
  assert.equal(a.history.length, 6);
  assert.deepEqual(a.history.map((e) => e.toStage),
    ['submitted', 'screening', 'shortlisted', 'interview', 'offer', 'hired']);
  assert.ok(a.history.every((e) => e.actorId && e.createdAt));
});

test('illegal stage skip is rejected (submitted -> offer)', () => {
  assert.equal(canTransition('submitted', 'offer'), false);
  assert.throws(() => transition(app('submitted'), 'offer', by()),
    (err) => err.code === 'INVALID_TRANSITION');
});

test('terminal stages are locked', () => {
  for (const stage of ['hired', 'rejected', 'withdrawn']) {
    assert.equal(isTerminal(stage), true);
    assert.throws(() => transition(app(stage), 'screening', by()),
      (err) => err.code === 'TERMINAL_STAGE');
  }
});

test('rejection requires a valid reason code', () => {
  assert.throws(() => transition(app('screening'), 'rejected', by()),
    (err) => err.code === 'REASON_REQUIRED');
  const a = transition(app('screening'), 'rejected', by({ reasonCode: 'not_qualified' }));
  assert.equal(a.stage, 'rejected');
  assert.equal(a.history[0].reasonCode, 'not_qualified');
});

test('candidate can withdraw before a final decision, not after hired', () => {
  const a = transition(app('interview'), 'withdrawn', { actorId: 'cand-1' });
  assert.equal(a.stage, 'withdrawn');
  assert.throws(() => transition(app('hired'), 'withdrawn', { actorId: 'cand-1' }),
    (err) => err.code === 'TERMINAL_STAGE');
});

test('transition does not mutate the original application', () => {
  const original = app('submitted');
  const next = transition(original, 'screening', by());
  assert.equal(original.stage, 'submitted');
  assert.equal(original.history.length, 0);
  assert.equal(next.stage, 'screening');
});

test('actor is required for accountability', () => {
  assert.throws(() => transition(app('submitted'), 'screening', {}),
    (err) => err.code === 'ACTOR_REQUIRED');
});
