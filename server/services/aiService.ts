import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { db } from '../db/database.js';
import { AuthUser } from '../middleware/auth.js';
import { bookAppointment, getDoctorAvailableSlots, updateAppointmentStatus } from './appointmentService.js';
import { ageFromDob, localDateString } from '../utils/dates.js';
import { activeDoctors, allDoctorsWithOpenings, DoctorSuggestion, GENERAL, inferSpecialties, recommendDoctors } from './matchingService.js';

// ---------------------------------------------------------------------------
// Client & shared settings
// ---------------------------------------------------------------------------

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';

// Server-side refusal fallback is supported on these models; skip it for others
// so a custom ANTHROPIC_MODEL never causes a 400.
const FALLBACK_MODELS = ['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-1', 'claude-fable-5-2'];
const fallbackParams = FALLBACK_MODELS.includes(MODEL)
  ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
  : {};

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) client = new Anthropic();
  return client;
}

/** Thrown when the assistant can't run (not configured, switched off, or the API is unreachable). */
export class AIUnavailableError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

function hasCredentials(): boolean {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) return true;
  // `ant auth login` stores a profile here; the SDK picks it up automatically.
  const configDir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'anthropic');
  return fs.existsSync(configDir);
}

function aiEnabledInSettings(): boolean {
  const row = db.prepare(`SELECT ai_enabled FROM clinic_settings LIMIT 1`).get() as { ai_enabled: number } | undefined;
  return row ? row.ai_enabled === 1 : true;
}

/**
 * `available`: Claude is set up, so the doctor's note assistant and history summary work.
 * `chat`: the patient assistant works (on Claude, or on the built-in assistant without a key).
 */
export function getAIStatus(): { available: boolean; chat: boolean; mode: 'claude' | 'built-in' | 'off'; reason?: string } {
  if (!aiEnabledInSettings()) return { available: false, chat: false, mode: 'off', reason: 'The AI assistant is turned off in clinic settings.' };
  if (!hasCredentials()) {
    return { available: false, chat: true, mode: 'built-in', reason: 'Claude is not set up yet. Add ANTHROPIC_API_KEY to the .env file for the doctor tools.' };
  }
  return { available: true, chat: true, mode: 'claude' };
}

function assertAvailable() {
  const status = getAIStatus();
  if (!status.available) throw new AIUnavailableError(status.reason!);
}

/** Converts SDK errors into a friendly AIUnavailableError; rethrows anything else. */
function translateError(err: unknown): never {
  if (err instanceof AIUnavailableError) throw err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    throw new AIUnavailableError('The AI assistant could not sign in. Check ANTHROPIC_API_KEY in the .env file.');
  }
  if (err instanceof Anthropic.RateLimitError) {
    throw new AIUnavailableError('The AI assistant is busy right now. Please try again in a minute.', 429);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    throw new AIUnavailableError('Could not reach the AI service. Check the internet connection and try again.');
  }
  if (err instanceof Anthropic.APIError) {
    console.error('[AI] API error', err.status, err.message);
    throw new AIUnavailableError('The AI assistant ran into a problem. Please try again.', 502);
  }
  if (err instanceof Error && /credential|api key|apiKey|authentication/i.test(err.message)) {
    throw new AIUnavailableError('The AI assistant is not set up yet. Add ANTHROPIC_API_KEY to the .env file.');
  }
  throw err;
}

function getClinic(): any {
  return db.prepare(`SELECT * FROM clinic_settings LIMIT 1`).get();
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function todayLine(): string {
  const now = new Date();
  return `Today is ${DAY_NAMES[now.getDay()]}, ${localDateString(now)}. Current local time: ${now
    .toTimeString()
    .slice(0, 5)}.`;
}

// ---------------------------------------------------------------------------
// 1. Patient assistant (chat agent): understands the concern, recommends doctors,
//    sends appointment requests, and reports what doctors answered.
//    Runs on Claude when it is set up; otherwise a built-in assistant handles it.
// ---------------------------------------------------------------------------

export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(4000),
      })
    )
    .min(1)
    .max(40),
});

export type ChatAction = { type: 'requested' | 'cancelled'; appointmentId: string; summary: string };

/** Doctors shown as cards under the reply; the patient taps a time to send a request. */
export interface ChatSuggestions {
  concern: string;
  specialty: string | null;
  doctors: DoctorSuggestion[];
}

export interface ChatResult {
  reply: string;
  actions: ChatAction[];
  suggestions: ChatSuggestions | null;
  mode: 'claude' | 'built-in';
}

const noInput = { type: 'object' as const, properties: {}, required: [] as string[], additionalProperties: false };

const PUBLIC_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'recommend_doctors',
    description:
      "Find the right doctors for the patient's concern. Returns the matching specialty and up to 3 doctors with their next open times. The website shows these doctors as cards under your reply, with buttons the patient can tap to request a time. Call this whenever someone describes symptoms or asks who they should see.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        concern: { type: 'string', description: "The patient's symptoms or concern, in their words (e.g. 'itchy rash on arms for a week')." },
      },
      required: ['concern'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_clinic_info',
    description: 'Get the clinic name, phone, email, address, opening hours and working days.',
    strict: true,
    input_schema: noInput,
  },
  {
    name: 'list_doctors',
    description: 'List all doctors at this clinic with doctor_id, specialty, qualification, experience, fee and the weekdays they see patients.',
    strict: true,
    input_schema: noInput,
  },
  {
    name: 'find_available_slots',
    description: 'Get the open appointment times for one doctor on one date (YYYY-MM-DD).',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        doctor_id: { type: 'string', description: 'Doctor ID such as DOC-001' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
      },
      required: ['doctor_id', 'date'],
      additionalProperties: false,
    },
  },
];

const PATIENT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'list_my_appointments',
    description:
      "List the signed-in patient's upcoming appointments and requests: reference, doctor, date, time, status (pending = waiting for the doctor, confirmed, declined), and whether a declined request was moved to another doctor.",
    strict: true,
    input_schema: noInput,
  },
  {
    name: 'request_appointment',
    description:
      'Send an appointment request to a doctor for the signed-in patient. The doctor then accepts or declines; if they decline, the clinic automatically passes the request to another suitable doctor. Only call this after the patient has clearly confirmed the doctor, date and time.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        doctor_id: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        time: { type: 'string', description: 'HH:mm, exactly as returned by recommend_doctors or find_available_slots' },
        reason: { type: 'string', description: "Short reason for the visit in the patient's words" },
      },
      required: ['doctor_id', 'date', 'time', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'cancel_appointment',
    description: "Cancel one of the signed-in patient's upcoming appointments or requests by reference (e.g. APT-202612-1234). Only after the patient clearly confirms.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: { appointment_ref: { type: 'string' } },
      required: ['appointment_ref'],
      additionalProperties: false,
    },
  },
];

const concernInput = z.object({ concern: z.string().max(1000) });
const slotsInput = z.object({ doctor_id: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const bookInput = z.object({
  doctor_id: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  reason: z.string().max(500),
});
const cancelInput = z.object({ appointment_ref: z.string() });

function clinicInfo() {
  const c = getClinic();
  return {
    name: c.clinic_name as string,
    phone: c.phone as string,
    email: c.email as string,
    address: c.address as string,
    opening_hours: `${c.operating_hours_open}–${c.operating_hours_close}`,
    working_days: (JSON.parse(c.working_days || '[]') as number[]).map((d) => DAY_NAMES[d]),
  };
}

function myAppointments(patientId: string) {
  return db
    .prepare(
      `SELECT a.id, a.appointment_ref, a.appointment_date, a.appointment_time, a.status, a.reason, a.decline_reason,
         d.name AS doctor, d.specialty,
         (SELECT d2.name FROM appointments a2 JOIN doctor_profiles d2 ON d2.doctor_id = a2.doctor_id WHERE a2.id = a.reassigned_to) AS moved_to_doctor,
         (SELECT d2.name FROM appointments a2 JOIN doctor_profiles d2 ON d2.doctor_id = a2.doctor_id WHERE a2.id = a.reassigned_from) AS moved_from_doctor
       FROM appointments a JOIN doctor_profiles d ON d.doctor_id = a.doctor_id
       WHERE a.patient_id = ? AND a.appointment_date >= ? AND a.status IN ('pending','booked','confirmed','checked_in','declined')
       ORDER BY a.appointment_date, a.appointment_time`
    )
    .all(patientId, localDateString()) as any[];
}

function requestAppointment(user: AuthUser, p: z.infer<typeof bookInput>, ip: string | undefined, actions: ChatAction[]) {
  const apt = bookAppointment({
    patientId: user.patientId!,
    doctorId: p.doctor_id,
    appointmentType: 'general_checkup',
    appointmentDate: p.date,
    appointmentTime: p.time,
    bookingSource: 'ai_assistant',
    reason: p.reason,
    actor: user,
    ipAddress: ip,
    initialStatus: 'pending',
  });
  const summary = `${apt.doctor_name} on ${apt.appointment_date} at ${apt.appointment_time}`;
  actions.push({ type: 'requested', appointmentId: apt.id, summary });
  return apt;
}

function runChatTool(
  name: string,
  input: unknown,
  user: AuthUser | undefined,
  ip: string | undefined,
  actions: ChatAction[],
  out: { suggestions: ChatSuggestions | null }
): string {
  switch (name) {
    case 'recommend_doctors': {
      const { concern } = concernInput.parse(input);
      const rec = recommendDoctors(concern);
      out.suggestions = { concern, specialty: rec.specialties[0] ?? null, doctors: rec.doctors };
      if (!rec.doctors.length) return 'No doctors are listed at this clinic yet.';
      return JSON.stringify({
        matched_specialty: rec.specialties[0] ?? 'none (suggest a General Physician first)',
        doctors: rec.doctors.map((d) => ({ doctor_id: d.doctorId, name: d.name, specialty: d.specialty, next_open_date: d.date, open_times: d.times })),
        note: 'These doctors are already shown to the patient as cards with tappable times.',
      });
    }
    case 'get_clinic_info':
      return JSON.stringify(clinicInfo());
    case 'list_doctors': {
      const doctors = activeDoctors();
      if (doctors.length === 0) return 'No doctors are currently listed at this clinic.';
      const days = db.prepare(`SELECT doctor_id, day_of_week FROM doctor_availability WHERE is_active = 1`).all() as any[];
      return JSON.stringify(
        doctors.map((d) => ({ ...d, sees_patients_on: days.filter((x) => x.doctor_id === d.doctor_id).map((x) => DAY_NAMES[x.day_of_week]) }))
      );
    }
    case 'find_available_slots': {
      const { doctor_id, date } = slotsInput.parse(input);
      const slots = getDoctorAvailableSlots(doctor_id, date).filter((s) => s.isAvailable).map((s) => s.time);
      if (slots.length === 0) return `No open slots for ${doctor_id} on ${date}.`;
      return JSON.stringify({ doctor_id, date, open_times: slots });
    }
    case 'list_my_appointments': {
      if (!user?.patientId) return 'The user is not signed in as a patient.';
      const rows = myAppointments(user.patientId);
      return rows.length ? JSON.stringify(rows) : 'The patient has no upcoming appointments or requests.';
    }
    case 'request_appointment': {
      if (!user?.patientId) return 'The user must sign in before requesting an appointment.';
      const apt = requestAppointment(user, bookInput.parse(input), ip, actions);
      return `Request sent (reference ${apt.appointment_ref}) to ${apt.doctor_name} for ${apt.appointment_date} at ${apt.appointment_time}. It is pending until the doctor accepts.`;
    }
    case 'cancel_appointment': {
      if (!user?.patientId) return 'The user must sign in to cancel.';
      const { appointment_ref } = cancelInput.parse(input);
      const apt = db
        .prepare(`SELECT id, appointment_date, appointment_time FROM appointments WHERE appointment_ref = ? AND patient_id = ?`)
        .get(appointment_ref.trim().toUpperCase(), user.patientId) as any;
      if (!apt) return `No appointment with reference ${appointment_ref} was found for this patient.`;
      updateAppointmentStatus({ appointmentId: apt.id, newStatus: 'cancelled', actor: user, notes: 'Cancelled via assistant', ipAddress: ip });
      actions.push({ type: 'cancelled', appointmentId: apt.id, summary: `${apt.appointment_date} at ${apt.appointment_time}` });
      return `Cancelled appointment ${appointment_ref}.`;
    }
    default:
      return `Unknown tool: ${name}`;
  }
}

function chatSystemPrompt(user: AuthUser | undefined): string {
  const clinic = getClinic();
  const who = user?.patientId
    ? `The visitor is signed in as patient ${user.fullName}. You can recommend doctors, send appointment requests, check on their requests and cancel them.`
    : user
      ? `The visitor is signed in as clinic staff (${user.role}). Answer their questions; requests are made by patients.`
      : 'The visitor is not signed in. You can recommend doctors and show open times. To send a request they need to sign in (the "Sign in" button; new patients can register in a minute).';

  return `You are the patient assistant for ${clinic.clinic_name}, shown as a chat window on the clinic's website. Your job is to connect patients with the right doctor.

How appointments work here:
- The patient describes their concern; you recommend the right specialty and doctors.
- The patient sends a request for a time. The doctor accepts or declines it.
- If a doctor declines, the clinic automatically sends the request to another suitable doctor (same specialty first, then a General Physician), and the patient sees the update in their account.

How to work:
- When someone describes symptoms or asks who to see, call recommend_doctors. The doctors and their open times appear as cards under your reply, so do not list every time again; say which specialty fits and why in one sentence, and invite them to tap a time (or tell you which one).
- If the patient names a doctor and time in the chat and confirms it, call request_appointment.
- Use the tools for any fact about doctors, times or appointments. Never invent doctors, times, fees or policies.
- Keep replies short and friendly: two to four sentences. Plain text, no markdown headings or tables.
- Show times like "10:20 AM" and dates like "Mon, 21 Dec".

Medical safety:
- You are not a doctor. Do not diagnose, interpret results, or recommend or dose medicines. You only suggest which kind of doctor fits.
- If the person describes an emergency (chest pain, trouble breathing, severe bleeding, stroke signs, fainting, thoughts of self-harm, or similar), tell them to call their local emergency number or go to the nearest emergency department right away, before anything else.

${who}
${todayLine()}`;
}

async function runClaudeAssistant(params: { messages: ChatMessageInput[]; user?: AuthUser; ipAddress?: string }): Promise<ChatResult> {
  const tools = params.user?.patientId ? [...PUBLIC_TOOLS, ...PATIENT_TOOLS] : PUBLIC_TOOLS;
  const messages: Anthropic.Beta.BetaMessageParam[] = params.messages.map((m) => ({ role: m.role, content: m.content }));
  const actions: ChatAction[] = [];
  const out: { suggestions: ChatSuggestions | null } = { suggestions: null };
  const system = chatSystemPrompt(params.user);

  try {
    for (let turn = 0; turn < 8; turn++) {
      const response = await getClient().beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        system,
        tools,
        messages,
        output_config: { effort: 'medium' },
        ...fallbackParams,
      });

      if (response.stop_reason === 'refusal') {
        return { reply: "Sorry, I can't help with that here. Please call the clinic and the front desk will assist you.", actions, suggestions: out.suggestions, mode: 'claude' };
      }
      if (response.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: response.content });
        continue;
      }

      const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (response.stop_reason !== 'tool_use' || toolUses.length === 0) {
        const reply = response.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        return { reply: reply || 'Sorry, I did not catch that. Could you rephrase?', actions, suggestions: out.suggestions, mode: 'claude' };
      }

      messages.push({ role: 'assistant', content: response.content });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = toolUses.map((tu) => {
        try {
          return { type: 'tool_result', tool_use_id: tu.id, content: runChatTool(tu.name, tu.input, params.user, params.ipAddress, actions, out) };
        } catch (e: any) {
          return { type: 'tool_result', tool_use_id: tu.id, content: `Error: ${e?.message || 'failed'}`, is_error: true };
        }
      });
      messages.push({ role: 'user', content: results });
    }
    return { reply: 'Sorry, that took too many steps. Could you ask again in a simpler way?', actions, suggestions: out.suggestions, mode: 'claude' };
  } catch (err) {
    translateError(err);
  }
}

// --- Built-in assistant (no API key needed) --------------------------------

const EMERGENCY = /(chest pain|can'?t breathe|cannot breathe|trouble breathing|difficulty breathing|severe bleeding|unconscious|fainted|stroke|face drooping|slurred speech|suicid|kill myself|self[- ]harm|overdose|seizure now|heart attack)/i;

function fmtTime(t: string) {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
function fmtDate(d: string) {
  if (d === localDateString()) return 'today';
  const dt = new Date(d + 'T00:00:00');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (d === localDateString(tomorrow)) return 'tomorrow';
  return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

const STATUS_WORDS: Record<string, string> = {
  pending: 'waiting for the doctor to confirm',
  booked: 'confirmed',
  confirmed: 'confirmed',
  checked_in: 'checked in',
};

function runBuiltInAssistant(params: { messages: ChatMessageInput[]; user?: AuthUser }): ChatResult {
  const result = (reply: string, suggestions: ChatSuggestions | null = null): ChatResult => ({ reply, actions: [], suggestions, mode: 'built-in' });
  const userTurns = params.messages.filter((m) => m.role === 'user').map((m) => m.content);
  const last = userTurns[userTurns.length - 1].trim();
  const text = last.toLowerCase();
  const clinic = clinicInfo();

  if (EMERGENCY.test(last)) {
    return result(
      'This could be an emergency. Please call your local emergency number or go to the nearest emergency department right now. Do not wait for an appointment.'
    );
  }

  if (/^(hi|hello|hey|good (morning|afternoon|evening)|namaste)\b[!. ]*$/i.test(last)) {
    return result(`Hello! Tell me what's bothering you, for example "itchy rash for a week" or "knee pain when walking", and I'll suggest the right doctor with open times.`);
  }
  if (/\b(thanks|thank you|thx)\b/.test(text)) return result("You're welcome! Take care, and message me any time.");

  if (/\b(hours|timing|timings|open|close|closing|address|location|where|phone|contact|email)\b/.test(text) && !inferSpecialties(last).length) {
    const parts = [`${clinic.name} is open ${clinic.opening_hours}, ${clinic.working_days.length === 7 ? 'every day' : clinic.working_days.join(', ')}.`];
    if (clinic.address) parts.push(`Address: ${clinic.address}.`);
    if (clinic.phone) parts.push(`Phone: ${clinic.phone}.`);
    return result(parts.join(' '));
  }

  if (/\b(my (appointment|appointments|request|requests|booking|bookings)|status|confirmed|declined|accepted)\b/.test(text)) {
    if (!params.user?.patientId) return result('Please sign in to see your appointments and requests. Use the "Sign in" button at the top.');
    const rows = myAppointments(params.user.patientId).filter((r) => !(r.status === 'declined' && r.moved_to_doctor));
    if (!rows.length) return result('You have no upcoming appointments or requests. Tell me what is bothering you and I will suggest a doctor.');
    const lines = rows.map((r) => {
      const when = `${fmtDate(r.appointment_date)} at ${fmtTime(r.appointment_time)}`;
      if (r.status === 'declined') return `• ${r.doctor} declined your request for ${when}. Please pick another time.`;
      const moved = r.moved_from_doctor ? ` (moved here after ${r.moved_from_doctor} declined)` : '';
      return `• ${r.doctor}, ${when}: ${STATUS_WORDS[r.status] || r.status}${moved}.`;
    });
    return result(`Here is where things stand:\n${lines.join('\n')}`);
  }

  if (/\bcancel\b/.test(text)) {
    return result('To cancel, open the appointment under "My appointments" and choose "Cancel". If you tell me what you need instead, I can suggest another doctor.');
  }

  const listAll = /\b(which|what|list|show|all|available)\b.*\bdoctors?\b|\bdoctors?\b.*\b(available|list)\b/.test(text);
  let specialties = inferSpecialties(last);
  let concern = last;
  // Short follow-ups ("book it", "any other time?") use the earlier description.
  if (!specialties.length && !listAll && last.split(/\s+/).length < 5) {
    const earlier = [...userTurns].reverse().slice(1).find((t) => inferSpecialties(t).length);
    if (earlier) {
      specialties = inferSpecialties(earlier);
      concern = earlier;
    }
  }

  if (listAll && !specialties.length) {
    const doctors = allDoctorsWithOpenings(8);
    if (!doctors.length) return result('No doctors are listed yet. Please check back soon.');
    return result(
      `We have ${doctors.length} doctors. Tap a time to send a request, or tell me your symptoms and I'll point you to the right one.`,
      { concern: 'General consultation', specialty: null, doctors }
    );
  }

  const rec = recommendDoctors(concern);
  if (!rec.doctors.length) return result('No doctors are listed at this clinic yet. Please call the front desk.');
  const top = rec.specialties[0];
  const intro = top && top !== GENERAL
    ? `For that, a ${top} is the right doctor to see.`
    : top === GENERAL
      ? 'A General Physician is the right first stop for that.'
      : "I'd suggest starting with a General Physician; they can examine you and refer you to a specialist if needed.";
  const how = params.user?.patientId
    ? 'Tap a time below to send a request. The doctor confirms it, and if they cannot, I will move it to another suitable doctor for you.'
    : 'Sign in, then tap a time below to send a request to the doctor.';
  return result(`${intro} ${how}\n\nIf it gets worse suddenly, please seek urgent care.`, { concern, specialty: top ?? null, doctors: rec.doctors });
}

type ChatMessageInput = z.infer<typeof chatRequestSchema>['messages'][number];

export async function runPatientAssistant(params: {
  messages: ChatMessageInput[];
  user?: AuthUser;
  ipAddress?: string;
}): Promise<ChatResult> {
  if (!aiEnabledInSettings()) throw new AIUnavailableError('The assistant is turned off in clinic settings.');

  const history = params.messages.slice(-20);
  while (history.length && history[0].role !== 'user') history.shift();
  if (!history.length || history[history.length - 1].role !== 'user') {
    throw new AIUnavailableError('Please type a message first.', 400);
  }

  if (hasCredentials()) {
    try {
      return await runClaudeAssistant({ ...params, messages: history });
    } catch (err) {
      // Claude unreachable or misconfigured: keep helping with the built-in assistant.
      if (err instanceof AIUnavailableError) {
        console.warn('[AI] Claude unavailable, using built-in assistant:', err.message);
      } else {
        throw err;
      }
    }
  }
  return runBuiltInAssistant({ messages: history, user: params.user });
}

// ---------------------------------------------------------------------------
// 2. Doctor note assistant (structured consultation draft)
// ---------------------------------------------------------------------------

export const clinicalDraftRequestSchema = z.object({
  appointmentId: z.string(),
  notes: z.string().min(5, 'Write a few words of notes first.').max(8000),
  vitals: z
    .object({
      bloodPressure: z.string().optional(),
      heartRate: z.union([z.number(), z.string()]).optional(),
      temperature: z.union([z.number(), z.string()]).optional(),
      weight: z.union([z.number(), z.string()]).optional(),
      oxygenSaturation: z.union([z.number(), z.string()]).optional(),
    })
    .partial()
    .optional(),
});

const ClinicalDraftSchema = z.object({
  symptoms: z.string().describe('Presenting complaints and history (subjective), in clinical prose.'),
  clinicalFindings: z.string().describe('Examination findings and vitals (objective). Only what the notes support.'),
  diagnosis: z.string().describe('Working diagnosis as stated or clearly implied by the doctor. Empty string if none.'),
  treatmentPlan: z.string().describe('Plan: investigations, treatment, advice, follow-up.'),
  medications: z
    .array(
      z.object({
        name: z.string(),
        dosage: z.string(),
        frequency: z.string(),
        duration: z.string(),
        instructions: z.string(),
      })
    )
    .describe('Only medicines the doctor wrote in the notes. Never add new ones.'),
  patientInstructions: z
    .string()
    .describe('Plain-language note for the patient: what they have, how to take their medicines, home care, when to come back urgently.'),
  followUpInDays: z.number().int().nullable().describe('Days until follow-up if the notes mention one, else null.'),
  safetyFlags: z
    .array(z.string())
    .describe('Concerns for the doctor to check, e.g. a prescribed medicine that conflicts with a recorded allergy, or a missing dose.'),
});

export type ClinicalDraft = z.infer<typeof ClinicalDraftSchema>;

export async function generateClinicalDraft(params: z.infer<typeof clinicalDraftRequestSchema>, doctorId: string): Promise<ClinicalDraft> {
  assertAvailable();

  const apt = db
    .prepare(
      `SELECT a.*, p.full_name, p.dob, p.gender, p.allergies, p.blood_group
       FROM appointments a JOIN patient_profiles p ON p.patient_id = a.patient_id WHERE a.id = ?`
    )
    .get(params.appointmentId) as any;
  if (!apt) throw new AIUnavailableError('Appointment not found.', 404);
  if (apt.doctor_id !== doctorId) throw new AIUnavailableError('This appointment is not assigned to you.', 403);

  const age = ageFromDob(apt.dob);
  const vitals = Object.entries(params.vitals || {})
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');

  const prompt = `<patient>
Age: ${age ?? 'unknown'}; Sex: ${apt.gender}
Recorded allergies: ${apt.allergies || 'none recorded'}
Reason for visit given at booking: ${apt.reason || 'not given'}
</patient>
<vitals>${vitals || 'not recorded'}</vitals>
<doctor_notes>
${params.notes}
</doctor_notes>

Turn the doctor's notes into a structured consultation record.`;

  try {
    const response = await getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system: `You are a clinical documentation assistant for a doctor. You turn the doctor's quick notes into a tidy consultation record that the doctor will review and edit before saving.

Rules:
- Record only what the notes state or clearly imply. Do not invent findings, diagnoses or medicines. Leave a field empty rather than guess.
- Keep the doctor's clinical meaning and wording; expand shorthand (e.g. "c/o" → "complains of", "bd" → "twice daily").
- Patient instructions: warm, plain language at about a 12-year-old reading level, no jargon, and always include when to seek urgent care.
- Add a safety flag for any prescribed medicine that may conflict with a recorded allergy, and for any medicine missing a dose or duration.`,
      messages: [{ role: 'user', content: prompt }],
      output_config: { effort: 'medium', format: betaZodOutputFormat(ClinicalDraftSchema) },
      ...fallbackParams,
    });

    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      throw new AIUnavailableError('The assistant could not draft this note. Please fill it in manually.', 422);
    }
    return response.parsed_output;
  } catch (err) {
    translateError(err);
  }
}

// ---------------------------------------------------------------------------
// 3. Patient history summary (for the doctor before/at the visit)
// ---------------------------------------------------------------------------

const HistorySummarySchema = z.object({
  overview: z.string().describe('Two to three sentences: who the patient is clinically and the pattern of past visits.'),
  activeProblems: z.array(z.string()).describe('Ongoing or recurring conditions from past visits.'),
  recentMedications: z.array(z.string()).describe('Medicines prescribed in recent visits, with dose if known.'),
  watchOuts: z.array(z.string()).describe('Things the doctor should keep in mind today: allergies, repeat visits for the same issue, overdue follow-ups.'),
});

export type HistorySummary = z.infer<typeof HistorySummarySchema> & { visitCount: number; generatedByAI: boolean };

export async function summarizePatientHistory(patientId: string, currentReason?: string): Promise<HistorySummary> {
  const patient = db.prepare(`SELECT * FROM patient_profiles WHERE patient_id = ?`).get(patientId) as any;
  if (!patient) throw new AIUnavailableError('Patient record not found.', 404);

  const visits = db
    .prepare(
      `SELECT c.*, a.appointment_date, a.reason, d.name AS doctor_name, d.specialty
       FROM consultations c
       JOIN appointments a ON a.id = c.appointment_id
       JOIN doctor_profiles d ON d.doctor_id = c.doctor_id
       WHERE c.patient_id = ? ORDER BY a.appointment_date DESC LIMIT 15`
    )
    .all(patientId) as any[];

  // Nothing to summarize: answer directly without calling the model.
  if (visits.length === 0) {
    return {
      overview: 'First visit to this clinic. No previous consultations on record.',
      activeProblems: [],
      recentMedications: [],
      watchOuts: patient.allergies ? [`Recorded allergies: ${patient.allergies}`] : [],
      visitCount: 0,
      generatedByAI: false,
    };
  }

  assertAvailable();

  const rx = db.prepare(`SELECT consultation_id, medications_json, follow_up_date FROM prescriptions WHERE patient_id = ?`).all(patientId) as any[];
  const visitText = visits
    .map((v) => {
      const p = rx.find((r) => r.consultation_id === v.id);
      const meds = p ? (JSON.parse(p.medications_json) as any[]).map((m) => `${m.name} ${m.dosage} ${m.frequency} for ${m.duration}`).join('; ') : 'none';
      return `<visit date="${v.appointment_date}" doctor="${v.doctor_name} (${v.specialty})">
Reason: ${v.reason || '-'}
Symptoms: ${v.symptoms}
Findings: ${v.clinical_findings}
Diagnosis: ${v.diagnosis}
Plan: ${v.treatment_plan}
Medicines: ${meds}${p?.follow_up_date ? `\nFollow-up due: ${p.follow_up_date}` : ''}
</visit>`;
    })
    .join('\n');

  try {
    const response = await getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system:
        'You summarize a patient’s past clinic visits for their doctor, who has a minute before the consultation. Be brief and factual; use only the records given. Use short phrases, not full paragraphs, in the lists.',
      messages: [
        {
          role: 'user',
          content: `<patient age="${ageFromDob(patient.dob) ?? 'unknown'}" sex="${patient.gender}" allergies="${patient.allergies || 'none recorded'}" />
<todays_reason>${currentReason || 'not given'}</todays_reason>
${visitText}

${todayLine()} Summarize this history for today's visit.`,
        },
      ],
      output_config: { effort: 'low', format: betaZodOutputFormat(HistorySummarySchema) },
      ...fallbackParams,
    });

    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      throw new AIUnavailableError('The assistant could not summarize this history.', 422);
    }
    return { ...response.parsed_output, visitCount: visits.length, generatedByAI: true };
  } catch (err) {
    translateError(err);
  }
}
