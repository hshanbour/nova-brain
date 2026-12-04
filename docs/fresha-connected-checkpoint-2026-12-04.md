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

## Approved December lifecycle — continuation (supersedes pending approval above)

- Owner approved the prepared 4 December 16:00–16:25 walk-in, then same-ID move to 16:30–16:55 and cancellation. No customer profile, notifications, payment or checkout; no pre-existing booking changes.
- Exactly one Save was submitted through authenticated Nova -> queue -> hosted worker at **13:38:18.133Z**. Fresha returned a calendar URL without an ID, so execution stopped as uncertain. No second create was submitted.
- Read-only reconciliation found exactly one novel calendar ID, matched the complete walk-in/service/staff/time, and required Fresha's creation activity for the same Save minute and Hamood actor. **ID 1843207199; display reference 7DFC6AD5; group 1364428979**. Creation read-back verified **13:43:39.622Z**.
- Journal `fresha_proposal_816bbdc534493a13de93018e74d5bd5d8a4d5ead` is retained privately on the existing encrypted worker profile volume. Every further action must bind this test ID and a prior verified receipt.
- Reschedule attempts before 14:05 were blocked before Apply/Save and wrote no change journal. A stale stage label incorrectly suggested availability; refined instrumentation established the timeout was reopening original appointment details. The test was independently read back unchanged at 16:00.
- Repairs through `1ce2ed5`: use the observed service editor / Start time option; journal before Apply (which may persist); re-open the original via its verified stored detail URL with strict origin/location/booking-ID checks and a bounded detail wait. An uncertain mutation is reconciled, never replayed automatically.
- Further read-back still failed. At **14:24:41.925Z**, the private exact-test diagnostic showed the correct 16:00/25m/Hamood row with an added `Preferred team member` label. This invalidated the previous exact-text selector. `53df19c` permits precisely that annotation and Unicode spacing, with regression assertions rejecting different time, duration or staff. Earlier longer waits and dialog targeting alone did not resolve this failure; they are not claimed as successful live fixes.
- Known-ID reads now bypass the unrelated calendar Add button, and failed page openings close their pages. These changes preserve exact URL/ID, service/staff/time, walk-in and notification checks.
- Final move and cancellation evidence follows when verified. General customer writes/reminders and campaign sends remain held.

## Reschedule submission and resource diagnosis

- The reschedule was submitted once at **14:58:51.862Z**, journal `fresha_proposal_d2093110d743ba405fb03d6e5504acad646b6f44`, targeting only **1843207199**, 16:30–16:55. A post-submit detail-page timeout prevented verification; no second move was submitted. Cancellation has not yet run at this checkpoint.
- The original three-minute queue lease then expired before the worker could return the uncertain result, causing `receipt_binding_invalid`/HTTP 500. Commit `47b8579` gives bounded booking operations five minutes while keeping ordinary read leases at three minutes. Expired writes still require reconciliation; there is no automatic write replay. A regression test accepts an exact receipt after four minutes; expired-lease, isolation, duplicate and matching checks remain intact. **31 targeted checks passed**, distinct from live execution.
- The business-settings check failed while still on the expected Fresha `/setup` origin, not a login screen. Commit `c5d3591` reports temporary business-check loading failure separately from an actual login redirect and backs off failed checks for five minutes. This avoids repeated heavy page loads during the polling loop.
- Cloud `vmstat` during loading showed sustained **82–92% CPU steal**, with available memory and no OOM evidence. This establishes severe CPU scheduling delays; shared-CPU quota exhaustion versus host contention is not separately proven. The only observed HTTP 429 was Sentry telemetry, not a Fresha booking API response. No provider rate-limit claim is made.
- `47b8579ab1877074b5221befd7a34f6d711ed0d9` is deployed to existing Preview `dpl_9jzHSkpjNCYckn2ZuEg6F6PAUKUh` and the same hosted machine. Fly image `deployment-01M90SMT5YHFCGJPTB6RQ96PMB`, digest `sha256:62f6b2a1045377c0346354b512fef7ad892d05a1d6a27d161c148a3761b56d34`. Machine size, profile, credentials and cost configuration unchanged. Stable original branch alias assigned; Production untouched.
- Next action is read-only reconciliation of the submitted move, then cancellation of that same ID after a verified receipt. Do not restore the original 16:00 proposal and issue another move.
- **Reschedule reconciled successfully through Nova -> hosted worker at 15:15:28.421Z** after the idle recovery period: same ID **1843207199**, 4 December **16:30–16:55**, Hamood, Haircut (no beard trim), walk-in/no notifications. No repeat reschedule was submitted. Nova displayed `State: verified · completed` and the exact provider ID. Cancellation preparation was then initiated from that verified receipt in the normal Nova UI.

## Live lifecycle completed — 4 December 2026

- **Cancellation submitted exactly once at 15:16:41.927Z**, only for **1843207199**, from the verified reschedule receipt. Nova preparation -> explicit approved cancellation -> queue -> hosted worker completed without local executor participation. No customer profile, notifications, checkout or payment.
- Cloud journal `fresha_proposal_c94cd024db6f0e90ba611b197e85f1d666b9881d` contains `action: cancel`, `cancelled: true`, provider observation **15:16:58.953Z**. Nova accepted the receipt at **15:16:59.477Z** and displayed `Cancellation verified`.
- Nova queue: cancellation `fresha_op_873ed3eefe0c3d36c8dbdd8ee0550dcbc2e6f23e`; move reconciliation `fresha_op_962bcaf1079f878754f478f037a6449bbfbd211c`; cancellation preparation `fresha_op_72b432adf9f2590ea231dadfe4d454ff1d8d9155`.
- Read-only inspection of the private journals confirms exactly three submitted mutation journals for this test: create (13:38:18), reschedule (14:58:51), cancel (15:16:41), all the same ID. The final provider state is cancelled. Historical November booking and all pre-existing appointments were excluded from these mutations.
- Nova's booking page now surfaces successful lifecycle receipts together under **Verified booking results**, independently of the last-ten diagnostic job list. Historical blocked attempts remain recorded rather than rewritten as success.
- Live proof now covers catalogue, availability and this owner-approved walk-in create/read-back -> same-ID reschedule/read-back -> same-ID cancellation/read-back through the cloud worker. The original connected Preview stayed signed in; no new login, credentials, resources or payments were needed.
- Remaining: verified customer-to-Fresha binding, real customer confirmation/notification behaviour and reminder activation are not demonstrated by a walk-in test. General customer writes and all outbound activation remain held. Shared-CPU delays recovered after reduced page churn and an idle interval, but sustained reliability and unattended re-authentication are not proven. No 24/7 readiness claim is made.
