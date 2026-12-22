export type UserRole = 'patient' | 'receptionist' | 'doctor' | 'admin';

export type UserStatus = 'active' | 'inactive' | 'suspended';

export interface User {
  id: string;
  phone: string;
  role: UserRole;
  fullName: string;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PatientProfile {
  id: string;
  userId: string;
  patientId: string; // e.g. PAT-202610-001
  fullName: string;
  phone: string;
  dob: string;
  gender: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  bloodGroup?: string;
  emergencyContact?: string;
  address?: string;
  allergies?: string;
  consentAgreed: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface DoctorProfile {
  id: string;
  userId: string;
  doctorId: string; // e.g. DOC-001
  name: string;
  specialty: string;
  qualification: string;
  experienceYears: number;
  bio: string;
  consultationFee: number;
  roomNumber: string;
  isActive: boolean;
  createdAt: string;
}

export interface StaffProfile {
  id: string;
  userId: string;
  staffId: string;
  name: string;
  role: 'receptionist' | 'admin';
  department: string;
  createdAt: string;
}

export interface DoctorAvailability {
  id: string;
  doctorId: string;
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  startTime: string; // HH:mm format, e.g. "09:00"
  endTime: string; // HH:mm format, e.g. "17:00"
  breakStart?: string; // e.g. "13:00"
  breakEnd?: string; // e.g. "14:00"
  slotDurationMinutes: number; // e.g. 20, 30
  maxPatients?: number;
  isActive: boolean;
}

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

export type BookingSource = 'patient_portal' | 'ai_assistant' | 'ai_redirect' | 'reception_walkin' | 'phone_booking';

export interface Appointment {
  id: string;
  appointmentRef: string; // e.g. APT-202611-ABCD
  patientId: string;
  doctorId: string;
  doctorName?: string;
  doctorSpecialty?: string;
  patientName?: string;
  patientPhone?: string;
  appointmentType: 'general_checkup' | 'follow_up' | 'specialist_consult' | 'emergency' | 'vaccination';
  appointmentDate: string; // YYYY-MM-DD
  appointmentTime: string; // HH:mm
  endTime: string; // HH:mm
  status: AppointmentStatus;
  bookingSource: BookingSource;
  reason?: string;
  queueNumber?: number;
  checkInTime?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Vitals {
  bloodPressure?: string; // e.g. "120/80"
  heartRate?: number; // e.g. 72
  temperature?: number; // e.g. 98.6
  weight?: number; // kg
  oxygenSaturation?: number; // e.g. 99
}

export interface MedicationItem {
  id: string;
  name: string;
  dosage: string;
  route: string; // e.g. "Oral", "Topical", "Inhalation"
  frequency: string; // e.g. "Once daily", "Twice daily after food"
  duration: string; // e.g. "5 days", "1 month"
  instructions?: string;
}

export interface Consultation {
  id: string;
  appointmentId: string;
  patientId: string;
  doctorId: string;
  doctorName?: string;
  symptoms: string;
  vitals?: Vitals;
  clinicalFindings: string;
  diagnosis: string;
  treatmentPlan: string;
  doctorNotes?: string;
  status: 'draft' | 'completed';
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Prescription {
  id: string;
  consultationId: string;
  patientId: string;
  doctorId: string;
  doctorName?: string;
  medications: MedicationItem[];
  instructions: string;
  followUpDate?: string;
  createdAt: string;
}

export interface MedicalDocument {
  id: string;
  patientId: string;
  consultationId?: string;
  title: string;
  docType: 'visit_summary' | 'prescription' | 'lab_report' | 'referral';
  contentSummary: string;
  releaseStatus: 'pending_release' | 'released';
  releasedAt?: string;
  authorId: string;
  authorName?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  resourceType: string;
  resourceId: string;
  details: string;
  ipAddress?: string;
  createdAt: string;
}

export interface ClinicSettings {
  id: string;
  clinicName: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  operatingHoursOpen: string; // "08:00"
  operatingHoursClose: string; // "20:00"
  workingDays: number[]; // [1, 2, 3, 4, 5, 6]
  bookingNoticeHours: number; // e.g. 2
  maxAdvanceDays: number; // e.g. 30
  cancellationCutoffHours: number; // e.g. 4
  defaultSlotDuration: number; // 20 minutes
  aiEnabled: boolean;
  updatedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'appointment' | 'system' | 'clinical';
  isRead: boolean;
  createdAt: string;
}

export interface TimeSlot {
  time: string; // "09:00"
  endTime: string; // "09:20"
  isAvailable: boolean;
  reasonUnavailable?: string;
}

