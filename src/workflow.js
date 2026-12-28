'use strict';

/**
 * Candidate workflow state machine — SWYNEX Task 1 prototype.
 * Zero dependencies. This is the single source of truth for legal
 * stage transitions; the Task 2 API must enforce the same rules
 * server-side and never trust the client.
 */

const STAGES = Object.freeze([
  'draft',
  'submitted',
  'screening',
  'shortlisted',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
]);

const TERMINAL_STAGES = Object.freeze(['hired', 'rejected', 'withdrawn']);

const TRANSITIONS = Object.freeze({
  draft: ['submitted', 'withdrawn'],
  submitted: ['screening', 'rejected', 'withdrawn'],
  screening: ['shortlisted', 'rejected', 'withdrawn'],
  shortlisted: ['interview', 'rejected', 'withdrawn'],
  interview: ['offer', 'rejected', 'withdrawn'],
  offer: ['hired', 'rejected'],
  hired: [],
  rejected: [],
  withdrawn: [],
});

const REJECTION_REASONS = Object.freeze([
  'not_qualified',
  'experience_mismatch',
  'position_filled',
  'candidate_unresponsive',
  'offer_declined',
  'offer_expired',
  'other',
]);

class WorkflowError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WorkflowError';
    this.code = code;
  }
}

function isTerminal(stage) {
  return TERMINAL_STAGES.includes(stage);
}

function canTransition(from, to) {
  return Boolean(TRANSITIONS[from] && TRANSITIONS[from].includes(to));
}

/**
 * Move an application to a new stage.
 * @param {{id:string, stage:string, history?:Array}} application
 * @param {string} toStage target stage
 * @param {{actorId:string, reasonCode?:string, note?:string, now?:Date}} options
 * @returns a NEW application object (input is not mutated) with an
 *          appended audit event in `history`.
 */
function transition(application, toStage, options = {}) {
  const { actorId, reasonCode, note, now = new Date() } = options;

  if (!application || !STAGES.includes(application.stage)) {
    throw new WorkflowError('INVALID_STAGE', 'Unknown current stage: ' + (application && application.stage));
  }
  if (!STAGES.includes(toStage)) {
    throw new WorkflowError('INVALID_STAGE', 'Unknown target stage: ' + toStage);
  }
  if (!actorId) {
    throw new WorkflowError('ACTOR_REQUIRED', 'Every transition must record who performed it.');
  }
  if (isTerminal(application.stage)) {
    throw new WorkflowError('TERMINAL_STAGE', 'Stage "' + application.stage + '" is final and cannot change.');
  }
  if (!canTransition(application.stage, toStage)) {
    throw new WorkflowError(
      'INVALID_TRANSITION',
      'Cannot move from "' + application.stage + '" to "' + toStage + '".'
    );
  }
  if (toStage === 'rejected' && !REJECTION_REASONS.includes(reasonCode)) {
    throw new WorkflowError('REASON_REQUIRED', 'Rejection requires a valid reasonCode.');
  }

  const event = {
    applicationId: application.id,
    fromStage: application.stage,
    toStage,
    actorId,
    reasonCode: reasonCode || null,
    note: note || null,
    createdAt: now.toISOString(),
  };

  return {
    ...application,
    stage: toStage,
    updatedAt: event.createdAt,
    history: [...(application.history || []), event],
  };
}

module.exports = {
  STAGES,
  TERMINAL_STAGES,
  TRANSITIONS,
  REJECTION_REASONS,
  WorkflowError,
  isTerminal,
  canTransition,
  transition,
};
