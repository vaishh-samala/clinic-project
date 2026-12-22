import type { AppointmentStatus, Role } from '../api/client';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Local calendar date as YYYY-MM-DD. */
export function toDateString(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const today = () => toDateString();

export function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

/** "14:20" → "2:20 PM" */
export function formatTime(t: string | null | undefined): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** "2026-12-21" → "Mon, 21 Dec" (adds the year if it isn't this year). */
export function formatDate(d: string | null | undefined, opts: { long?: boolean } = {}): string {
  if (!d) return '';
  const date = new Date(d.length === 10 ? d + 'T00:00:00' : d);
  if (isNaN(date.getTime())) return d;
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    weekday: opts.long ? 'long' : 'short',
    day: 'numeric',
    month: opts.long ? 'long' : 'short',
    year: sameYear && !opts.long ? undefined : 'numeric',
  });
}

export function relativeDay(d: string): string {
  if (d === today()) return 'Today';
  if (d === addDays(today(), 1)) return 'Tomorrow';
  if (d === addDays(today(), -1)) return 'Yesterday';
  return formatDate(d);
}

/** "today", "tomorrow" or "Mon, 21 Dec", for use inside a sentence. */
export function relativeDayInline(d: string): string {
  const r = relativeDay(d);
  return r === 'Today' || r === 'Tomorrow' || r === 'Yesterday' ? r.toLowerCase() : r;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${formatDate(toDateString(d))}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export function age(dob: string | null | undefined): number | null {
  if (!dob) return null;
  const b = new Date(dob + 'T00:00:00');
  if (isNaN(b.getTime())) return null;
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}

export function genderLabel(g: string | null | undefined): string {
  switch (g) {
    case 'male':
      return 'Male';
    case 'female':
      return 'Female';
    case 'other':
      return 'Other';
    default:
      return '';
  }
}

export function patientLine(p: { dob?: string | null; gender?: string | null }): string {
  const a = age(p.dob);
  return [a !== null ? `${a} yrs` : '', genderLabel(p.gender)].filter(Boolean).join(' · ');
}

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  pending: 'Awaiting doctor',
  declined: 'Declined',
  booked: 'Booked',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  in_consultation: 'With doctor',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

export const ROLE_HOME: Record<Role, string> = {
  patient: '/patient',
  receptionist: '/desk',
  doctor: '/doctor',
  admin: '/admin',
};

export const ROLE_LABEL: Record<Role, string> = {
  patient: 'Patient',
  receptionist: 'Front desk',
  doctor: 'Doctor',
  admin: 'Admin',
};

export function isUpcoming(a: { status: AppointmentStatus; appointment_date: string }): boolean {
  return ['pending', 'booked', 'confirmed', 'checked_in', 'in_consultation'].includes(a.status) && a.appointment_date >= today();
}

export function parseMeds(json: string | null | undefined) {
  if (!json) return [];
  try {
    return JSON.parse(json) as Array<{ name: string; dosage: string; frequency: string; duration: string; instructions?: string }>;
  } catch {
    return [];
  }
}
