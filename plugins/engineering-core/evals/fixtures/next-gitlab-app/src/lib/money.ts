import { format } from 'date-fns';

/** Formats an integer number of cents as a currency string. */
export function formatCents(cents: number, currency = 'EUR'): string {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 100);
}

/** Formats an ISO date for invoice headers. */
export function formatDue(isoDate: string): string {
  return format(new Date(isoDate), 'd MMM yyyy');
}
