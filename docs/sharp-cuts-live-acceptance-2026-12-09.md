# Sharp Cuts acceptance — 9 December 2026

## Cloud operation and customer email

- Original connected Preview branch retained; no database, credential, service or resource replacement.
- No local Nova node worker found in the Windows process check. The existing Fly worker was started, polling at 11:23:25 GMT, with no recorded last error/failure. Nova's signed-in monitor later displayed a fresh cloud heartbeat at 11:38:24.
- Private cloud health: one browser page, boot 4 December 17:50:46; 2,880 rolling monitor samples retained since 7 December 11:24:08. Latest completed availability operation was 8 December 13:50:36, 19,606 ms. This is health/read evidence, not a new booking lifecycle or proof of uninterrupted operation.
- Live original database: no project Gmail connection rows. Only the existing Nova mailbox connection is present. The signed-in monitor confirms Sharp Cuts mailbox NOT CONNECTED and its owner-only intake activation disabled.
- The actual campaign reply reached the Sharp Cuts Gmail Inbox on 5 December. Codex can inspect that browser mailbox; Nova's cloud worker cannot inherit that session.
- `src/email/shop-email-operations.js` is a bounded reply handler with `calendarWrites:false`, not an email-to-booking executor. An authorised shop-mail intake plus connection to the existing confirmed booking workflow remains required. Do not treat a local browser read/manual reply as cloud acceptance.
- No active owner test appointment/root proposal exists; the unused test grant expired on 6 December. No calendar write, notification-preference change, SMS or WhatsApp send was performed during this pass. Previous calendar lifecycle evidence is preserved, not rerun.

## Repairs

- `4c0bff3`: same-customer/same-appointment reminder approval follows verified rescheduling; old timings stop. Different appointments do not inherit approval. Uncertain submission prevents replacement sends. Provider rejection is returned as rejected, not submitted. Expired authority and stuck submissions become visible attention records; recovered authority clears the current error without early/duplicate sending.
- Owner test capabilities last 72 hours; renewed unused grants invalidate earlier offers. Existing booked tests still require reconciliation before renewal.
- `c2e7f83`: Nova now displays actual saved Sender HTML/branding, dated mailbox observations, live aggregate mailbox-domain breakdown and the 9 December billing snapshot. The preview's unsubscribe placeholder resolves to the clearly labelled provider preview, never a customer unsubscribe.
- Further repair: appointment emails follow their own finite approved test grant rather than the WhatsApp session clock. Closing/expiring the overall test still blocks email. The existing reminder mailbox is preserved, not substituted for the shop inbox.
- Creative comparison mismatch traced to Sender's exact branding URL changing from `https://www.sender.net/?...` to `https://www.sender.net/created-by/email/?...`. Recognise only those observed footer variants; arbitrary HTML/URL changes still fail verification. No provider creative was changed.
- Targeted automated checks cover scheduling, cancellations, expiry, rescheduling, ambiguous outcomes, email authority, replay protection, audience aggregation and creative comparison. These are not live reminder delivery or customer acceptance results.

## Campaign receipt and launch review

Existing J6P5lD remains DRAFT, 1,240 recipients, zero audience submissions, no schedule and automatic follow-up off. No audience changes or new test retries during reconciliation.

Native Sender campaign tests already run on 9 December, one per authorised mailbox:

| Mailbox | Evidence | Result |
|---|---|---|
| Yahoo | Sent 11:07:45; received 11:07:47; Message-ID `700b07b07c55a456fb49e75a01f69208@sharpcuts.uk` | Spam; links/images disabled |
| Gmail | Sent about 11:08:10; Message-ID `671f7b1238c78439146d311de53164aa@sharpcuts.uk` | Inbox / Promotions, not Spam |
| Outlook | Native test accepted about 11:08; all-folder search still empty 11:32 | Not found; no resend |

These native UI tests were Codex-operated, not autonomous Nova execution. Historical Nova execution `5aad2f51-6ae8-4ea2-a88c-588af4eee8ca` is separately retained in the review.

Yahoo/Gmail SPF, DKIM and aligned DMARC passed. Sending host mail6.sendersrv.com, IP 185.3.229.130; From/Reply-To info@sharpcuts.uk. The exact Spam cause is not established; no speculative DNS changes or allowlisting made.

Checked the existing support thread for duplicates, then sent one follow-up at 11:32 GMT: Outlook SMTP trace, Yahoo filtering/pool investigation, account/domain defects if any, and native-test versus real-campaign headers/unsubscribe differences. Gmail visibly confirmed Message sent. No customer list/credentials disclosed; no campaign launch requested. Sender's prior 4 December response says standard API limits are now 60 requests/minute with minute resets, not the historical extended plan cooldown.

Live Sender inventory at 11:38:19: all 1,240 selected group records active, zero group restrictions; exact authorised audience fingerprint matched. Mailbox-domain families: Gmail 516, Yahoo 38, Microsoft/Outlook 472, Other 214. This classification is not an MX lookup. The Fresha consent/blocked/upcoming-booking reconciliation is dated 20 November, so these are current provider-active counts, not a newly verified full launch-eligible audience.

Billing read 11:31: Free Forever, 1,241/2,500 active subscribers; 1/15,000 emails used, renews 2 January 2027. Proposed 1,240-email provider cost is US$0 within that allowance; no upgrade/top-up required. No send time or first batch recommended while acceptance is failing; no Gmail-only substitution.

Exact creative is visible in Nova and Sender: Sharp Cuts real logo, black/gold identity, subject “Welcome back to Sharp Cuts — ready for a fresh look?”, team Fresha and shop WhatsApp enquiry buttons, address and unsubscribe footer. Received Gmail links opened the correct Fresha listing and WhatsApp landing page without making a booking/sending. Native unsubscribe_preview is not a real opt-out test and does not prove production recipient-specific unsubscribe.

## Acceptance verdict

- Cloud health/read path: current evidence passes; full owner-email booking lifecycle does not pass.
- Customer booking by email and shop reply handling: blocked at missing authorised shop intake, with calendar execution wiring still absent in the shop handler.
- Real 24-hour/3-hour delivery, reschedule/cancel lifecycle through email: NOT RUN; no active owner customer appointment. No accelerated/simulated clock result presented as on-time delivery.
- Campaign placement: fails cross-provider acceptance (Yahoo Spam, Outlook unresolved). Gmail Promotions alone is insufficient.
- Campaign stays unsent/unscheduled. Final approval must follow placement, recipient-specific unsubscribe and current audience reconciliation; no bulk/customer release occurred.

Rollback: previous Preview 1af1a03 deployment dpl_7yTuBeTmsTXV6H9UuR33k4MwFFnZ retained. No migrations or data deletion. All unrelated unfinished files remain in the working copy.
