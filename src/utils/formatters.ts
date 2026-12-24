export function formatDate(dateString?: string): string {
  if (!dateString) return '—';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateString;
  }
}

export function formatDateTime(dateString?: string): string {
  if (!dateString) return '—';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateString;
  }
}

export function formatTime(timeStr?: string): string {
  if (!timeStr) return '';
  return timeStr;
}

export function formatCurrency(amount: number): string {
  if (amount === 0) return 'Free';
  return `₹${amount.toLocaleString('en-IN')}`;
}

/** NOT_CHECKED_IN reads as "Not checked in". */
export function sentenceCase(status: string): string {
  const words = status.replace(/_/g, ' ').toLowerCase().replace(/\bre (?=ent)/, 're-').replace(/\bqr\b/, 'QR');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function getStatusColor(status: string): { bg: string; text: string; border: string } {
  const good = { bg: 'bg-good-soft', text: 'text-good', border: 'border-transparent' };
  const warn = { bg: 'bg-warn-soft', text: 'text-warn', border: 'border-transparent' };
  const bad = { bg: 'bg-bad-soft', text: 'text-bad', border: 'border-transparent' };
  const info = { bg: 'bg-brand-soft', text: 'text-brand-deep', border: 'border-transparent' };
  const plain = { bg: 'bg-tint', text: 'text-ink', border: 'border-transparent' };
  switch (status) {
    case 'PUBLISHED':
    case 'APPROVED':
    case 'CHECKED_IN':
    case 'RE_ENTERED':
    case 'VALID':
    case 'PAID':
    case 'PRESENT':
    case 'REGISTRATION_OPEN':
      return good;
    case 'PENDING':
    case 'DUE':
    case 'SUBMITTED':
    case 'REFUND_DUE':
    case 'WAITLISTED':
    case 'ONGOING':
      return warn;
    case 'CHECKED_OUT':
    case 'COMPLETED':
      return info;
    case 'REJECTED':
    case 'CANCELLED':
    case 'REVOKED':
    case 'ABSENT':
      return bad;
    default:
      return plain;
  }
}
