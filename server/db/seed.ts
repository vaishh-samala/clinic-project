import crypto from 'crypto';
import { db, initDatabase } from './database.js';
import { normalizePhone } from '../services/authService.js';
import { addDays, localDateString } from '../utils/dates.js';

export const isDemoMode = () => process.env.DEMO_MODE === 'true';

/**
 * Prepares a fresh database: default clinic settings and a single admin account.
 * Everything else (doctors, front-desk staff, opening hours, patients) is created
 * through the app. Safe to call on every start: it does nothing once set up.
 */
export function seedData() {
  initDatabase();

  const now = new Date().toISOString();

  const hasSettings = db.prepare('SELECT COUNT(*) AS count FROM clinic_settings').get() as { count: number };
  if (hasSettings.count === 0) {
    db.prepare(
      `INSERT INTO clinic_settings (
        id, clinic_name, tagline, phone, email, address,
        operating_hours_open, operating_hours_close, working_days,
        booking_notice_hours, max_advance_days, cancellation_cutoff_hours,
        default_slot_duration, ai_enabled, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'clinic-settings-1',
      process.env.CLINIC_NAME || 'City Care Clinic',
      'Friendly, everyday care for the whole family',
      '',
      '',
      '',
      '09:00',
      '18:00',
      '[1,2,3,4,5,6]',
      1,
      30,
      2,
      20,
      1,
      now
    );
    console.log('Created default clinic settings. Update them in Admin → Clinic settings.');
  }

  const hasAdmin = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`).get() as { count: number };
  if (hasAdmin.count === 0) {
    const phone = normalizePhone(process.env.ADMIN_PHONE || '+15550000001');
    const name = process.env.ADMIN_NAME || 'Clinic Admin';
    const userId = 'usr-admin-1';
    db.transaction(() => {
      db.prepare(
        `INSERT INTO users (id, phone, role, full_name, status, created_at, updated_at)
         VALUES (?, ?, 'admin', ?, 'active', ?, ?)`
      ).run(userId, phone, name, now, now);
      db.prepare(
        `INSERT INTO staff_profiles (id, user_id, staff_id, name, role, department, created_at)
         VALUES (?, ?, 'STF-000', ?, 'admin', 'Administration', ?)`
      ).run('stf-admin-1', userId, name, now);
    })();
    console.log(`Created admin account. Sign in with phone ${phone}.`);
  }

  if (isDemoMode()) seedDemoData();
}

// ---------------------------------------------------------------------------
// Demo data (DEMO_MODE=true): ready-made doctors, patients and front desk so
// the whole flow can be tried with one-click sign-in. Added once, on an empty clinic.
// ---------------------------------------------------------------------------

type Hours = { days: number[]; start: string; end: string; breakStart?: string; breakEnd?: string };

const MON_SAT = [1, 2, 3, 4, 5, 6];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

const DEMO_DOCTORS: Array<{
  key: string;
  name: string;
  specialty: string;
  qualification: string;
  years: number;
  fee: number;
  room: string;
  bio: string;
  hours: Hours;
}> = [
  { key: 'ananya', name: 'Dr. Ananya Iyer', specialty: 'General Physician', qualification: 'MBBS, MD (Internal Medicine)', years: 12, fee: 500, room: '101', bio: 'Everyday illnesses, fevers, diabetes and blood pressure care.', hours: { days: EVERY_DAY, start: '08:00', end: '21:00', breakStart: '13:00', breakEnd: '14:00' } },
  { key: 'rohan', name: 'Dr. Rohan Mehta', specialty: 'General Physician', qualification: 'MBBS, DNB (Family Medicine)', years: 7, fee: 400, room: '102', bio: 'Family doctor for all ages; routine check-ups and infections.', hours: { days: EVERY_DAY, start: '09:00', end: '22:00', breakStart: '14:00', breakEnd: '15:00' } },
  { key: 'kavya', name: 'Dr. Kavya Reddy', specialty: 'Cardiologist', qualification: 'MBBS, MD, DM (Cardiology)', years: 15, fee: 900, room: '201', bio: 'Heart rhythm problems, chest discomfort and blood pressure.', hours: { days: MON_SAT, start: '09:00', end: '17:00', breakStart: '13:00', breakEnd: '14:00' } },
  { key: 'arjun', name: 'Dr. Arjun Nair', specialty: 'Cardiologist', qualification: 'MBBS, MD, DM (Cardiology)', years: 9, fee: 800, room: '202', bio: 'Preventive cardiology, cholesterol and hypertension clinics.', hours: { days: EVERY_DAY, start: '12:00', end: '21:00', breakStart: '16:00', breakEnd: '16:40' } },
  { key: 'sneha', name: 'Dr. Sneha Kapoor', specialty: 'Dermatologist', qualification: 'MBBS, MD (Dermatology)', years: 10, fee: 700, room: '203', bio: 'Skin rashes, acne, allergies and hair loss.', hours: { days: EVERY_DAY, start: '10:00', end: '20:00', breakStart: '14:00', breakEnd: '15:00' } },
  { key: 'vikram', name: 'Dr. Vikram Singh', specialty: 'Orthopedist', qualification: 'MBBS, MS (Orthopaedics)', years: 14, fee: 800, room: '301', bio: 'Back and joint pain, sports injuries and fractures.', hours: { days: MON_SAT, start: '09:00', end: '18:00', breakStart: '13:00', breakEnd: '14:00' } },
  { key: 'meera', name: 'Dr. Meera Joshi', specialty: 'Pediatrician', qualification: 'MBBS, MD (Pediatrics)', years: 11, fee: 600, room: '302', bio: 'Children from newborns to teens; growth and vaccinations.', hours: { days: MON_SAT, start: '09:00', end: '17:00', breakStart: '13:00', breakEnd: '14:00' } },
  { key: 'farhan', name: 'Dr. Farhan Ali', specialty: 'ENT Specialist', qualification: 'MBBS, MS (ENT)', years: 8, fee: 600, room: '303', bio: 'Ear, nose and throat problems, sinus and allergies.', hours: { days: MON_SAT, start: '10:00', end: '19:00', breakStart: '14:00', breakEnd: '15:00' } },
];

const DEMO_PATIENTS = [
  { key: 'priya', name: 'Priya Sharma', dob: '1992-04-14', gender: 'female', blood: 'B+', allergies: 'Penicillin', address: 'Banjara Hills, Hyderabad' },
  { key: 'rahul', name: 'Rahul Verma', dob: '1985-09-02', gender: 'male', blood: 'O+', allergies: null, address: 'Madhapur, Hyderabad' },
  { key: 'aisha', name: 'Aisha Khan', dob: '1998-11-20', gender: 'female', blood: 'A+', allergies: null, address: 'Kondapur, Hyderabad' },
];

/** Demo phone numbers: doctors +1555100XXXX, patients +1555200XXXX, front desk +15553000001. */
const doctorPhone = (i: number) => `+1555100${String(i + 1).padStart(4, '0')}`;
const patientPhone = (i: number) => `+1555200${String(i + 1).padStart(4, '0')}`;
const DESK_PHONE = '+15553000001';

export function seedDemoData() {
  const hasDoctors = db.prepare('SELECT COUNT(*) AS count FROM doctor_profiles').get() as { count: number };
  if (hasDoctors.count > 0) return;

  const now = new Date().toISOString();
  const today = localDateString();
  const user = db.prepare(
    `INSERT INTO users (id, phone, role, full_name, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)`
  );

  db.transaction(() => {
    // A clinic that is open every day, so the demo always has times to book.
    db.prepare(
      `UPDATE clinic_settings SET phone = CASE WHEN phone = '' THEN ? ELSE phone END,
         email = CASE WHEN email = '' THEN ? ELSE email END,
         address = CASE WHEN address = '' THEN ? ELSE address END,
         operating_hours_open = '08:00', operating_hours_close = '22:00', working_days = '[0,1,2,3,4,5,6]', updated_at = ?`
    ).run('+91 40 4000 1234', 'hello@citycare.example', '12 Lake View Road, Hyderabad', now);

    DEMO_DOCTORS.forEach((d, i) => {
      const userId = `usr-demo-doc-${d.key}`;
      const doctorId = `DOC-${String(i + 1).padStart(3, '0')}`;
      user.run(userId, doctorPhone(i), 'doctor', d.name, now, now);
      db.prepare(
        `INSERT INTO doctor_profiles (id, user_id, doctor_id, name, specialty, qualification, experience_years, bio, consultation_fee, room_number, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(`doc-demo-${d.key}`, userId, doctorId, d.name, d.specialty, d.qualification, d.years, d.bio, d.fee, d.room, now);
      for (const day of d.hours.days) {
        db.prepare(
          `INSERT INTO doctor_availability (id, doctor_id, day_of_week, start_time, end_time, break_start, break_end, slot_duration_minutes, max_patients, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 20, 30, 1)`
        ).run(`avl-demo-${d.key}-${day}`, doctorId, day, d.hours.start, d.hours.end, d.hours.breakStart ?? null, d.hours.breakEnd ?? null);
      }
    });

    DEMO_PATIENTS.forEach((p, i) => {
      const userId = `usr-demo-pat-${p.key}`;
      user.run(userId, patientPhone(i), 'patient', p.name, now, now);
      db.prepare(
        `INSERT INTO patient_profiles (id, user_id, patient_id, full_name, phone, dob, gender, blood_group, emergency_contact, address, allergies, consent_agreed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, ?)`
      ).run(`pat-demo-${p.key}`, userId, `PAT-DEMO-${String(i + 1).padStart(3, '0')}`, p.name, patientPhone(i), p.dob, p.gender, p.blood, p.address, p.allergies, now, now);
    });

    user.run('usr-demo-desk', DESK_PHONE, 'receptionist', 'Neha Gupta', now, now);
    db.prepare(
      `INSERT INTO staff_profiles (id, user_id, staff_id, name, role, department, created_at) VALUES ('stf-demo-desk', 'usr-demo-desk', 'STF-001', 'Neha Gupta', 'receptionist', 'Front desk', ?)`
    ).run(now);

    // A few appointments so every dashboard has something to show.
    const apt = (patient: string, doctor: string, date: string, time: string, end: string, status: string, reason: string, source = 'ai_assistant') => {
      const id = `apt-${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO appointments (id, appointment_ref, patient_id, doctor_id, appointment_type, appointment_date, appointment_time, end_time, status, booking_source, reason, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'general_checkup', ?, ?, ?, ?, ?, ?, 'seed', ?, ?)`
      ).run(id, `APT-${date.replace(/-/g, '').slice(0, 6)}-${Math.floor(1000 + Math.random() * 9000)}`, patient, doctor, date, time, end, status, source, reason, now, now);
      return id;
    };

    // Priya: a past visit (so the doctor sees history) and a request waiting for the cardiologist.
    const pastDate = addDays(today, -21);
    const past = apt('PAT-DEMO-001', 'DOC-001', pastDate, '10:00', '10:20', 'completed', 'Fever and body ache for 3 days');
    const consultId = `con-${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO consultations (id, appointment_id, patient_id, doctor_id, symptoms, vitals_json, clinical_findings, diagnosis, treatment_plan, doctor_notes, status, completed_at, created_at, updated_at)
       VALUES (?, ?, 'PAT-DEMO-001', 'DOC-001', ?, ?, ?, ?, ?, NULL, 'completed', ?, ?, ?)`
    ).run(
      consultId,
      past,
      'Fever up to 101°F with body ache for 3 days. No cough or breathlessness.',
      JSON.stringify({ bloodPressure: '118/76', heartRate: '96', temperature: '100.8' }),
      'Mild throat congestion. Chest clear.',
      'Viral fever',
      'Rest, fluids, paracetamol for fever. Review if fever lasts beyond 5 days.',
      now, now, now
    );
    db.prepare(
      `INSERT INTO prescriptions (id, consultation_id, patient_id, doctor_id, medications_json, instructions, follow_up_date, created_at)
       VALUES (?, ?, 'PAT-DEMO-001', 'DOC-001', ?, ?, NULL, ?)`
    ).run(
      `rx-${crypto.randomUUID()}`,
      consultId,
      JSON.stringify([{ name: 'Paracetamol', dosage: '650 mg', frequency: 'Every 6 hours if fever', duration: '3 days', instructions: 'After food' }]),
      'Drink plenty of fluids and rest. Come back if the fever lasts more than 5 days or you feel breathless.',
      now
    );
    apt('PAT-DEMO-001', 'DOC-003', addDays(today, 1), '10:00', '10:20', 'pending', 'Heart racing (palpitations) when climbing stairs');

    // Rahul: confirmed with the general physician today, and a request for the orthopedist.
    apt('PAT-DEMO-002', 'DOC-001', today, '18:00', '18:20', 'confirmed', 'Follow-up for blood pressure', 'patient_portal');
    apt('PAT-DEMO-002', 'DOC-006', addDays(today, 2), '11:00', '11:20', 'pending', 'Lower back pain for two weeks');
  })();

  console.log('Added demo doctors, patients and front desk (DEMO_MODE=true).');
}

/** Accounts shown on the sign-in page for one-click demo access. */
export function listDemoAccounts() {
  return db
    .prepare(
      `SELECT u.id AS userId, u.full_name AS name, u.role, u.phone,
         COALESCE(d.specialty, CASE u.role WHEN 'patient' THEN 'Patient' WHEN 'receptionist' THEN 'Front desk' ELSE 'Clinic admin' END) AS detail
       FROM users u LEFT JOIN doctor_profiles d ON d.user_id = u.id
       WHERE u.status = 'active' AND (u.id LIKE 'usr-demo-%' OR u.id = 'usr-admin-1')
       ORDER BY CASE u.role WHEN 'patient' THEN 1 WHEN 'doctor' THEN 2 WHEN 'receptionist' THEN 3 ELSE 4 END, u.id`
    )
    .all() as Array<{ userId: string; name: string; role: string; phone: string; detail: string }>;
}

// Allow `npm run seed`
if (process.argv[1]?.endsWith('seed.ts')) {
  seedData();
}
