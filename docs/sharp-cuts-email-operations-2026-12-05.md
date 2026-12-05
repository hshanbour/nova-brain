# Sharp Cuts email operations checkpoint — 5 December 2026

Original connected branch only. Campaign J6P5lD remains held. No new mail, WhatsApp, SMS, calendar write, customer preference change, or purchase was performed in this pass.

## Connection

Commit 907a8ff deployed a separate project-scoped, encrypted read-only Gmail binding for sharpcuts.luton@gmail.com. The existing novadigitalservicesuk@gmail.com binding remains unchanged. Additive migration 033 was applied to the verified original database branch/endpoint; the new table initially contained zero rows. No reseeding.

The normal Nova Connect Sharp Cuts Gmail action reached Google and returned 403 access_denied: the existing OAuth app is in testing and this shop account is not a permitted tester. The developer account is novadigitalservicesuk@gmail.com. Its Google Cloud session is itself blocked until 2-Step Verification is enabled. Edge was left at Google's password challenge leading to that security setup. Owner action requested; no new credentials were entered, no MFA setting was changed, and no new OAuth project was created.

The owner separately authorised hamodehshanbour@outlook.com for placement testing. No Outlook mail was sent or accessed yet.

## Guarded processing and monitoring

Commit 1af1a03 adds a shop-inbox acceptance path and /email-operations.html. It is inactive by default. An owner may activate a 24-hour, ten-message acceptance window for new authenticated mail from the authorised Yahoo/Outlook addresses only. No historical email is automatically processed. The model receives the customer's message/thread and the public Fresha service catalogue, without private owner context or tools. This path can answer questions or request missing details; it cannot create or change appointments. An explicit customer instruction alone is not permission for private data access.

Each reply has a durable pre-send claim and Sender receipt. Ambiguous results and rejections are fenced, not automatically retried. Same-origin owner authentication protects controls; unrelated callers and accounts cannot activate them. Background polling uses the existing cloud worker. No new service, agent or paid resource.

24-hour and 3-hour reminder preparation is added for the exact existing owner-test appointment only, held by default. Due sends require cloud read-back, matching appointment/customer/version, and explicit scoped activation. Changes/cancellation stop stale schedules; replacement schedules are held pending review. This is not general reminder activation. The worker may neither replay uncertain submissions nor send late catch-up reminders. Existing reminder-link lifetime still needs validation against a genuinely future scheduled test before timed activation.

The page displays connection state, worker freshness, incoming processing results, provider submission IDs, failures and held schedules. Failures also create owner activity records. This is in-app visibility, not proof of an externally delivered alert. Provider bounce/delivery reconciliation for the template-less transactional API still needs implementation/verification. Placement is always separate.

## Evidence

- 23 targeted checks passed for Gmail scoping, inbox intake/deduplication, reminder scheduling and customer-link safety.
- 37 additional targeted checks passed for API permissions, Sender limits/guards, existing reminder/email reply paths and connected Preview preservation.
- These are automated checks, not live Inbox acceptance or scheduled delivery.
- Existing live campaign evidence remains in sharp-cuts-campaign-acceptance-2026-12-05.md: Yahoo Spam despite SPF, aligned DKIM and DMARC pass.
- Current DNS still advertises one SPF record including Cloudflare and sendersrv.com, and DMARC p=none. No DNS was changed. Authentication failure is not established as the Spam cause.
- Official Sender documentation distinguishes delivered (recipient server acceptance) from Inbox placement, and lists transactional logs separately from campaign reports. Free-plan webhooks are unavailable; no upgrade was attempted.

## Outstanding live acceptance

1. Owner completes Google security setup; add only the shop mailbox as an OAuth tester and complete read-only consent. Browser confirmation required at access-grant time.
2. Activate the bounded test; send real written owner questions through the campaign reply address, fresh shop enquiry and relevant appointment reply. Inspect model result and actual Sender receipt, then received mailbox placement. Do not count Codex-written replies as Nova processing.
3. Diagnose remaining Spam placement from provider/mailbox evidence; test Yahoo, authorised Gmail and Outlook without allowlisting. Preserve original creative/audience.
4. Test actual campaign unsubscribe on a test contact only; transactional preview URLs do not prove campaign unsubscribe.
5. Validate future appointment link lifetime and complete timed reminder/revision/cancellation live acceptance without touching existing customer bookings.
6. Complete per-message delivery/bounce reconciliation and prove owner alert/recovery. Do not represent the current monitoring page as complete end-to-end monitoring.
