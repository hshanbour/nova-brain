// Dated manual mailbox observations, not provider delivery receipts or live probes.
// No recipient list, mailbox credential or unsubscribe capability is stored here.
export const SHARP_CUTS_LAUNCH_EVIDENCE=Object.freeze({
 checkedAt:'2026-12-09T11:32:00Z',campaignId:'J6P5lD',method:'Sender native Send test email; Codex-operated owner-only tests, not an autonomous Nova run',
 placements:[
  {provider:'Yahoo',result:'Spam',observedAt:'2026-12-09T11:07:47Z',note:'Received; Yahoo disabled images/links. Not moved or allowlisted.'},
  {provider:'Gmail',result:'Inbox · Promotions',observedAt:'2026-12-09T11:08:10Z',note:'Promotions is an Inbox category, not Spam.'},
  {provider:'Outlook',result:'Not found',observedAt:'2026-12-09T11:32:00Z',note:'All-folder search still found no matching test. SMTP outcome requested; no resend.'}
 ],
 authentication:'Received Yahoo and Gmail messages passed SPF, DKIM and aligned DMARC. No confirmed DNS defect; the filtering cause remains unproven.',
 support:'Delivery trace sent to Sender in the existing support thread at 11:32 GMT on 9 December. Requested Outlook SMTP outcome, Yahoo filtering investigation and native-test versus campaign differences.',
 links:'Received Gmail test: Fresha team page and shop WhatsApp enquiry landing page opened correctly. No booking or WhatsApp message made. Native unsubscribe_preview is not proof of a real unsubscribe.',
 launch:'Held: Yahoo Spam, Outlook unresolved, recipient-specific unsubscribe still unverified, current Fresha consent/exclusions require reconciliation. No Gmail-only substitution.',
 timing:'No send time proposed until placement and current audience checks pass. No schedule or launch approval exists.',
 testLimit:'Native tests do not prove recipient-specific unsubscribe, campaign tracking, bulk delivery or universal Inbox placement.'
});

export function mailboxProviderCounts(records){
 const counts={Gmail:0,Yahoo:0,'Microsoft / Outlook':0,Other:0};
 for(const row of records){const domain=String(row.email||'').trim().toLowerCase().split('@')[1]||'';
  const provider=/^(gmail|googlemail)\.com$/.test(domain)?'Gmail':/^(yahoo\.(com|co\.uk)|ymail\.com|rocketmail\.com)$/.test(domain)?'Yahoo':/^(outlook\.com|hotmail\.(com|co\.uk)|live\.(com|co\.uk)|msn\.com)$/.test(domain)?'Microsoft / Outlook':'Other';
  counts[provider]++;
 }
 return counts;
}
