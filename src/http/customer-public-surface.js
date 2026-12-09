// This public alias must never serve the private console or its API. Reminder
// writes still require an expiring appointment capability and explicit POST.
export const CUSTOMER_PUBLIC_HOST = 'scnovawa.vercel.app';
export const CUSTOMER_PUBLIC_ORIGIN = 'https://' + CUSTOMER_PUBLIC_HOST;
export function publicCustomerRouteAllowed(path, method) {
  if (path === '/wa') return ['GET', 'POST'].includes(method);
  if (path === '/api/customer/sharp-cuts/reminder') return method === 'POST';
  if (path === '/api/customer/sharp-cuts/email-inbound') return method === 'POST';
  return ['GET', 'HEAD'].includes(method) && [
    '/customer-reminder.html', '/assets/customer-reminder.js',
    '/assets/customer-reminder.css',
  ].includes(path);
}
