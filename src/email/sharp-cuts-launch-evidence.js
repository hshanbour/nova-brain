// Dated manual mailbox observations, not provider delivery receipts or live probes.
// No recipient list, mailbox credential or unsubscribe capability is stored here.
export const SHARP_CUTS_LAUNCH_EVIDENCE=Object.freeze({
 checkedAt:'2026-12-18T12:00:00Z',campaignId:'J6P5lD',method:'Latest reconciled test: Nova initiated real campaign copy 31jLLn on 9 December at 13:04 GMT, exactly three authorised owner inboxes. Sender accepted in 833 ms and reports 3 delivered; mailbox observations below are separate.',
 placements:[
  {provider:'Yahoo',result:'Spam',observedAt:'2026-12-09T13:04:00Z',note:'Actual campaign copy received; Yahoo disabled links. Not moved or allowlisted.'},
  {provider:'Gmail',result:'Inbox · Promotions',observedAt:'2026-12-09T13:04:15Z',note:'Actual campaign copy received. Promotions is an Inbox category, not Spam.'},
  {provider:'Outlook',result:'Not found',observedAt:'2026-12-09T14:31:00Z',note:'All-folder and Junk checks found no matching campaign copy. Provider delivery alone does not establish placement.'}
 ],
 authentication:'Received Yahoo and Gmail messages passed SPF, DKIM and aligned DMARC. No confirmed DNS defect; the filtering cause remains unproven.',
 support:'Sender replied on 9 December at 15:33 GMT that the account was moved to a different IP pool, after these tests. Support thread rechecked on 18 December: no newer reply visible. Fresh final-creative placement is still unverified. Account recovery and tracked-link CAPTCHA follow-up drafted, not sent.',
 links:'Earlier native-test direct Fresha and WhatsApp destinations opened correctly. In the later real campaign copy, the received tracked booking CTA and recipient-specific unsubscribe link both displayed a Sender CAPTCHA. No challenge completed or unsubscribe performed. Customer link acceptance remains incomplete.',
 launch:'Held: Yahoo Spam, Outlook unresolved, recipient-specific unsubscribe still unverified, current Fresha consent/exclusions require reconciliation. No Gmail-only substitution.',
 timing:'Proposed review target: 18 December, 17:00 Europe/London, only if final placement, received links, refreshed eligibility and cost pass before owner approval. Missed approval means hold, not automatic sending.',
 testLimit:'These are dated observations, not fresh December 18 results. Three owner inboxes cannot establish universal Inbox placement. No test unsubscribe or post-pool-change acceptance is claimed.'
});

export function mailboxProviderCounts(records){
 const counts={Gmail:0,Yahoo:0,'Microsoft / Outlook':0,Other:0};
 for(const row of records){const domain=String(row.email||'').trim().toLowerCase().split('@')[1]||'';
  const provider=/^(gmail|googlemail)\.com$/.test(domain)?'Gmail':/^(yahoo\.(com|co\.uk)|ymail\.com|rocketmail\.com)$/.test(domain)?'Yahoo':/^(outlook\.com|hotmail\.(com|co\.uk)|live\.(com|co\.uk)|msn\.com)$/.test(domain)?'Microsoft / Outlook':'Other';
  counts[provider]++;
 }
 return counts;
}
