# Welcome Back campaign placement — 9 December 2026

## Latest live result — real campaign, 13:04 GMT

The earlier native-test section below is historical, not the final result. With owner approval, Cloudflare now has newsletter.sharpcuts.uk CNAME to stats.sender.net, DNS-only, TTL one hour. Sender Custom links is verified and enabled; MX and mail authentication were unchanged.

Nova's signed-in email operations page initiated exactly one real campaign test at 13:04:13.179. Sender accepted at 13:04:14.012 (833 ms), campaign **31jLLn**, an isolated copy with the same saved J6P5lD creative and exactly three authorised test recipients. Sender reports 3 sent / 3 delivered / 0 bounces. Original **J6P5lD stays DRAFT, 1,240 selected, 0 submitted**, unscheduled. No resend.

- Gmail: **Inbox / Promotions** at 13:04:15. Message-ID 31jLLn-9gwZDL3-3nx5wJ@sendersrv.com.
- Yahoo: **Spam** at 13:04, with links disabled. Message-ID 31jLLn-qZWZKyy-1bGr3D@sendersrv.com. Never moved or marked Not spam.
- Outlook: **not found** in all-folder searches through 14:31 and direct Junk inspection around 14:10. Sender delivery does not establish mailbox placement.

Both received messages pass SPF, aligned DKIM and DMARC and now contain real List-Unsubscribe and one-click List-Unsubscribe-Post headers. Sending IP 185.3.229.130. Authentication failure is not demonstrated; the exact filtering cause remains unknown.

The actual received Gmail booking CTA and unsubscribe link both open a Sender CAPTCHA at the new branded tracking host. No challenge completed, no unsubscribe action taken, no booking made, no WhatsApp sent. Direct destinations passed earlier native-test checks but this does not prove the new tracked customer links. No customer opt-out or test-contact unsubscribe pass is claimed.

Codex sent the technical follow-up in the existing Sender support thread at 13:19 from the shop mailbox. It requests the Outlook SMTP trace, Yahoo filtering/account/pool evidence and a supported remedy for the tracking CAPTCHA. A 14:04 follow-up adds the independently verified unsubscribe CAPTCHA and later Outlook search. No new support response at 14:17. These were support messages, not Nova customer automation.

Launch remains blocked by Yahoo Spam, unresolved Outlook placement and incomplete received tracked-link/unsubscribe verification. Current Sender plan allowance does not guarantee deliverability. Reconcile final consent/suppressions and cost before proposing a customer batch; no first batch approved.

---

## Earlier native-test evidence (11:07–11:15)


All times GMT. Campaign J6P5lD; template AD2ro3. Original connected Nova Preview remains 1af1a03. No code or deployment changes made in this pass. Existing uncommitted work was preserved.

## Reconciliation and actual test method

The latest pre-existing Nova send receipt was the accepted 5 December 13:11 transactional creative test, execution 5aad2f51-6ae8-4ea2-a88c-588af4eee8ca. Its Yahoo Spam result was reconfirmed. No newer accepted/pending send was found before today's tests.

Today Codex operated Sender's native **Send test email** UI on the existing campaign creative, once per authorised owner mailbox. This was a manual provider-UI acceptance check, not a Nova-originated runtime execution. Three success toasts named the exact individual recipients. No audience send or schedule was used. No retry was performed.

| Mailbox | New native campaign test evidence | Placement |
| --- | --- | --- |
| Yahoo owner | Date 11:07:45; Yahoo receipt 11:07:47; Message-ID `<700b07b07c55a456fb49e75a01f69208@sharpcuts.uk>` | **Spam**, directly observed. Images and links disabled by Yahoo. Not moved or marked Not spam. |
| Gmail authorised Nova address | Date 11:08:10; Gmail ID `1a25a7d4ffbaa973`; Message-ID `<671f7b1238c78439146d311de53164aa@sharpcuts.uk>` | **Inbox / Promotions**. API labels INBOX and CATEGORY_PROMOTIONS, no SPAM. |
| Outlook owner | Sender UI confirmed test sent around 11:08 | **Not found as of 11:15**. Correct signed-in owner account; Junk inspected and all-folder from:info@sharpcuts.uk search returned no results. No claim of rejection or delivery; reconcile before any retry. |

All three subjects: `[Test Email] Welcome back to Sharp Cuts — ready for a fresh look?`.

## Confirmed authentication and content findings

New Yahoo and Gmail headers both report SPF pass for sendersrv.com, DKIM pass for sendersrv.com and sharpcuts.uk, and DMARC pass for sharpcuts.uk (p=NONE). Aligned domain DKIM supplies DMARC alignment; a provider bounce domain is not by itself an authentication defect. From and Reply-To are info@sharpcuts.uk. Return-Path is bounces-test4495920@sendersrv.com. Yahoo received from mail6.sendersrv.com / 185.3.229.130. Sender Domains showed ownership and all three authentication checks green.

No evidenced DNS/authentication repair was made. Yahoo's opaque filtering metadata does not identify the exact spam trigger. Reputation of the test sending pool/domain and mailbox-specific filtering remain hypotheses, not diagnoses. Gmail's different placement does not establish universal delivery.

The original Sharp Cuts logo, black/gold styling and copy were preserved. New native received message is about 9 KB HTML, not an image-only email. Reply-To is explicit in native tests, unlike the earlier transactional test. Custom tracking links are not configured, but today's received CTA links are direct destinations, so an unbranded tracking redirect is not demonstrated as this test's cause.

## Link verification

Clicked the actual received Gmail CTA: Fresha opened the public Sharp Cuts listing at 57 Cheapside, Luton, with the existing team. No booking actions.

Clicked the received WhatsApp CTA: opened the Sharp Cuts landing page for +44 1582 510565 with the correct booking-enquiry prefill. Did not open a conversation or send.

The stored Sender unsubscribe merge tag is `{{ unsubscribe_link }}`. The actual native test expands it to `https://campaign-statistics.com/unsubscribe_preview/en`, without the apparent leading slash shown in a plain-text preview. It opened Sender's CAPTCHA. No CAPTCHA completed and no preference changed. Native preview does not establish a live subscriber-specific unsubscribe or suppression transaction. New test headers contain no actual List-Unsubscribe/List-Unsubscribe-Post fields; that test-mode limitation must be distinguished from a real campaign's headers before launch.

## Hold and next justified work

Final Sender list: DRAFT. Nova signed-in campaign review: J6P5lD, DRAFT, 1,240 selected, 0 submitted, follow-up off, launch button disabled. No customer sends, scheduling, contact changes, purchases, SMS, WhatsApp messages or Fresha changes.

The 1,240-address shortlist, exclusion and US$0 estimate in Nova are historical snapshots, not current eligible-recipient/cost certification. Do not approve a customer first batch while Yahoo remains Spam and Outlook is unresolved. Once placement is resolved, reconcile current consent and Sender suppressions, then propose an exact first batch and current cost for owner approval.

Next evidence needed: Sender's trace of today's native test delivery to Outlook and deliverability review of Yahoo message ID above / source IP, including whether native tests use a different pool or header configuration from the real campaign. Do not repeatedly resend, arbitrarily change DNS, lower security, mark Not spam or use customer traffic to test the hypothesis.

## Prepared Sender support request — not sent

Please investigate native campaign-test delivery for account Sharp Cuts, campaign J6P5lD, template AD2ro3. On 9 December 2026 at 11:07–11:08 UTC we sent one native test to each of three owner-controlled Yahoo, Gmail and Outlook mailboxes. Yahoo received in Spam at 11:07:47 (Message-ID 700b07b07c55a456fb49e75a01f69208@sharpcuts.uk); Gmail received in Inbox/Promotions at 11:08:10 (Message-ID 671f7b1238c78439146d311de53164aa@sharpcuts.uk); Outlook was not found by 11:15 despite the sent toast. Both received messages passed SPF, aligned DKIM and DMARC. Yahoo source was mail6.sendersrv.com / 185.3.229.130. Please provide the Outlook SMTP disposition/retry/bounce trace, review Yahoo filtering/reputation evidence, and confirm whether native tests use the same outbound pool, MIME structure and unsubscribe headers as live campaigns. Is there an account/domain configuration defect we should correct? We have kept the 1,240-recipient campaign unsent and unscheduled. No credentials or customer lists are included.
