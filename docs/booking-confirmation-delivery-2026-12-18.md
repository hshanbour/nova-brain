# One verified operation, one customer confirmation

Incident: AE90F1B8 was cancelled once by the cloud worker. Gupshup accepted the
normal reply at 20:31:49 and a second reply at 20:32:11 GMT. The second path
selected an old failed creation turn, then incorrectly used the current
cancellation receipt. Fresha cancellation and notification restoration were
verified; neither requires repeating.

Repair: follow-ups read their exact confirmationAttempt.proposalId and refuse
superseded operations. Both reply paths use booking-confirmation-delivery.js.
Its database primary-key claim binds owner, project, customer, test run,
recipient, proposal, action and appointment. It persists before sending and
stores the actual provider receipt. Concurrent calls and restarted workers reuse
accepted receipts; a sending/uncertain claim never expires into another send.
This is at-most-one provider submission, not a claim of exactly-once WhatsApp
delivery under a lost provider acknowledgement. Uncertain outcomes stay held
for reconciliation. Existing historical outbox receipts remain honoured.

Review found two additional gaps: a quoted typed Confirm could refer to an old
offer, and active-booking read-back lacked an explicit cancelled-state check.
Both now fail closed. Real wrapped Gupshup fixtures, stale/unreadable buttons,
newer message coalescing, duplicate ingress, fresh availability, journal-before-
Save/Apply, uncertain-save read-only reconciliation and failed reschedule
original read-back are covered. No cancel-and-recreate fallback was introduced.

156 focused automated checks passed (including concurrency, lost acknowledgement,
receipt-persistence failure, process restart, exact-source follow-ups and the
Dec 18 sequence). Automated checks are not unattended live acceptance.

No migration or new resource is needed: the existing nova_autonomy_tasks primary
key provides the durable claim. General customer writes, historical WhatsApp
records and campaigns remain gated. Existing volume and journals are preserved.
Rollback target before this repair: Preview/cloud source 2814d57.

Next: prepare a new owner-only test after a fresh notification read-back. The
customer must request and confirm create, different-date reschedule and cancel
through WhatsApp with the laptop off. Observe receipts and restored preferences;
no manual calendar action counts as a pass. AE90F1B8 must stay untouched.
