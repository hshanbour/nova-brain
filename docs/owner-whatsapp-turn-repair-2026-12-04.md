# Owner-only WhatsApp turn repair — 4 December 2026

## Observed live incident
- First service enquiry received17:59; service response submitted17:59:23.643Z.
- Barber/date/noon details received17:59:26.672Z; interpreting17:59:32.036Z, stopped at invalid_booking_time before provider read or write.
- Repeated complete details received18:00:34.461Z and waited behind that record.
- Following earlier format repair, obsolete time question submitted18:09:54.932Z. Latest turn began18:10:02.303Z, exact-slot offer submitted18:10:50.147Z.
- Fresha read queue0.94s, execution34.73s. This does not substantiate an11-minute provider delay. Submission timestamps are not handset-delivery times.
- Signed-in Nova20:13: no customer test appointment submitted; no Confirm received. No duplicate booking created. The old offer is expired and must not be silently approved.

## Repair
- Persist customer input before model/provider validation and retain contact-scoped structured booking fields. Explicit unambiguous clocks/catalogue names survive across messages and bounded preflight failures.
- Brief1.8s collection window; combine consecutive queued inputs chronologically. Newer input suppresses unsent obsolete questions. Ordinary public model still cannot authorise a booking.
- Complete explicit details bypass unnecessary model generation; actual cloud Fresha preparation still required before offering a slot.
- Existing Gupshup msg endpoint quick_reply payload: Confirm / Change details. Authenticated callback persists button token and source timestamp. Typed replies remain supported.
- Offer token binds immutable proposal/action/details/expiry. An old token, delayed Confirm or expired offer triggers another read, not a calendar write. Exactly one root customer appointment fence retained.
- Persist queue/model/provider-submit/provider-execution timings. Delivery callback latency is separate and absent unless authenticated receipt exists; never infer phone delivery from submission.
- Reuse shared public business profile. Same owner allowlist, existing worker, historical holds, unchanged customer record and notification gate.

## Available verification
65 targeted automated cases passed: turn combination, separate-turn field retention, later clock correction, obsolete question suppression, old confirmations, fresh typed/button confirmation, duplicate callback/write protection, provider rejection/uncertainty, public reminder capabilities, attendance/move/cancel rules, and no-SMS gate.
These are automated checks, not a new live WhatsApp button/booking/email acceptance result.

## Next genuine action
After deployment and UI checks, owner sends Continue in existing WhatsApp thread. Recheck same saved slot and return fresh interactive offer. Only owner confirmation of that offer may submit the one test booking. Then inspect actual ID before one Yahoo reminder; same ID for attendance/move/cancel. Restore original customer appointment SMS/WhatsApp preferences after verified cancellation or abandonment, and verify them in Fresha. Do not close/reopen test grant or change other customers.
