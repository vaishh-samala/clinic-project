import { db } from '../db/database.js';
import { getDoctorAvailableSlots } from './appointmentService.js';
import { addDays, localDateString } from '../utils/dates.js';

/**
 * Matches a patient's concern to the right kind of doctor, and finds doctors with open times.
 * Used by the chat assistant (recommendations) and by the redirect step when a doctor declines.
 */

interface SpecialtyRule {
  /** Display name used in replies. */
  label: string;
  /** Word prefixes that identify this specialty in a doctor's specialty text (e.g. "Cardiologist"). */
  stems: string[];
  /** Words and phrases in a patient's message that point to this specialty. */
  keywords: string[];
}

export const GENERAL = 'General Physician';

const RULES: SpecialtyRule[] = [
  {
    label: 'Cardiologist',
    stems: ['cardio', 'heart'],
    keywords: ['palpitation', 'heart', 'blood pressure', 'bp', 'hypertension', 'cholesterol', 'breathless', 'shortness of breath', 'chest tightness', 'irregular heartbeat'],
  },
  {
    label: 'Dermatologist',
    stems: ['derma', 'skin'],
    keywords: ['skin', 'rash', 'itch', 'acne', 'pimple', 'eczema', 'psoriasis', 'hair fall', 'hair loss', 'dandruff', 'mole', 'hives', 'pigmentation', 'nail'],
  },
  {
    label: 'Orthopedist',
    stems: ['ortho', 'bone', 'spine'],
    keywords: ['back pain', 'backache', 'knee', 'joint', 'bone', 'fracture', 'sprain', 'shoulder', 'neck pain', 'arthritis', 'ankle', 'wrist', 'hip', 'spine', 'muscle pain', 'sports injury'],
  },
  {
    label: 'Pediatrician',
    stems: ['pediat', 'paediat', 'child'],
    keywords: ['child', 'baby', 'kid', 'infant', 'toddler', 'my son', 'my daughter', 'newborn', 'vaccination', 'vaccine'],
  },
  {
    label: 'ENT Specialist',
    stems: ['ent', 'otolaryng', 'ear'],
    keywords: ['ear', 'nose', 'throat', 'sinus', 'tonsil', 'hearing', 'sore throat', 'nasal', 'blocked nose', 'snoring', 'voice'],
  },
  {
    label: 'Gynecologist',
    stems: ['gyn', 'gyna', 'obstet'],
    keywords: ['period', 'pregnan', 'menstrua', 'pcos', 'pcod', 'pelvic', 'white discharge', 'fertility'],
  },
  {
    label: 'Neurologist',
    stems: ['neuro'],
    keywords: ['migraine', 'seizure', 'fits', 'numbness', 'tingling', 'dizziness', 'vertigo', 'memory loss', 'tremor'],
  },
  {
    label: 'Eye Specialist',
    stems: ['ophthal', 'eye'],
    keywords: ['eye', 'vision', 'blurry', 'blurred', 'squint', 'red eye', 'watery eyes'],
  },
  {
    label: GENERAL,
    stems: ['general', 'family', 'internal', 'physician', 'gp'],
    keywords: ['fever', 'cold', 'cough', 'flu', 'headache', 'fatigue', 'tired', 'weakness', 'body pain', 'vomit', 'diarrh', 'loose motion', 'stomach', 'acidity', 'infection', 'diabetes', 'sugar', 'thyroid', 'check-up', 'checkup', 'health check'],
  },
];

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
}

/** Does a doctor's specialty text (free text set by the admin) belong to this specialty label? */
export function specialtyMatches(doctorSpecialty: string, label: string): boolean {
  const rule = RULES.find((r) => r.label === label);
  if (!rule) return doctorSpecialty.toLowerCase() === label.toLowerCase();
  return words(doctorSpecialty).some((w) => rule.stems.some((s) => (s.length <= 3 ? w === s : w.startsWith(s))));
}

/** The specialty label that a doctor's free-text specialty belongs to, if any. */
export function specialtyOf(doctorSpecialty: string): string | null {
  // Check specific specialties before the general one ("Internal medicine & cardiology" → Cardiologist).
  return RULES.find((r) => specialtyMatches(doctorSpecialty, r.label))?.label ?? null;
}

/** Specialties that fit a patient's description, best match first. Empty if nothing matched. */
export function inferSpecialties(text: string): string[] {
  const t = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `;
  const scores = RULES.map((r) => ({
    label: r.label,
    score: r.keywords.reduce((n, k) => {
      // Short keywords must be whole words ("ear" should not match "year").
      const hit = k.length <= 4 ? new RegExp(`\\b${k}\\b`).test(t) : t.includes(k);
      return n + (hit ? 1 : 0);
    }, 0),
  })).filter((s) => s.score > 0);
  scores.sort((a, b) => b.score - a.score);
  return scores.map((s) => s.label);
}

export interface ActiveDoctor {
  doctor_id: string;
  name: string;
  specialty: string;
  qualification: string;
  experience_years: number;
  consultation_fee: number;
}

export function activeDoctors(): ActiveDoctor[] {
  return db
    .prepare(
      `SELECT d.doctor_id, d.name, d.specialty, d.qualification, d.experience_years, d.consultation_fee
       FROM doctor_profiles d JOIN users u ON u.id = d.user_id
       WHERE d.is_active = 1 AND u.status = 'active'
       ORDER BY d.experience_years DESC, d.name`
    )
    .all() as ActiveDoctor[];
}

/** The first day (from `fromDate`, within `days`) on which the doctor has open times, with those times. */
export function nextOpenDay(doctorId: string, fromDate = localDateString(), days = 14): { date: string; times: string[] } | null {
  const start = fromDate < localDateString() ? localDateString() : fromDate;
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    const times = getDoctorAvailableSlots(doctorId, date)
      .filter((s) => s.isAvailable)
      .map((s) => s.time);
    if (times.length) return { date, times };
  }
  return null;
}

export interface DoctorSuggestion {
  doctorId: string;
  name: string;
  specialty: string;
  qualification: string;
  experienceYears: number;
  fee: number;
  date: string | null;
  times: string[];
}

function toSuggestion(d: ActiveDoctor, open: { date: string; times: string[] } | null): DoctorSuggestion {
  return {
    doctorId: d.doctor_id,
    name: d.name,
    specialty: d.specialty,
    qualification: d.qualification,
    experienceYears: d.experience_years,
    fee: d.consultation_fee,
    date: open?.date ?? null,
    times: open ? open.times.slice(0, 6) : [],
  };
}

/**
 * Recommends doctors for a concern: the best-fitting specialty first, then a General Physician
 * as a sensible first stop. Doctors with open times come before fully booked ones.
 */
export function recommendDoctors(
  concern: string,
  opts: { limit?: number; excludeDoctorIds?: string[] } = {}
): { specialties: string[]; doctors: DoctorSuggestion[] } {
  const limit = opts.limit ?? 3;
  const exclude = new Set(opts.excludeDoctorIds || []);
  const doctors = activeDoctors().filter((d) => !exclude.has(d.doctor_id));
  const inferred = inferSpecialties(concern);
  const order = [...inferred.filter((s) => s !== GENERAL).slice(0, 2), GENERAL];

  const picked: ActiveDoctor[] = [];
  for (const label of order) {
    for (const d of doctors) if (specialtyMatches(d.specialty, label) && !picked.includes(d)) picked.push(d);
  }
  // No match at all (e.g. no General Physician on staff): fall back to everyone.
  if (picked.length === 0) picked.push(...doctors);

  const withSlots = picked.map((d) => toSuggestion(d, nextOpenDay(d.doctor_id)));
  // Keep the specialty order, but put doctors without open times last.
  const ranked = [...withSlots.filter((s) => s.date), ...withSlots.filter((s) => !s.date)];
  return { specialties: inferred, doctors: ranked.slice(0, limit) };
}

/** All doctors with their next open day, for "which doctors are available?" questions. */
export function allDoctorsWithOpenings(limit = 8): DoctorSuggestion[] {
  return activeDoctors()
    .slice(0, limit)
    .map((d) => toSuggestion(d, nextOpenDay(d.doctor_id)));
}

/**
 * When a doctor declines a request, choose who should get it instead.
 * Preference: same specialty, then the specialty the visit reason points to, then a General Physician.
 * Within that, the same date and time if free, otherwise the earliest open time from the original date.
 */
export function findRedirectTarget(params: {
  declinedSpecialty: string;
  reason: string | null;
  date: string;
  time: string;
  excludeDoctorIds: string[];
}): { doctor: ActiveDoctor; date: string; time: string } | null {
  const exclude = new Set(params.excludeDoctorIds);
  const doctors = activeDoctors().filter((d) => !exclude.has(d.doctor_id));
  const own = specialtyOf(params.declinedSpecialty);
  const groups = [own, ...inferSpecialties(params.reason || ''), GENERAL].filter((g, i, a): g is string => !!g && a.indexOf(g) === i);

  const seen = new Set<string>();
  for (const label of groups) {
    const candidates = doctors.filter((d) => !seen.has(d.doctor_id) && specialtyMatches(d.specialty, label));
    // Exact specialty text as a fallback for specialties the rules don't know.
    if (label === own) candidates.push(...doctors.filter((d) => !seen.has(d.doctor_id) && !candidates.includes(d) && d.specialty.toLowerCase() === params.declinedSpecialty.toLowerCase()));
    candidates.forEach((d) => seen.add(d.doctor_id));

    let best: { doctor: ActiveDoctor; date: string; time: string } | null = null;
    for (const d of candidates) {
      const sameTime = params.date >= localDateString()
        ? getDoctorAvailableSlots(d.doctor_id, params.date).find((s) => s.time === params.time && s.isAvailable)
        : undefined;
      if (sameTime) return { doctor: d, date: params.date, time: params.time };
      const open = nextOpenDay(d.doctor_id, params.date);
      if (!open) continue;
      // Prefer the time closest to what the patient asked for on that day.
      const target = Number(params.time.replace(':', ''));
      const time = [...open.times].sort((a, b) => Math.abs(Number(a.replace(':', '')) - target) - Math.abs(Number(b.replace(':', '')) - target))[0];
      if (!best || open.date < best.date) best = { doctor: d, date: open.date, time };
    }
    if (best) return best;
  }
  return null;
}
