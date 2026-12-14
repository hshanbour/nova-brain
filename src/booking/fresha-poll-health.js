// A successful idle poll proves transport recovery, not a successful booking.
// Retain provider-operation failures until a subsequent operation resolves them.
export function errorAfterSuccessfulPoll(previousError, result) {
  if (result?.operation) return result.status === 'blocked' ? 'provider_operation_blocked' : null;
  return previousError === 'connection_check_failed' ? null : previousError;
}
