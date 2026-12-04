import {createHash} from 'node:crypto';

export const bookingError = code => Object.assign(Error(code), {code, statusCode:409});
export const bookingHash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const bookingPrincipal = p => {
  if (p?.kind === 'owner_preview') return 'owner_preview';
  if (p?.kind === 'whatsapp' && p.channelVerified === true && /^[a-f0-9]{64}$/.test(p.contactId || '')) return 'whatsapp:' + p.contactId;
  throw bookingError('verified_booking_channel_required');
};

// Calendar labels are London local time. Never silently treat British Summer
// Time as UTC, nor accept an ambiguous/nonexistent daylight-saving time.
export function londonSlot(date, label) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) throw bookingError('invalid_booking_date');
  const match = /^(\d{1,2}):([0-5]\d) (am|pm)$/.exec(label || '');
  if (!match || +match[1] < 1 || +match[1] > 12) throw bookingError('invalid_booking_time');
  const local = `${date}T${String(+match[1] % 12 + (match[3] === 'pm' ? 12 : 0)).padStart(2,'0')}:${match[2]}:00Z`;
  const candidates = [0, 3600000].map(offset => new Date(Date.parse(local) - offset));
  const fmt = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London', year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const matches = candidates.filter(d => {
    if (!Number.isFinite(d.getTime())) return false;
    const parts = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type,x.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z` === local;
  });
  if (matches.length !== 1) throw bookingError('ambiguous_or_invalid_london_time');
  return matches[0].toISOString();
}

export function exactBookingDetails(input, catalogue, clock = Date.now) {
  const service = catalogue?.services.find(s => s.name === input.service);
  if (!service || !Number.isInteger(service.durationMinutes) || service.durationMinutes < 1 || service.durationMinutes > 240 || !catalogue.staff.includes(input.barber)) throw bookingError('live_service_and_barber_required');
  const start = londonSlot(input.date, input.time);
  if (Date.parse(start) < clock() + 5 * 60000 || Date.parse(start) > clock() + 90 * 86400000) throw bookingError('future_slot_required');
  return {date:input.date, time:input.time, service:service.name, barber:input.barber, durationMinutes:service.durationMinutes, ...(Number.isFinite(service.priceGbp)?{priceGbp:service.priceGbp,priceFrom:service.priceFrom===true}:{}), start, end:new Date(Date.parse(start) + service.durationMinutes * 60000).toISOString(), locationId:'139805'};
}

export function assertSameBooking(expected, actual) {
  for (const key of ['appointmentId','date','time','service','barber','durationMinutes','customerRef']) {
    if ((expected[key] || null) !== (actual[key] || null)) throw bookingError('booking_changed_or_customer_mismatch');
  }
  if (actual.cancelled) throw bookingError('booking_not_active');
}
