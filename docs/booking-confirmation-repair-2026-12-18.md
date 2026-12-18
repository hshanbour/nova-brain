# Exact WhatsApp confirmation repair

Baseline 808b2f4, original connected Preview branch. No schema, credentials,
resources, other-customer release or historical-queue changes.

The retained cancellation input contained a JSON string with msgid, reply and
postbackText. Decode the bounded provider wrapper, require its matching msgid,
and never treat an interactive title as typed approval. Hash immutable action,
details, original appointment and channel/customer/test scope canonically.
Reject stale confirm/change buttons without altering the latest offer. Preserve
offers across ordinary questions. Exclude button labels from batched speech;
new details require a fresh offer. Refresh an expired cancellation from the
bound verified receipt, never the unconfirmed cancellation proposal.

Executor: retained forms are not reservations. Recheck live availability before
Save, and freshly read the original appointment before rescheduling. Existing
disk journal and reconciliation gates remain: uncertain submissions cannot be
repeated, and failed reschedules require read-back of the original appointment.

123 targeted checks passed, then two added regressions passed with the 41-test
WhatsApp suite (125 distinct targeted checks). Fixtures use the sanitised real
wrapped button value through both supported webhook ingress envelopes. They
cover create/move/cancel, stale and malformed buttons, duplicate delivery,
follow-up questions, changed details, expired cancellation, and scope binding.
These are automated checks, NOT live acceptance.

AE90F1B8 / 1857941966 was still Booked in the last direct Fresha observation.
The prior cancellation proposal expired without a commit. Do not replay that
button. Next live step: new customer cancellation request/offer and fresh
WhatsApp confirmation, then verify cancellation and notification restoration.
Only afterward open a new owner-only lifecycle test. No manual calendar writes
are allowed to count as acceptance. General customer booking remains gated.

Rollback: prior Preview deployment dpl_8E9kgtnhJaUr35ncqGTeK79HtHiz; cloud image
sha256:fd114f71dd239e10ab66ede01ad962327dd2e3e3a419ee29dbbac6c7952c8311.
Existing volume, journal, enrolled identities and data must be preserved.
