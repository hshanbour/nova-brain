// Dated mailbox observations by Codex, distinct from provider status.
export const SHARP_CUTS_LAUNCH_EVIDENCE=Object.freeze({
  "checkedAt": "2026-12-18T14:38:00Z",
  "campaignId": "J6P5lD",
  "method": "18 December: Nova prepared real-route owner copy 2kGJ3z from J6P5lD and submitted it through the signed-in email controls at 14:27:57 GMT. Sender accepted in 1,035 ms. No local worker was used. Stored Nova receipts and Sender records corroborate this; the Vercel log connector returned no entries for that window.",
  "placements": [
    {
      "provider": "Yahoo",
      "result": "Spam — failed",
      "observedAt": "2026-12-18T14:28:01Z",
      "note": "Exact new campaign and subsequent automated shop reply arrived in Spam. Original placement preserved; no allowlisting. Yahoo disables the buttons."
    },
    {
      "provider": "Gmail",
      "result": "Inbox · Promotions",
      "observedAt": "2026-12-18T14:28:00Z",
      "note": "Mailbox API confirmed INBOX and CATEGORY_PROMOTIONS. New message read directly; Promotions is not Spam."
    },
    {
      "provider": "Outlook",
      "result": "Pending — not found",
      "observedAt": "2026-12-18T14:33:00Z",
      "note": "New copy not found in all-folder search. Sender reports 2 delivered, 3 submitted, no bounce shown. Older copy 31jLLn was found in Inbox with 10 December 21:13 receipt time; this does not prove today’s delivery."
    }
  ],
  "authentication": "New Yahoo and Gmail messages pass SPF, aligned Sharp Cuts DKIM and DMARC. Actual sending IP 185.3.229.151 differs from the earlier 185.3.229.130. From is Sharp Cuts <info@sharpcuts.uk>; no explicit Reply-To header was emitted, and Reply correctly targets info@sharpcuts.uk. No confirmed authentication defect explains Yahoo filtering.",
  "support": "Sender’s previously reported IP-pool change is corroborated by the changed received IP. No support message was sent in this pass. Yahoo’s exact filtering reason and Outlook’s current delay remain unknown.",
  "links": "Received Gmail Book now opened the correct Sharp Cuts Fresha page directly. Book through WhatsApp opened the Sharp Cuts chat at +44 1582 510565, with no message sent. The real unsubscribe link completed without CAPTCHA at 14:31:50; Sender confirms only the Gmail owner test contact unsubscribed. Customer audience unchanged. Yahoo still disables these links in Spam.",
  "launch": "Held: Yahoo placement fails; new Outlook placement unresolved; current Fresha consent/booking exclusions still need reconciliation. J6P5lD remains DRAFT, 1,240 selected, zero submitted, no schedule.",
  "timing": "No send time is approved or scheduled. Choose a future UK send time only after placement, current eligibility and final owner approval pass.",
  "testLimit": "Manual mailbox/link checks by Codex, not automatic folder classification. Codex synced the Sender creative and initiated the authorised test using Nova controls. Nova/cloud submitted the test and autonomously processed the labelled Yahoo reply in 18.7 seconds; its answer was received, also in Spam. Duplicate Sender Free footers were observed; the copy adapter now avoids carrying the exact editor footer into future copies. That footer repair has not been retested live. Three test inboxes do not establish universal placement."
});

export function mailboxProviderCounts(records){
 const counts={Gmail:0,Yahoo:0,'Microsoft / Outlook':0,Other:0};
 for(const row of records){const domain=String(row.email||'').trim().toLowerCase().split('@')[1]||'';
  const provider=/^(gmail|googlemail)\.com$/.test(domain)?'Gmail':/^(yahoo\.(com|co\.uk)|ymail\.com|rocketmail\.com)$/.test(domain)?'Yahoo':/^(outlook\.com|hotmail\.(com|co\.uk)|live\.(com|co\.uk)|msn\.com)$/.test(domain)?'Microsoft / Outlook':'Other';
  counts[provider]++;
 }
 return counts;
}
