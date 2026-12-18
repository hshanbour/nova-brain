# Sharp Cuts preparation — 18 December 2026

## Preserved state and access

Original connected branch; starting commit 8981509. No customer campaign, schedule, customer-list change, booking, SMS or WhatsApp send was performed in this pass. Existing unrelated worktree changes are excluded from this commit.

J6P5lD is the existing campaign. Last provider read-back remains DRAFT, 1,240 selected, zero submitted and no schedule. This pass verified its existing Preview-specific Sender token binding in Vercel metadata, without reading or changing the secret. The signed-in Nova session expired. A fresh runtime API probe is pending owner sign-in; a configured token is not a successful current API check.

The login email/sign-in method is unconfirmed. A welcome notification to info@sharpcuts.uk, forwarding to the shop Gmail, and the code's administrative-mailbox constant do not establish dashboard authentication. A recovery/CAPTCHA/Outlook reply is saved, unsent, in the existing support thread for owner review.

Sender's public REST documentation has no marketing-campaign content-update method. Its documented MCP update_email_campaign_content tool uses OAuth with mcp:use scope, not the existing REST API token. Do not guess a PATCH endpoint or replace J6P5lD. Dashboard recovery or the supported OAuth path is needed to sync the revised existing campaign unless Sender supplies a supported REST route.

## Existing live evidence, reconciled

The latest actual campaign test is 31jLLn, initiated by Nova on 9 December at 13:04; Sender accepted in 833 ms and reported three delivered. Gmail is Inbox/Promotions; Yahoo is Spam; Outlook was not found through 14:31. The current Gmail connector was searched again on 18 December: no newer Sharp Cuts campaign message, and the actual 13:04 test still has INBOX and CATEGORY_PROMOTIONS labels.

Received tracked booking and real unsubscribe links displayed a Sender CAPTCHA. No challenge or unsubscribe was completed. Earlier direct native-test links worked but do not prove the real campaign's tracked URLs.

Support replied at 15:33 on 9 December that the account was migrated to another IP pool. Rechecked the existing thread on 18 December: no later response visible. This occurred after the three-mailbox test. No fresh test has been sent or post-change Inbox placement claimed.

## Changes

- Authentic Sharp Cuts logo and black/gold creative retained. Exact labels: Book now; Book through WhatsApp. WhatsApp opens a voluntary enquiry; no automatic send or promise of a completed booking.
- Nova review displays revised creative separately from saved provider HTML, avoiding a false claim that local changes are synced.
- Live-acceptance panel corrected to show the later actual campaign test, CAPTCHA failures and subsequent pool change.
- Christmas draft proposed 22 December 10:00 London; New Year draft 5 January 10:00 London. Review only. Proposed shared 14-day marketing gap; if Welcome Back reaches the same customer on 18 December, skip their Christmas email. No discount, holiday-hour or availability claim.
- Existing classifier uses exclusive 30/45/60/90-day inactivity bands with booking/consent gates; its demo is synthetic and prepares recommendations. No actual provider component called Global Schedule has yet been verified. No schedule was altered.
- Initial appointment confirmation has details/reference and no action buttons. Timed reminders retain Confirm / Reschedule / Cancel. Natural reply emails have one review link rather than duplicating reminder buttons.

## Checks and outstanding live work

29 focused tests passed for campaign review, customer reminder authority, reminder scheduling, changes/cancellation, reply isolation and duplicate-send fencing. These are automated checks, not live acceptance of the revised creative.

Historical appointment 1847888102 was cancelled on 9 December. Its 24-hour reminder submitted at 14:03:38, roughly 3m39s late, and arrived in Yahoo Spam. Its three-hour reminder was stopped after cancellation and never sent. Customer notification preferences were restored and verified. There is no current approved future appointment for a new lifecycle test; prepare live available slots and obtain exact approval before saving another.

Audience remains a historical 1,240-address shortlist (Gmail 516, Yahoo 38, Microsoft 472, other 214 at the last Sender reconciliation). Refreshed Fresha exclusions, current suppressions and plan usage are still required. Historical Free Forever estimate US$0 is conditional, not a current price/eligibility certificate.

Launch remains held. A 17:00 London target on 18 December is a proposal only if all acceptance gates and explicit final approval occur first; otherwise defer. No silent fallback to Gmail-only recipients.

Rollback: revert this focused commit on the same Preview branch. No data/schema/credential migration was introduced.
