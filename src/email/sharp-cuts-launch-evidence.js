// Dated mailbox observations by Codex, distinct from provider status.
export const SHARP_CUTS_LAUNCH_EVIDENCE=Object.freeze({
  "checkedAt": "2026-12-18T16:00:56Z",
  "campaignId": "J6P5lD",
  "method": "18 December: Nova submitted the second, bounded campaign copy G6wX8y from its normal signed-in controls at 15:57:53.228 GMT. Sender accepted at 15:57:54.254 in 1,026 ms. Only Yahoo and Outlook were included; Gmail remained unsubscribed. The same Sharp Cuts creative and campaign delivery path were used, with the duplicate editor footer removed and Sender’s mandatory footer retained. No local worker was used. Earlier copy 2kGJ3z and its receipt remain recorded.",
  "placements": [
    {
      "provider": "Yahoo",
      "result": "Spam — failed again",
      "observedAt": "2026-12-18T15:57:00Z",
      "note": "Latest copy G6wX8y is in its original Spam folder, untouched. Message Date 15:57:55 GMT; ID <G6wX8y-qZWZKyy-eQPJg@sendersrv.com>. No allowlisting or spam feedback. The earlier 14:28 campaign and 14:31 automated shop reply also originally arrived in Spam."
    },
    {
      "provider": "Gmail",
      "result": "Inbox · Promotions — earlier round",
      "observedAt": "2026-12-18T14:28:00Z",
      "note": "Copy 2kGJ3z: mailbox API confirmed INBOX and CATEGORY_PROMOTIONS. No second test was sent: the real test unsubscribe at 14:31:50 is preserved and was rechecked globally in Sender. The footer-repaired version has not been tested in this unsubscribed mailbox."
    },
    {
      "provider": "Outlook",
      "result": "Junk — failed",
      "observedAt": "2026-12-18T15:57:00Z",
      "note": "Latest copy G6wX8y is in Junk. Message Date 15:57:55 GMT; ID <G6wX8y-0LkZ0XX-3wWUWE@sendersrv.com>. Microsoft header SCL=5. The earlier December 18 copy was also found in Junk at 14:28; it was not missing."
    }
  ],
  "authentication": "Both new Yahoo and Outlook messages pass SPF, aligned Sharp Cuts DKIM and DMARC on IP 185.3.229.151. The earlier Gmail message also passed. From is Sharp Cuts <info@sharpcuts.uk>; reply targets info@sharpcuts.uk. The received email is Sharp Cuts branded and contains exactly one Powered by Sender footer. No confirmed authentication defect explains the filtering.",
  "support": "Sender’s previously reported IP-pool change is corroborated by the new IP versus the earlier 185.3.229.130. The controlled footer repair did not improve Yahoo or Outlook placement. The exact provider filtering cause remains unknown. No Sender support contact or further unchanged test is being made.",
  "links": "Received Gmail Book now opened the Sharp Cuts Fresha page directly; Book through WhatsApp opened +44 1582 510565 without sending a message. Its real unsubscribe completed without CAPTCHA at 14:31:50 and remains in force. The latest Outlook copy’s Book now and Book through WhatsApp buttons were clicked after Outlook’s Junk Email Security warning: they opened the correct Sharp Cuts Fresha page and the shop’s connected WhatsApp enquiry without booking or sending. This proves the destinations work after the Junk warning, not normal Inbox usability. Yahoo’s usable buttons outside Spam remain unproven. No unsubscribe or spam-feedback action was submitted in the second round.",
  "launch": "Held: the latest Yahoo test is Spam and Outlook is Junk. Current Fresha consent and booking exclusions still need reconciliation. J6P5lD remains DRAFT, 1,240 selected, zero customer submissions and no schedule. No customer launch is approved.",
  "audience": "Sender inventory at 16:00:56 GMT: 1,240 active selected addresses, zero provider-restricted group records — Gmail 516, Yahoo 38, Microsoft/Outlook 472, other 214. This refresh checks Sender status only. The Fresha consent/blocked/upcoming-booking reconciliation is dated 20 November and is not fresh launch eligibility.",
  "cost": "Recorded Sender Free Forever plan: US$0 additional email charge for the 1,240-address shortlist within the recorded allowance. Billing was read at 14:27 GMT, before today’s test messages and automated reply. Recheck usage and eligibility before any launch; no purchase or schedule was made.",
  "timing": "No send time is approved or scheduled. Choose a future UK send time only after placement, current eligibility and final owner approval pass.",
  "testLimit": "Codex inspected the mailboxes and links manually and clicked Nova’s authorised test controls. Nova/cloud submitted G6wX8y and previously processed the labelled campaign reply in 18.7 seconds; that answer arrived in Yahoo Spam. During later inspection Codex accidentally archived the earlier 14:28 Yahoo campaign. Its original Spam placement had already been recorded; it is not evidence of Inbox placement. The latest 15:57 Yahoo test remains in Spam, untouched. No message was marked Not spam or allowlisted. These owner tests do not establish universal placement."
});

export function mailboxProviderCounts(records){
 const counts={Gmail:0,Yahoo:0,'Microsoft / Outlook':0,Other:0};
 for(const row of records){const domain=String(row.email||'').trim().toLowerCase().split('@')[1]||'';
  const provider=/^(gmail|googlemail)\.com$/.test(domain)?'Gmail':/^(yahoo\.(com|co\.uk)|ymail\.com|rocketmail\.com)$/.test(domain)?'Yahoo':/^(outlook\.com|hotmail\.(com|co\.uk)|live\.(com|co\.uk)|msn\.com)$/.test(domain)?'Microsoft / Outlook':'Other';
  counts[provider]++;
 }
 return counts;
}
