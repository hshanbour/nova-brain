# Sharp Cuts placement comparison — 18 December 2026

All times below are GMT. This records live evidence separately from automated safeguards. It does not authorise a customer send.

## Controlled comparison

- Original campaign: `J6P5lD`, DRAFT, 1,240 selected, zero customer submissions, unscheduled.
- Earlier owner copy: `2kGJ3z`, accepted at 14:27:58.988 in 1,035 ms, Yahoo/Gmail/Outlook only.
- Second owner copy: `G6wX8y`, started by Nova's normal signed-in controls at 15:57:53.228; Sender accepted at 15:57:54.254, elapsed 1,026 ms.
- Second-copy creative hash: `8da3811bce10ba2c49798c73ff4ea105ba5982233dc46912c2b487de9edb1039`.
- Only the authorised Yahoo and Outlook addresses received the second copy. Gmail's real 14:31:50 test unsubscribe remained in force and was checked through Sender's global subscriber record. No contact was reactivated.
- The meaningful change removed the exact editor-added Sender footer from the copy payload. Sender still supplied its required free-plan footer. Received second-copy HTML contained no Nova branding and exactly one Powered by Sender footer.
- Nova's cloud HTTP integration submitted the send; no local worker was needed. Codex used Nova's controls and inspected mailbox evidence, rather than sending manually in Sender.

## Actual placement

| Provider | Evidence | Result |
| --- | --- | --- |
| Yahoo | `G6wX8y-qZWZKyy-eQPJg@sendersrv.com`, message Date 15:57:55; native Spam folder | Failed: Spam, untouched |
| Outlook | `G6wX8y-0LkZ0XX-3wWUWE@sendersrv.com`, message Date 15:57:55; native Junk folder, Microsoft SCL 5 | Failed: Junk |
| Gmail | Earlier `2kGJ3z-9gwZDL3-qmtiY@sendersrv.com`, 14:28:00; API labels INBOX and CATEGORY_PROMOTIONS | Earlier version passed placement; footer-repaired version untested because the test contact is unsubscribed |

The earlier December 18 Outlook copy was subsequently found in Junk at 14:28, resolving the previous “not found” observation. An older December 9 copy found in Inbox is not evidence of current placement.

Both new messages pass SPF, aligned `sharpcuts.uk` DKIM and DMARC. Sending IP is `185.3.229.151`, corroborating a change from the earlier `185.3.229.130`. From is Sharp Cuts at `info@sharpcuts.uk`. Authentication passes do not identify the proprietary filtering cause. The footer repair did not improve Yahoo or Outlook placement. No Sender support request or repeated unchanged send was made.

Nova's automated reply to the labelled campaign question also arrived in Yahoo Spam at 14:31:06; reference `dBr4lY-.dJyPrg-qZWZKyy-RM0qZ2nRN4W0-20EW5i@sendersrv.com`. It used the same authenticated IP path. Nova processed that request in 18.7 seconds. Owner-only inbox testing was paused after the test.

## Links, unsubscribe and inspection limits

The earlier received Gmail email's Book now button opened the correct Sharp Cuts Fresha listing directly. Book through WhatsApp opened the shop's connected `+44 1582 510565` chat without sending. Its unsubscribe completed without CAPTCHA at 14:31:50 and the opt-out is preserved. Both buttons were also clicked from the latest 15:57 Outlook copy. After Outlook’s application-level Junk Email Security warning and Visit Link confirmation, Book now opened `https://www.fresha.com/en-GB/a/sharp-cuts-luton-uk-57-cheapside-p20zttw0`, and Book through WhatsApp opened `api.whatsapp.com/send/` with phone `441582510565` and the correct enquiry. No booking or WhatsApp message was submitted. This proves the destinations work after the Junk warning; it is not normal Inbox usability, a browser-security bypass or an Inbox placement pass. Yahoo usability outside Spam remains unverified.

During later menu inspection, Codex accidentally archived the earlier 14:28 Yahoo campaign. Its original Spam placement had already been recorded. This movement is disclosed and is not counted as an Inbox pass. The latest 15:57 Yahoo message remains in its original Spam folder, untouched. No message was marked Not spam, no allowlist was created, and no additional unsubscribe or spam-feedback action was submitted in the second round.

## Audience, cost and hold

Read-only Sender inventory at 16:00:56: 1,240 active selected records, zero provider-restricted group records; domain families Gmail 516, Yahoo 38, Microsoft/Outlook 472, other 214. This is provider eligibility only. Fresha consent, blocked-customer and upcoming-booking exclusions were last reconciled on 20 November and require a fresh reconciliation before launch.

The recorded Sender Free Forever allowance covers 1,240 emails with US$0 additional send cost. Billing was inspected at 14:27, before today's tests and automated reply; recheck usage before any launch. No purchase, customer send or schedule was made. Failed Yahoo/Outlook placement and stale Fresha eligibility keep launch blocked.

The owner can inspect the campaign at `/#project/sharp-cuts-web/marketing`, email receipts at `/email-operations.html`, and read-only WhatsApp incident evidence and the unsent apology at `/whatsapp-intake-review.html`. No historical WhatsApp queue release or catch-up response is authorised by this report.
