import { localDateString } from '../utils/dates.js';
import { db } from '../db/database.js';
import crypto from 'crypto';
import { AppointmentStatus, BookingSource, TimeSlot } from '../../shared/types.js';
import { recordAuditLog } from './auditService.js';
import { AuthUser } from '../middleware/auth.js';
import { findRedirectTarget } from './matchingService.js';

/** Statuses that no longer hold a time slot. */
export const FREE_STATUSES = `('cancelled', 'declined')`;

/** Acts on the clinic's behalf when the assistant redirects a declined request. */
export const ASSISTANT_ACTOR: AuthUser = { userId: 'system-assistant', phone: '', role: 'admin', fullName: 'Clinic assistant' };

export function getDoctorAvailableSlots(doctorId: string, dateStr: string): TimeSlot[] {
  // Validate date format YYYY-MM-DD
  const dateObj = new Date(dateStr + 'T00:00:00');
  if (isNaN(dateObj.getTime())) {
    throw new Error('Invalid date format. Expected YYYY-MM-DD.');
  }

  const dayOfWeek = dateObj.getDay(); // 0 = Sunday, 1 = Monday, etc.

  // Fetch doctor availability for this day of week
  const availability = db.prepare(`
    SELECT * FROM doctor_availability
    WHERE doctor_id = ? AND day_of_week = ? AND is_active = 1
  `).get(doctorId, dayOfWeek) as any;

  if (!availability) {
    return []; // Doctor not available on this day
  }

  // Fetch clinic settings
  const clinic = db.prepare(`SELECT * FROM clinic_settings LIMIT 1`).get() as any;
  const workingDays: number[] = JSON.parse(clinic.working_days || '[1,2,3,4,5,6]');
  if (!workingDays.includes(dayOfWeek)) {
    return []; // Clinic is closed on this day
  }

  // Outside the clinic's booking window (past dates or too far ahead)
  const today = localDateString();
  const lastDay = new Date();
  lastDay.setDate(lastDay.getDate() + (clinic.max_advance_days || 30));
  if (dateStr < today || dateStr > localDateString(lastDay)) {
    return [];
  }

  // Fetch already booked non-cancelled appointments for this doctor on this date
  const bookedAppointments = db.prepare(`
    SELECT appointment_time, end_time FROM appointments
    WHERE doctor_id = ? AND appointment_date = ? AND status NOT IN ${FREE_STATUSES}
  `).all(doctorId, dateStr) as Array<{ appointment_time: string; end_time: string }>;

  const bookedTimeSet = new Set(bookedAppointments.map(a => a.appointment_time));

  const slotDuration = availability.slot_duration_minutes || 20;
  const slots: TimeSlot[] = [];

  // Parse start and end times into minutes from midnight
  const [startHour, startMin] = availability.start_time.split(':').map(Number);
  const [endHour, endMin] = availability.end_time.split(':').map(Number);

  const startTotalMinutes = startHour * 60 + startMin;
  const endTotalMinutes = endHour * 60 + endMin;

  let breakStartMinutes = -1;
  let breakEndMinutes = -1;
  if (availability.break_start && availability.break_end) {
    const [bsh, bsm] = availability.break_start.split(':').map(Number);
    const [beh, bem] = availability.break_end.split(':').map(Number);
    breakStartMinutes = bsh * 60 + bsm;
    breakEndMinutes = beh * 60 + bem;
  }

  // Check if date is today to filter past hours
  const now = new Date();
  const isToday = localDateString(now) === dateStr;
  const currentTotalMinutes = now.getHours() * 60 + now.getMinutes();

  for (let mins = startTotalMinutes; mins + slotDuration <= endTotalMinutes; mins += slotDuration) {
    // Check if overlaps with break
    if (breakStartMinutes !== -1 && mins >= breakStartMinutes && mins < breakEndMinutes) {
      continue;
    }

    const slotStartHour = Math.floor(mins / 60).toString().padStart(2, '0');
    const slotStartMin = (mins % 60).toString().padStart(2, '0');
    const timeStr = `${slotStartHour}:${slotStartMin}`;

    const slotEndMins = mins + slotDuration;
    const slotEndHour = Math.floor(slotEndMins / 60).toString().padStart(2, '0');
    const slotEndMin = (slotEndMins % 60).toString().padStart(2, '0');
    const endTimeStr = `${slotEndHour}:${slotEndMin}`;

    let isAvailable = true;
    let reasonUnavailable: string | undefined = undefined;

    if (bookedTimeSet.has(timeStr)) {
      isAvailable = false;
      reasonUnavailable = 'Booked';
    } else if (isToday && mins <= currentTotalMinutes) {
      isAvailable = false;
      reasonUnavailable = 'Time passed';
    }

    slots.push({
      time: timeStr,
      endTime: endTimeStr,
      isAvailable,
      reasonUnavailable,
    });
  }

  return slots;
}

export function bookAppointment(params: {
  patientId: string;
  doctorId: string;
  appointmentType: 'general_checkup' | 'follow_up' | 'specialist_consult' | 'emergency' | 'vaccination';
  appointmentDate: string;
  appointmentTime: string;
  bookingSource?: BookingSource;
  reason?: string;
  notes?: string;
  actor: AuthUser;
  ipAddress?: string;
  /** Patients send requests that the doctor accepts; staff bookings are confirmed straight away. */
  initialStatus?: 'pending' | 'confirmed';
  reassignedFrom?: string;
}): any {
  const status = params.initialStatus ?? (params.actor.role === 'patient' ? 'pending' : 'confirmed');

  // Validate doctor exists & is active
  const doctor = db.prepare(`
    SELECT * FROM doctor_profiles WHERE doctor_id = ? AND is_active = 1
  `).get(params.doctorId) as any;

  if (!doctor) {
    throw new Error('Selected doctor is not found or is currently inactive.');
  }

  // Validate patient exists
  const patient = db.prepare(`
    SELECT * FROM patient_profiles WHERE patient_id = ?
  `).get(params.patientId) as any;

  if (!patient) {
    throw new Error('Patient profile not found.');
  }

  // Ensure date is not in the past
  const todayStr = localDateString();
  if (params.appointmentDate < todayStr) {
    throw new Error('Appointments cannot be scheduled for past dates.');
  }

  // The requested time must be one of the doctor's real, open slots for that day.
  const slot = getDoctorAvailableSlots(params.doctorId, params.appointmentDate).find(
    (s) => s.time === params.appointmentTime
  );
  if (!slot) {
    throw new Error(`${doctor.name} has no appointment slot at ${params.appointmentTime} on ${params.appointmentDate}.`);
  }
  if (!slot.isAvailable) {
    throw new Error(
      slot.reasonUnavailable === 'Booked'
        ? `This time slot (${params.appointmentTime}) is already booked for ${doctor.name}. Please select an alternative time.`
        : 'This time has already passed. Please choose a later slot.'
    );
  }
  const endTimeStr = slot.endTime;

  const appointmentId = `apt-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  // Unique appointment reference: APT-YYYYMM-XXXX
  const dateSegment = params.appointmentDate.replace(/-/g, '').slice(0, 6);
  const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
  const appointmentRef = `APT-${dateSegment}-${randomSuffix}`;

  // Atomic database check and booking transaction
  const transaction = db.transaction(() => {
    // 1. Double-booking check: Ensure doctor does not already have an appointment at this time
    const existingDoctorBooking = db.prepare(`
      SELECT id, appointment_ref FROM appointments
      WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status NOT IN ${FREE_STATUSES}
    `).get(params.doctorId, params.appointmentDate, params.appointmentTime) as any;

    if (existingDoctorBooking) {
      throw new Error(`This time slot (${params.appointmentTime}) is already booked for ${doctor.name}. Please select an alternative time.`);
    }

    // 2. Double-booking check: Ensure patient does not already have an appointment at this time
    const existingPatientBooking = db.prepare(`
      SELECT id, appointment_ref FROM appointments
      WHERE patient_id = ? AND appointment_date = ? AND appointment_time = ? AND status NOT IN ${FREE_STATUSES}
    `).get(params.patientId, params.appointmentDate, params.appointmentTime) as any;

    if (existingPatientBooking) {
      throw new Error('You already have another active appointment booked at this exact date and time.');
    }

    // 3. Insert appointment
    db.prepare(`
      INSERT INTO appointments (
        id, appointment_ref, patient_id, doctor_id, appointment_type,
        appointment_date, appointment_time, end_time, status, booking_source,
        reason, queue_number, check_in_time, notes, reassigned_from, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
    `).run(
      appointmentId,
      appointmentRef,
      params.patientId,
      params.doctorId,
      params.appointmentType,
      params.appointmentDate,
      params.appointmentTime,
      endTimeStr,
      status,
      params.bookingSource || 'patient_portal',
      params.reason || null,
      params.notes || null,
      params.reassignedFrom || null,
      params.actor.userId,
      now,
      now
    );

    // 4. Let the patient (and, for requests, the doctor) know
    if (status === 'pending') {
      notify(patient.user_id, 'Request sent', `Your request to see ${doctor.name} on ${params.appointmentDate} at ${params.appointmentTime} is waiting for the doctor to confirm. Ref: ${appointmentRef}.`);
      notify(doctor.user_id, 'New appointment request', `${patient.full_name} asked for ${params.appointmentDate} at ${params.appointmentTime}${params.reason ? `: ${params.reason}` : ''}.`);
    } else {
      notify(patient.user_id, 'Appointment confirmed', `Your appointment with ${doctor.name} (${doctor.specialty}) on ${params.appointmentDate} at ${params.appointmentTime} is confirmed. Ref: ${appointmentRef}.`);
    }
  });

  transaction();

  recordAuditLog({
    actorId: params.actor.userId,
    actorName: params.actor.fullName,
    actorRole: params.actor.role,
    action: status === 'pending' ? 'APPOINTMENT_REQUESTED' : 'APPOINTMENT_BOOKED',
    resourceType: 'appointment',
    resourceId: appointmentId,
    details: `${status === 'pending' ? 'Requested' : 'Booked'} appointment ${appointmentRef} for patient ${patient.full_name} (${patient.patient_id}) with ${doctor.name} on ${params.appointmentDate} ${params.appointmentTime}`,
    ipAddress: params.ipAddress,
  });

  return getAppointmentById(appointmentId);
}

export function updateAppointmentStatus(params: {
  appointmentId: string;
  newStatus: AppointmentStatus;
  actor: AuthUser;
  notes?: string;
  ipAddress?: string;
}): any {
  const current = db.prepare(`SELECT * FROM appointments WHERE id = ?`).get(params.appointmentId) as any;
  if (!current) {
    throw new Error('Appointment not found.');
  }

  const oldStatus = current.status as AppointmentStatus;

  // Validate allowed state transitions
  const validTransitions: Record<AppointmentStatus, AppointmentStatus[]> = {
    pending: ['confirmed', 'declined', 'cancelled'],
    declined: [], // terminal
    booked: ['confirmed', 'checked_in', 'cancelled', 'no_show'],
    confirmed: ['checked_in', 'cancelled', 'no_show'],
    checked_in: ['in_consultation', 'cancelled', 'no_show'],
    in_consultation: ['completed', 'cancelled'],
    completed: [], // terminal
    cancelled: [], // terminal
    no_show: [], // terminal
  };

  if (!validTransitions[oldStatus].includes(params.newStatus)) {
    throw new Error(
      `Invalid appointment transition: Cannot change status from '${oldStatus}' to '${params.newStatus}'.`
    );
  }

  // Role authorization for specific transitions
  if (oldStatus === 'pending' && params.newStatus !== 'cancelled') {
    throw new Error('Use accept or decline to answer an appointment request.');
  }
  if (params.newStatus === 'completed' && params.actor.role !== 'doctor') {
    throw new Error('Only a doctor can mark an appointment consultation as completed.');
  }

  if (params.newStatus === 'in_consultation' && !['doctor', 'receptionist'].includes(params.actor.role)) {
    throw new Error('Only clinical staff or doctor can start a consultation.');
  }

  if (params.actor.role === 'patient' && params.newStatus !== 'cancelled') {
    throw new Error('Patients may only request cancellation of their booked appointments.');
  }

  const now = new Date().toISOString();
  let queueNumber = current.queue_number;
  let checkInTime = current.check_in_time;

  // When marking checked_in, compute next queue number for this doctor today
  if (params.newStatus === 'checked_in' && !current.check_in_time) {
    checkInTime = now;
    const maxQueue = db.prepare(`
      SELECT MAX(queue_number) as maxQueue FROM appointments
      WHERE doctor_id = ? AND appointment_date = ?
    `).get(current.doctor_id, current.appointment_date) as { maxQueue: number | null };

    queueNumber = (maxQueue.maxQueue || 0) + 1;
  }

  const updatedNotes = params.notes
    ? current.notes ? `${current.notes}\n[${params.newStatus.toUpperCase()}]: ${params.notes}` : params.notes
    : current.notes;

  db.prepare(`
    UPDATE appointments
    SET status = ?, queue_number = ?, check_in_time = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(params.newStatus, queueNumber, checkInTime, updatedNotes, now, params.appointmentId);

  recordAuditLog({
    actorId: params.actor.userId,
    actorName: params.actor.fullName,
    actorRole: params.actor.role,
    action: 'APPOINTMENT_STATUS_CHANGED',
    resourceType: 'appointment',
    resourceId: params.appointmentId,
    details: `Status transitioned from '${oldStatus}' to '${params.newStatus}'. Queue #${queueNumber || 'N/A'}.`,
    ipAddress: params.ipAddress,
  });

  return getAppointmentById(params.appointmentId);
}

/** Appointment row with patient, doctor and redirect details, as the app shows it. */
export const APPOINTMENT_SELECT = `
  SELECT
    a.*,
    p.full_name as patient_name,
    p.phone as patient_phone,
    p.dob as patient_dob,
    p.gender as patient_gender,
    p.allergies as patient_allergies,
    p.blood_group as patient_blood_group,
    d.name as doctor_name,
    d.specialty as doctor_specialty,
    d.room_number as doctor_room,
    (SELECT d2.name FROM appointments a2 JOIN doctor_profiles d2 ON d2.doctor_id = a2.doctor_id WHERE a2.id = a.reassigned_from) as redirected_from_doctor,
    (SELECT a2.decline_reason FROM appointments a2 WHERE a2.id = a.reassigned_from) as redirected_from_reason,
    (SELECT d2.name FROM appointments a2 JOIN doctor_profiles d2 ON d2.doctor_id = a2.doctor_id WHERE a2.id = a.reassigned_to) as redirected_to_doctor
  FROM appointments a
  JOIN patient_profiles p ON a.patient_id = p.patient_id
  JOIN doctor_profiles d ON a.doctor_id = d.doctor_id
`;

export function getAppointmentById(id: string): any {
  return db.prepare(`${APPOINTMENT_SELECT} WHERE a.id = ?`).get(id);
}

function notify(userId: string | undefined, title: string, message: string) {
  if (!userId) return;
  db.prepare(
    `INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at) VALUES (?, ?, ?, ?, 'appointment', 0, ?)`
  ).run(`notif-${crypto.randomUUID()}`, userId, title, message, new Date().toISOString());
}

/** Doctors who already declined this request, following the chain of redirects back. */
function doctorsWhoDeclined(appointment: any): string[] {
  const ids: string[] = [appointment.doctor_id];
  let prevId = appointment.reassigned_from;
  for (let i = 0; prevId && i < 20; i++) {
    const prev = db.prepare(`SELECT doctor_id, reassigned_from FROM appointments WHERE id = ?`).get(prevId) as any;
    if (!prev) break;
    ids.push(prev.doctor_id);
    prevId = prev.reassigned_from;
  }
  return ids;
}

export interface RequestResponse {
  appointment: any;
  /** When a doctor declines, the new request the assistant sent to another doctor (if one was free). */
  redirectedTo: any | null;
}

/**
 * The doctor answers a patient's request. Accepting confirms it. Declining frees the slot and the
 * assistant immediately passes the request to the best other doctor (same specialty first).
 */
export function respondToRequest(params: {
  appointmentId: string;
  decision: 'accept' | 'decline';
  reason?: string;
  actor: AuthUser;
  ipAddress?: string;
}): RequestResponse {
  const apt = getAppointmentById(params.appointmentId);
  if (!apt) throw new Error('Appointment not found.');
  if (params.actor.role === 'doctor' && apt.doctor_id !== params.actor.doctorId) {
    throw new Error('This request was sent to another doctor.');
  }
  if (apt.status !== 'pending') {
    throw new Error('This request has already been answered.');
  }

  const patient = db.prepare(`SELECT user_id FROM patient_profiles WHERE patient_id = ?`).get(apt.patient_id) as any;
  const now = new Date().toISOString();

  if (params.decision === 'accept') {
    db.prepare(`UPDATE appointments SET status = 'confirmed', updated_at = ? WHERE id = ?`).run(now, apt.id);
    notify(patient?.user_id, 'Appointment confirmed', `${apt.doctor_name} confirmed your appointment on ${apt.appointment_date} at ${apt.appointment_time}.`);
    recordAuditLog({
      actorId: params.actor.userId,
      actorName: params.actor.fullName,
      actorRole: params.actor.role,
      action: 'REQUEST_ACCEPTED',
      resourceType: 'appointment',
      resourceId: apt.id,
      details: `${apt.doctor_name} accepted ${apt.appointment_ref} for ${apt.patient_name}`,
      ipAddress: params.ipAddress,
    });
    return { appointment: getAppointmentById(apt.id), redirectedTo: null };
  }

  const reason = params.reason?.trim().slice(0, 300) || null;
  db.prepare(`UPDATE appointments SET status = 'declined', decline_reason = ?, updated_at = ? WHERE id = ?`).run(reason, now, apt.id);
  recordAuditLog({
    actorId: params.actor.userId,
    actorName: params.actor.fullName,
    actorRole: params.actor.role,
    action: 'REQUEST_DECLINED',
    resourceType: 'appointment',
    resourceId: apt.id,
    details: `${apt.doctor_name} declined ${apt.appointment_ref} for ${apt.patient_name}${reason ? `: ${reason}` : ''}`,
    ipAddress: params.ipAddress,
  });

  // Redirect: find the best other doctor and send them the request.
  const target = findRedirectTarget({
    declinedSpecialty: apt.doctor_specialty,
    reason: apt.reason,
    date: apt.appointment_date,
    time: apt.appointment_time,
    excludeDoctorIds: doctorsWhoDeclined(apt),
  });

  let redirected: any = null;
  if (target) {
    try {
      redirected = bookAppointment({
        patientId: apt.patient_id,
        doctorId: target.doctor.doctor_id,
        appointmentType: apt.appointment_type,
        appointmentDate: target.date,
        appointmentTime: target.time,
        bookingSource: 'ai_redirect',
        reason: apt.reason || undefined,
        actor: ASSISTANT_ACTOR,
        initialStatus: 'pending',
        reassignedFrom: apt.id,
      });
      db.prepare(`UPDATE appointments SET reassigned_to = ? WHERE id = ?`).run(redirected.id, apt.id);
    } catch (e: any) {
      console.warn('[redirect] could not redirect', apt.appointment_ref, e?.message);
      redirected = null;
    }
  }

  if (redirected) {
    notify(
      patient?.user_id,
      'Request moved to another doctor',
      `${apt.doctor_name} couldn't take your request, so we sent it to ${redirected.doctor_name} (${redirected.doctor_specialty}) for ${redirected.appointment_date} at ${redirected.appointment_time}.`
    );
  } else {
    notify(patient?.user_id, 'Request declined', `${apt.doctor_name} couldn't take your request and no other doctor was free. Please choose another time.`);
  }

  return { appointment: getAppointmentById(apt.id), redirectedTo: redirected };
}
