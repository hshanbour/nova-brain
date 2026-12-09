# Owner-only cloud email intake — 9 December 2026

Owner approved a Cloudflare Email Worker in the existing Free account. The existing `info@sharpcuts.uk` destination remains `sharpcuts.luton@gmail.com`; forward first, then copy only authenticated Yahoo/Outlook owner test messages to Nova. No Google OAuth changes, MX edits, customer automation or audience campaign activation.

Worker: `nova-sharp-cuts-owner-email`, account `93893784216e7e5049abbb933ce75281`. No HTTP route, workers.dev URL, preview URL or message logging. PostalMime parses MIME; only the receiver's first Authentication-Results field can authenticate the sender. Ambiguous authentication fails closed. Signed webhook uses five-minute freshness, finite size, sender allowlist and durable Message-ID deduplication. Key is unique to email intake, not an account session or private-workspace credential. Preview binding is restricted to `codex/combined-nova-preview-d5b5-c5bd`.

Booking remains additionally gated by the existing verified owner customer grant, notification safety, live availability preparation, exact offer token and a subsequent affirmative reply. Repeated or uncertain sends are not automatically retried. Calendar completion requires provider read-back and matching customer/appointment reference. Pending turns resume through the existing cloud poller; an interrupted Sender submission is flagged for reconciliation.

Rollback: restore only the existing Cloudflare info address action to direct forwarding to `sharpcuts.luton@gmail.com`. Pause the owner email test in Nova. Retain receipts and all prior records. Worker and Preview key can remain unused pending review; no data deletion is required.

Automated evidence: signed intake, spoof/replay rejection, exact-offer binding, synthetic executor lifecycle with same appointment, reminder rescheduling/cancellation, uncertain-send fencing and recovery. These are not proof of live booking or inbox placement. Live deployment/intake/lifecycle evidence must be recorded separately.
