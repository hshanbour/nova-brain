// Review-only copy and dates. This module has no scheduler or send capability.
import {renderSharpCutsWelcome} from './sharp-cuts-welcome-creative.js';
export function seasonalCampaignPlan(base){
 const drafts=[
  {id:'christmas-2026',title:'Christmas visit',proposedAt:'2026-12-22T10:00:00Z',
   subject:'A fresh look for the festive season — Sharp Cuts',
   preheader:'Choose your service and barber, and see the latest available times.',
   headline:'A fresh look for the festive season.',
   emailBody:'Planning your next visit this festive season?\n\nChoose your service and preferred barber on our live booking page to see the available times. If you have a question, you can also contact the Sharp Cuts team through WhatsApp.\n\nWishing you a wonderful festive season,\nThe Sharp Cuts team',
   audience:'Only refreshed, eligible customers who have not received Welcome Back or another marketing email in the previous 14 days. If Welcome Back reaches the eligible audience on 18 December, skip this Christmas send for those recipients.'},
  {id:'new-year-2027',title:'New Year visit',proposedAt:'2027-01-05T10:00:00Z',
   subject:'Start the new year with a fresh look — Sharp Cuts',
   preheader:'Book your next visit with the Sharp Cuts team in Luton.',
   headline:'New year. Your next fresh look.',
   emailBody:'Happy New Year from Sharp Cuts.\n\nWhen you’re ready for your next haircut or beard refresh, choose your service and preferred barber on our booking page. It shows the latest available times, so you can find a visit that suits you.\n\nWe look forward to seeing you,\nThe Sharp Cuts team',
   audience:'Refresh consent, blocked customers, future appointments and Sender suppressions. Exclude any recipient contacted by a marketing campaign in the previous 14 days.'}
 ].map(d=>({...d,state:'draft_only',channel:'email',html:renderSharpCutsWelcome({...base,...d},base.bookingUrl)}));
 return{timezone:'Europe/London',enabled:false,drafts,
  existingRule:'The inspected Nova retention classifier uses exclusive 30–44, 45–59, 60–89 and 90+ inactive-day bands, excludes future bookings and applies consent/suppression gates. It prepares owner-review recommendations. Its demonstration uses synthetic records; it is not evidence of an active 30/90-day email schedule.',
  globalSchedule:'No deployed Nova component named Global Schedule was found. The provider’s actual 30-day and 90-day entries still need read-only verification; they have not been changed or replaced.',
  overlapRule:'Proposed: at most one marketing email per address in any rolling 14 days across seasonal and retention campaigns. Use the highest eligible inactivity band only; a seasonal send consumes that window. Re-evaluate consent, bookings and suppressions before a deferred retention email. Transactional appointment reminders are separate.',
  availability:'The public Fresha listing shows regular opening hours, not confirmed Christmas/New Year capacity or holiday hours. Drafts promise no opening dates, appointment slots or discounts. Live holiday availability must be checked before approval.',
  launch:'Dates are proposals only. Nothing is scheduled in Nova or Sender. Existing automation remains unchanged.'};
}
