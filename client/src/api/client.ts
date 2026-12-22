// Thin typed wrapper around the clinic API. Rows come back from the server in snake_case.

export type Role = 'patient' | 'receptionist' | 'doctor' | 'admin';

export type AppointmentStatus =
  | 'pending'
  | 'declined'
  | 'booked'
  | 'confirmed'
  | 'checked_in'
  | 'in_consultation'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface SessionUser {
  userId: string;
  phone: string;
  role: Role;
  fullName: string;
  patientId?: string;
  doctorId?: string;
  staffId?: string;
}

export interface Clinic {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  open: string;
  close: string;
  workingDays: number[];
  maxAdvanceDays: number;
}

export interface Doctor {
  doctor_id: string;
  user_id: string;
  name: string;
  specialty: string;
  qualification: string;
  experience_years: number;
  bio: string | null;
  consultation_fee: number;
  room_number: string;
  is_active: number;
  phone?: string;
  account_status?: string;
}

export interface StaffMember {
  staff_id: string;
  user_id: string;
  name: string;
  role: 'receptionist' | 'admin';
  department: string;
  phone: string;
  account_status: string;
}

export interface Patient {
  patient_id: string;
  user_id: string;
  full_name: string;
  phone: string;
  dob: string;
  gender: string;
  blood_group: string | null;
  emergency_contact: string | null;
  address: string | null;
  allergies: string | null;
  created_at: string;
}

export interface Appointment {
  id: string;
  appointment_ref: string;
  patient_id: string;
  doctor_id: string;
  appointment_type: string;
  appointment_date: string;
  appointment_time: string;
  end_time: string;
  status: AppointmentStatus;
  booking_source: string;
  reason: string | null;
  queue_number: number | null;
  check_in_time: string | null;
  notes: string | null;
  decline_reason: string | null;
  reassigned_from: string | null;
  reassigned_to: string | null;
  redirected_from_doctor: string | null;
  redirected_from_reason: string | null;
  redirected_to_doctor: string | null;
  patient_name: string;
  patient_phone: string;
  patient_dob: string;
  patient_gender: string;
  patient_allergies: string | null;
  patient_blood_group: string | null;
  doctor_name: string;
  doctor_specialty: string;
  doctor_room: string;
}

export interface Medication {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions?: string;
}

export interface ConsultationRecord {
  id: string;
  appointment_id: string;
  patient_id: string;
  doctor_id: string;
  symptoms: string;
  vitals_json: string | null;
  clinical_findings: string;
  diagnosis: string;
  treatment_plan: string;
  doctor_notes: string | null;
  completed_at: string;
  appointment_date: string;
  appointment_time?: string;
  visit_reason?: string;
  doctor_name: string;
  doctor_specialty: string;
}

export interface PrescriptionRecord {
  id: string;
  consultation_id: string;
  medications_json: string;
  instructions: string;
  follow_up_date: string | null;
  created_at: string;
  doctor_name?: string;
}

export interface Slot {
  time: string;
  endTime: string;
  isAvailable: boolean;
  reasonUnavailable?: string;
}

export interface ScheduleDay {
  day_of_week: number;
  start_time: string;
  end_time: string;
  break_start: string | null;
  break_end: string | null;
  slot_duration_minutes: number;
  is_active: number;
}

export interface ClinicalDraft {
  symptoms: string;
  clinicalFindings: string;
  diagnosis: string;
  treatmentPlan: string;
  medications: Medication[];
  patientInstructions: string;
  followUpInDays: number | null;
  safetyFlags: string[];
}

export interface HistorySummary {
  overview: string;
  activeProblems: string[];
  recentMedications: string[];
  watchOuts: string[];
  visitCount: number;
  generatedByAI: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatAction {
  type: 'requested' | 'cancelled';
  appointmentId: string;
  summary: string;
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

export interface ChatSuggestions {
  concern: string;
  specialty: string | null;
  doctors: DoctorSuggestion[];
}

export interface ChatReply {
  reply: string;
  actions: ChatAction[];
  suggestions: ChatSuggestions | null;
  mode: 'claude' | 'built-in';
}

export interface DemoAccount {
  userId: string;
  name: string;
  role: Role;
  phone: string;
  detail: string;
}

export interface AIStatus {
  available: boolean;
  chat: boolean;
  mode: 'claude' | 'built-in' | 'off';
  reason?: string;
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const TOKEN_KEY = 'clinic_token';
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  const token = tokenStore.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`/api${endpoint}`, { ...options, headers, credentials: 'include' });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data as T;
}

const post = <T,>(url: string, body?: unknown) => request<T>(url, { method: 'POST', body: JSON.stringify(body ?? {}) });
const put = <T,>(url: string, body?: unknown) => request<T>(url, { method: 'PUT', body: JSON.stringify(body ?? {}) });
const patch = <T,>(url: string, body?: unknown) => request<T>(url, { method: 'PATCH', body: JSON.stringify(body ?? {}) });

type AuthResult = { token: string; user: SessionUser; profile: any };

export interface NewPatient {
  fullName: string;
  phone: string;
  dob: string;
  gender: string;
  allergies?: string;
  bloodGroup?: string;
  emergencyContact?: string;
  address?: string;
}

export const api = {
  clinic: () => request<{ clinic: Clinic }>('/clinic'),

  auth: {
    sendCode: (phone: string) =>
      post<{ success: boolean; message: string; devOtp?: string; isExistingUser: boolean }>('/auth/send-otp', { phone }),
    verifyCode: (phone: string, otp: string) => post<AuthResult>('/auth/verify-otp', { phone, otp }),
    register: (data: NewPatient & { otpCode: string; consentAgreed: boolean }) => post<AuthResult>('/auth/register-patient', data),
    me: () => request<{ user: SessionUser; profile: any }>('/auth/me'),
    demoAccounts: () => request<{ accounts: DemoAccount[] }>('/auth/demo-accounts'),
    demoLogin: (userId: string) => post<AuthResult>('/auth/demo-login', { userId }),
    logout: () => post<{ success: boolean }>('/auth/logout'),
  },

  doctors: {
    list: () => request<{ doctors: Doctor[] }>('/doctors'),
    slots: (doctorId: string, date: string) => request<{ slots: Slot[] }>(`/doctors/${doctorId}/slots?date=${date}`),
    schedule: (doctorId: string) => request<{ schedule: ScheduleDay[] }>(`/doctors/${doctorId}/schedule`),
  },

  appointments: {
    list: (filters: { patientId?: string; doctorId?: string; date?: string; status?: string } = {}) => {
      const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]);
      return request<{ appointments: Appointment[] }>(`/appointments?${q}`);
    },
    get: (id: string) => request<{ appointment: Appointment }>(`/appointments/${id}`),
    book: (data: {
      patientId?: string;
      doctorId: string;
      appointmentDate: string;
      appointmentTime: string;
      reason?: string;
      appointmentType?: string;
      bookingSource?: string;
    }) => post<{ appointment: Appointment }>('/appointments', data),
    setStatus: (id: string, status: AppointmentStatus) => patch<{ appointment: Appointment }>(`/appointments/${id}/status`, { status }),
    cancel: (id: string, reason?: string) => post<{ appointment: Appointment }>(`/appointments/${id}/cancel`, { reason }),
    respond: (id: string, decision: 'accept' | 'decline', reason?: string) =>
      post<{ appointment: Appointment; redirectedTo: Appointment | null }>(`/appointments/${id}/respond`, { decision, reason }),
  },

  consultations: {
    save: (data: {
      appointmentId: string;
      symptoms: string;
      vitals?: Record<string, string>;
      clinicalFindings: string;
      diagnosis: string;
      treatmentPlan: string;
      doctorNotes?: string;
      medications: Medication[];
      instructions?: string;
      followUpDate?: string;
    }) => post<{ consultation: ConsultationRecord }>('/consultations', data),
    byAppointment: (appointmentId: string) =>
      request<{ consultation: ConsultationRecord; prescription: PrescriptionRecord | null }>(`/consultations/by-appointment/${appointmentId}`),
  },

  patients: {
    search: (q = '') => request<{ patients: Patient[] }>(`/patients?q=${encodeURIComponent(q)}`),
    get: (patientId: string) => request<{ patient: Patient }>(`/patients/${patientId}`),
    update: (patientId: string, data: { allergies?: string; bloodGroup?: string; emergencyContact?: string; address?: string }) =>
      put<{ patient: Patient }>(`/patients/${patientId}`, data),
    registerWalkIn: (data: NewPatient) => post<{ patient: Patient }>('/patients/walkin', data),
    history: (patientId: string) =>
      request<{ consultations: ConsultationRecord[]; prescriptions: PrescriptionRecord[] }>(`/patients/${patientId}/history`),
  },

  admin: {
    stats: () => request<{ stats: any }>('/admin/stats'),
    team: () => request<{ doctors: Doctor[]; staff: StaffMember[] }>('/admin/staff'),
    addMember: (data: Record<string, unknown>) => post<{ message: string }>('/admin/staff', data),
    setMemberStatus: (userId: string, status: 'active' | 'inactive') => put<{ message: string }>(`/admin/staff/${userId}/status`, { status }),
    updateDoctor: (doctorId: string, data: Record<string, unknown>) => put<{ message: string }>(`/admin/doctors/${doctorId}`, data),
    saveSchedule: (doctorId: string, schedules: unknown[]) => put<{ message: string }>(`/admin/availability/${doctorId}`, { schedules }),
    settings: () => request<{ settings: any }>('/admin/settings'),
    saveSettings: (data: Record<string, unknown>) => put<{ settings: any }>('/admin/settings', data),
    activity: (page = 1) => request<{ logs: any[]; pagination: { page: number; totalPages: number; total: number } }>(`/admin/audit-logs?page=${page}&limit=25`),
  },

  ai: {
    status: () => request<AIStatus>('/ai/status'),
    chat: (messages: ChatMessage[]) => post<ChatReply>('/ai/chat', { messages }),
    draftNote: (data: { appointmentId: string; notes: string; vitals?: Record<string, string> }) =>
      post<{ draft: ClinicalDraft }>('/ai/clinical-draft', data),
    patientSummary: (patientId: string, reason?: string) =>
      request<{ summary: HistorySummary }>(`/ai/patient-summary/${patientId}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),
  },
};
