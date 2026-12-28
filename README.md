# SWYNEX — Design Candidate Workflow

**Intern:** Haris Khan  
**Program:** SWYNEX Full Stack Developer Internship  
**Task 1:** Design candidate workflow  
**Project:** Recruitment portal (simulated)

## 1. Objective

Design a clear, auditable candidate workflow for a simulated recruitment portal, from application submission to a final hiring decision. The design defines actors, stages, allowed transitions, required data, validation rules, notifications, and failure/edge cases so that the later API (Task 2) and recruiter dashboard (Task 3) can be built directly from this specification without re-deciding business rules.

Only supplied or licensed inputs are used. All candidate examples in this repository are synthetic; no real personal data is included.

## 2. Actors and permissions

| Actor | Can do | Cannot do |
|---|---|---|
| Candidate | Create/edit own profile, apply once per job, upload resume, withdraw own application, view own status | See other candidates, change a recruiter decision, edit after a final decision |
| Recruiter | View applications for assigned jobs, move candidates through stages, add notes/scores, schedule interviews, reject with a reason | Change system-wide settings, delete audit history |
| Hiring manager | View shortlisted candidates, record interview feedback, approve/reject at final stage | Edit candidate-submitted data |
| Admin | Manage jobs, users, roles, and stage configuration | Silently alter decisions (all changes are audited) |
| System | Validate input, prevent duplicates, send notifications, write audit log, expire stale drafts | Make hiring decisions |

## 3. Candidate workflow (stages)

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Submitted: submit (valid + complete)
    Submitted --> Screening: recruiter starts review
    Screening --> Shortlisted: meets criteria
    Screening --> Rejected: does not meet criteria (reason required)
    Shortlisted --> Interview: interview scheduled
    Interview --> Offer: feedback positive + manager approval
    Interview --> Rejected: feedback negative (reason required)
    Offer --> Hired: candidate accepts
    Offer --> Rejected: candidate declines / offer expires
    Submitted --> Withdrawn: candidate withdraws
    Screening --> Withdrawn: candidate withdraws
    Shortlisted --> Withdrawn: candidate withdraws
    Interview --> Withdrawn: candidate withdraws
    Hired --> [*]
    Rejected --> [*]
    Withdrawn --> [*]
```

### Stage definitions and exit criteria

| Stage | Entry condition | Exit criteria | Owner |
|---|---|---|---|
| Draft | Candidate starts application | All required fields valid; resume attached | Candidate |
| Submitted | Valid submission received; confirmation sent | Recruiter opens review | System → Recruiter |
| Screening | Recruiter reviewing profile/resume against job criteria | Shortlist decision or rejection with reason | Recruiter |
| Shortlisted | Meets minimum criteria | Interview scheduled with date/time and panel | Recruiter |
| Interview | Interview scheduled | Structured feedback recorded by every panel member | Hiring manager |
| Offer | Positive feedback + manager approval | Candidate accepts, declines, or offer expires | Recruiter/Admin |
| Hired | Offer accepted | Terminal; onboarding handoff created | System |
| Rejected | Reason code + note recorded | Terminal; candidate notified | Recruiter |
| Withdrawn | Candidate withdraws before a final decision | Terminal; recruiter notified | Candidate |

### Transition rules

1. Only the transitions in the diagram are legal; skipping stages (e.g. Submitted → Offer) is rejected by the API.
2. Hired, Rejected, and Withdrawn are terminal — no further transitions.
3. Every transition records `from_stage`, `to_stage`, `actor_id`, `reason` (where required), and `created_at` in an append-only audit log.
4. Rejection always requires a reason code (`not_qualified`, `experience_mismatch`, `position_filled`, `candidate_unresponsive`, `other`) plus an optional note; the candidate-facing message stays professional and generic.
5. A candidate may have only one active application per job (duplicate guard); re-applying is allowed only after a terminal state and a configurable cool-down.
6. Stage changes are idempotent: repeating the same transition request returns the current state instead of creating duplicate audit entries or notifications.

## 4. Data model (design for Task 2 API)

```mermaid
erDiagram
    CANDIDATE ||--o{ APPLICATION : submits
    JOB ||--o{ APPLICATION : receives
    APPLICATION ||--o{ STAGE_EVENT : has
    APPLICATION ||--o{ INTERVIEW : schedules
    APPLICATION ||--o{ NOTE : has
    USER ||--o{ STAGE_EVENT : performs
```

| Entity | Key fields | Notes |
|---|---|---|
| Candidate | id, full_name, email (unique), phone, resume_url, skills[], years_experience, created_at | Email normalized to lowercase; resume PDF/DOCX, max 5 MB |
| Job | id, title, department, location, type, description, required_skills[], status (open/closed), created_by | Closed jobs reject new applications |
| Application | id, candidate_id, job_id, stage, cover_note, submitted_at, updated_at | Unique (candidate_id, job_id) while active |
| StageEvent | id, application_id, from_stage, to_stage, actor_id, reason_code, note, created_at | Append-only audit trail |
| Interview | id, application_id, scheduled_at, panel[], mode (onsite/remote), feedback, score | Feedback required before Offer/Rejected from Interview |
| Note | id, application_id, author_id, body, visibility (internal), created_at | Never shown to candidate |
| User | id, name, email, role (recruiter/manager/admin) | Role-based access control |

## 5. Validation rules

- Required: full name, valid email format, phone, resume, job selection.
- Email must be unique per candidate; application unique per (candidate, job) while active.
- Resume: PDF or DOCX only, ≤ 5 MB, virus-scan hook before storage in production.
- Skills: 1–20 items, trimmed, de-duplicated, case-insensitive.
- Years of experience: integer 0–60.
- Interview `scheduled_at` must be in the future; score 1–5.
- Server re-validates everything; client-side validation is only for UX.
- Errors return a consistent shape: `{ "error": { "code": "VALIDATION_ERROR", "fields": { "email": "Invalid email" } } }` with HTTP 400/409/422 as appropriate.

## 6. Notifications

| Event | Candidate | Recruiter |
|---|---|---|
| Application submitted | Confirmation with application ID | New-application alert |
| Stage change | Friendly status update | — |
| Interview scheduled | Date, time, mode, preparation note | Panel reminder |
| Offer / Rejected / Hired | Decision message | Decision recorded |
| Withdrawn | Confirmation | Withdrawal alert |

Notifications are queued (not sent inline) so a mail failure never blocks or rolls back a stage transition; failures are retried and logged.

## 7. Edge cases and failure handling

- Duplicate submission (double-click / retry): idempotency key + unique constraint → one application.
- Applying to a closed job: rejected with `JOB_CLOSED` (409).
- Concurrent recruiter edits: optimistic locking via `updated_at`/version; stale write returns 409 and the UI refreshes.
- Candidate withdraws during Interview: scheduled interview is cancelled and panel notified.
- Offer expiry: scheduled job moves expired Offer → Rejected with reason `offer_expired` and notifies both sides.
- Invalid stage jump from a tampered client: server-side state machine rejects it (422 `INVALID_TRANSITION`).
- Missing resume / oversized file: clear field error, draft preserved so the candidate does not lose typed data.

## 8. Runnable prototype and validation evidence

`src/workflow.js` implements this exact state machine with zero dependencies, and `test/workflow.test.js` verifies it with Node's built-in test runner:

```bash
node --test
```

Covered checks: happy path Draft → Hired; illegal stage skip rejected; terminal states locked; rejection requires a reason; withdrawal allowed before a final decision but not after Hired; audit event produced for every legal transition.

## 9. Assumptions and decisions

- Single-company portal (no multi-tenancy) for the simulated scope; `company_id` can be added later without changing stages.
- One active application per candidate per job; a candidate may apply to different jobs.
- Email is the candidate identity key; social login is out of scope for Task 1.
- Stage list is fixed in code for now; admin-configurable stages are a future enhancement, deliberately deferred to keep Task 2/3 scope stable.
- Internal notes/scores are never candidate-visible (privacy and fairness).

## 10. Limitations and next steps

- Design + prototype only: persistence, authentication, file storage, and email delivery are implemented in Task 2 (API) and Task 3 (dashboard).
- No resume parsing/AI screening in this scope; screening is a human decision supported by structured criteria.
- Accessibility (WCAG 2.1 AA), audit-log retention policy, and data-retention/GDPR erasure flows are noted for the production hardening phase.

## Repository structure

```
README.md            This design document
src/workflow.js      State-machine prototype (zero dependencies)
test/workflow.test.js  Validation tests (node --test)
package.json         Test script
```
