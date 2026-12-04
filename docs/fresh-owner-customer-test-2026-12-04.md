# Fresh owner customer test

Baseline: fb612fd on codex/combined-nova-preview-d5b5-c5bd. Cloud executor remains 2d3d783.

## Observed cleanup

- Closed the old owner WhatsApp grant through signed-in Nova. The current-test view reported no submitted appointment. No calendar write was performed.
- Restored the owner's original Fresha appointment text and WhatsApp notifications, keeping email and marketing preferences unchanged. Saved, reopened Settings and verified all original flags. This was manual Codex browser intervention.
- Read-only Windows process check found no local Fresha/persistent worker process.

## Changes

- Explicit fresh-run transition archives the abandoned grant, preserves verified customer identity, clears booking fields/history and blocks all previous-run confirmations. It refuses to reset a submitted appointment.
- WhatsApp processing isolates each run, rejects callbacks sent before that run, orders provider timestamps and keeps consecutive-message coalescing and obsolete-question suppression.
- Natural unambiguous agreement can confirm only the current, unexpired, unchanged offer. Button tokens and ordinary typed Confirm remain supported.
- Offers include prices from the live catalogue when provided.
- The hosted poll can send one authorised owner reminder after a verified booking receipt. It cannot send before read-back, duplicate a reminder or activate general customer reminders/campaigns.
- Reminder Reply-To uses Nova's existing authorised Gmail mailbox. The inbound handler is scoped to the verified test sender, a random appointment reference, receiving authentication evidence and the active test. It provides natural appointment-only replies through Sender, with a durable duplicate fence. Email content cannot itself mutate the calendar; secure review-page confirmation remains mandatory.
- Owner booking UI exposes fresh-run preparation and independent Gmail connection/read checks.

## Verification and limits

119 targeted checks passed, including fresh-session isolation, delayed callbacks, old buttons, semantic confirmation, notification safety, receipt-gated reminder, email sender/authentication checks, uncertain-send fencing and scanner-safe reminder actions. These are automated checks, not live customer acceptance.

The live new WhatsApp conversation, actual interactive buttons, new customer appointment, Sender reminder receipt, attendance/reschedule/cancel and incoming email remain to be tested step by step by the owner. Current cloud rescheduling supports the original barber on the same date; cross-date/provider editor controls remain unverified and are blocked rather than guessed. General returning-customer identity is not enabled by this owner-only grant.

Keep original notification settings restored until the coordinated test starts; temporarily suppress only the authorised customer's appointment text/WhatsApp notifications before saving, and restore/verify them after completion or abandonment. No campaign, old queue, other customer or resource changes are authorised.
