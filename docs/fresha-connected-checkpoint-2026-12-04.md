# Connected Nova checkpoint — 4 December 2026

## Account recovery

- Owner recovered the existing Preview account privately. Edge subsequently showed the original workspace, stored conversations and authenticated Sharp Cuts Bookings page. A full page reload retained access.
- No replacement account, database, credentials or customer records were created by this repair.
- Password reset now explains that the code field takes the numeric code from email, not the email address. Code/password entry and submission remain owner-controlled.

## Current implementation

- Original branch: `codex/combined-nova-preview-d5b5-c5bd`.
- Current Preview and hosted worker code: `ae0f58c`. Vercel deployment `dpl_67SzjowpLE16DwzUW7ECvNEkVj2J`, assigned to the existing branch alias; Production unchanged.
- Natural owner test requests can prepare an isolated walk-in proposal. They cannot confirm a calendar write. Exact immutable details and a separate explicit live-test approval remain necessary.
- WhatsApp conversation scope rejects an unverified channel or another contact's conversation before storage/model access. This is automated coverage, not a verified customer-to-Fresha binding.
- General customer writes and reminders remain held. The proposed workflow is not yet a demonstrated cloud booking lifecycle.

## Live evidence this session

- Signed-in Nova UI requested catalogue `fresha_op_aa56a604c4c4d4fd50751320f2ef492cd57405ca`. Hosted worker returned `provider_ui_needs_inspection`; November catalogue was preserved and explicitly remains historical.
- Bounded stage diagnostic recorded `available_times`, `timeout`, expected Fresha origin true at 12:38:14 UTC. The actual empty drawer at 12:40:21 proved Fresha now opens directly on `Select services`, without the earlier `View available times` step. The adapter now accepts either observed entry flow.
- Fresh catalogue request `fresha_op_0fae216f43182e8f1a31a64d250e4c1a62d590ae` completed through Nova's normal signed-in UI and hosted worker at **12:43:05.799 UTC**. Ten live services, durations/prices, and three staff returned. This is actual read execution, not an automated-test claim.
- Earlier availability request `fresha_op_c164382dbd86f96b0a9d17b373506be2aed7d477` expired without a usable receipt. This was not successful availability or booking. Further evidence identified two separate defects: error-diagnostic snapshot exceptions could discard the original receipt; the new UI no longer exposes the old ISO-date button. Both were repaired, without loosening date or booking checks.
- Actual December date tiles expose `data-qa="date-tile-YYYY-MM-DD"` and `aria-pressed`. The adapter now requires the complete requested date to be selected, not just a matching day number. The old full-date control remains supported. The new-appointment announcement is dismissed only by its observed informational Dismiss button.
- **Live availability completed** through a natural-language request in authenticated Nova -> queue -> cloud worker: `fresha_op_c76ceaeea2a1b308a01aa6452a6141a7fdaede97`. Hamood, Haircut (no beard trim), 4 December; actual provider slots included 16:00 and 16:30. Nova displayed the live times and explicitly stated that they were not bookings.
- **Unsaved final-form preparation completed** at **13:18:58.041 UTC** on the cloud worker. Nova displayed `awaiting_confirmation` for Hamood, 4 December, 16:00–16:25, walk-in/no customer/no notifications. No Save or booking commit was executed. Owner approval requested for one create/read-back -> reschedule to 16:30–16:55 -> cancel lifecycle, rechecking both slots first. This approval is still pending at this checkpoint.
- Local process metadata check found zero dedicated local Fresha Node workers. Cloud machine `84eee35ced9e48` completed the fresh availability and preparation jobs. Private health at 13:19:35 UTC showed idle, no current/retained failure, one browser page, remote login disabled. Its existing authenticated profile survived deployment restarts. This demonstrates restart/session recovery, not sustained 24/7 reliability.
- Fourteen targeted automated checks passed for full-date selection/mismatch, original error preservation, scoped proposals, exact approval, duplicate confirmation, and reconciliation. These are separate from the live read/preparation evidence; no December live write acceptance has yet occurred.
- Existing machine `84eee35ced9e48` and encrypted profile volume were reused. Authenticated Sharp Cuts calendar survived the first deployment restart. Private health reported polling with no error. Remote login remained disabled. No calendar writes or customer messages ran.
- Current read-only investigation retains only the empty new-appointment drawer's controls in the private worker profile, outside Git. No calendar/customer snapshot is exported by that instrumentation.

## Required next evidence

1. Obtain fresh approval for the prepared new walk-in lifecycle before committing any appointment. Re-prepare if the ten-minute confirmation expires; recheck availability before any write. The 21 November approval and cancelled reference are historical, not reusable authority.
2. Demonstrate create/read-back/reschedule/cancel with the hosted worker and local executor stopped; record the new ID immediately and target it exclusively. Any ambiguous creation must be reconciled, never blindly repeated.
3. Implement and prove verified customer-to-Fresha appointment binding before enabling public customer writes or recurring reminders. Those capabilities remain incomplete and held.

## Sender follow-up

- Read the existing Sharp Cuts support thread in the signed-in shop Gmail account. The latest received provider reply remained Lucas's 20 November explanation of general API rates; it did not explain the `type=plan` restriction or the next-day cooldown.
- Sent one already-authorised technical follow-up to Sender support in that same thread; Gmail confirmed Message sent. Asked for the precise account/endpoint allowance, reset rules, removal requirements, current restriction, and impact on a 1,240-person campaign. No credentials or audience list was included; no upgrade or campaign launch was requested. Awaiting the provider's answer.

Sender J6P5lD and its 1,240-person audience remain unsent/unscheduled. Historical WhatsApp queue and unrelated worker were not released.
