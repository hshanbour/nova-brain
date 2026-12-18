// Customer status is deliberately separate from operator diagnostics. Never
// interpolate provider errors, job IDs, stack traces or retry decisions here.
// An uncertain write must not be described as either success or no change.
export function unconfirmedBookingMessage(action='create') {
  if(action==='cancel')return 'Sorry, your cancellation is not confirmed yet. Please wait for confirmation.';
  if(action==='reschedule')return 'Sorry, your appointment change is not confirmed yet. Please wait for confirmation of your appointment time.';
  return 'Sorry, I haven’t been able to confirm your booking yet. Please wait for confirmation before coming in.';
}
