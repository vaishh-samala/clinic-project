import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

dotenv.config();

const dbPath = process.env.DATABASE_PATH || path.resolve(process.cwd(), 'clinic.db');

export const db: Database.Database = new Database(dbPath);

// Enable WAL mode for high concurrency and immediate durable writes
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  migrateAppointmentsTable();
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('patient', 'receptionist', 'doctor', 'admin')),
      full_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'suspended')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patient_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      dob TEXT NOT NULL,
      gender TEXT NOT NULL CHECK(gender IN ('male', 'female', 'other', 'prefer_not_to_say')),
      blood_group TEXT,
      emergency_contact TEXT,
      address TEXT,
      allergies TEXT,
      consent_agreed INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS doctor_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      qualification TEXT NOT NULL,
      experience_years INTEGER NOT NULL DEFAULT 0,
      bio TEXT,
      consultation_fee REAL NOT NULL DEFAULT 0,
      room_number TEXT NOT NULL DEFAULT '101',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      staff_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('receptionist', 'admin')),
      department TEXT NOT NULL DEFAULT 'General',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doctor_availability (
      id TEXT PRIMARY KEY,
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(doctor_id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 0 AND 6),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      break_start TEXT,
      break_end TEXT,
      slot_duration_minutes INTEGER NOT NULL DEFAULT 20,
      max_patients INTEGER DEFAULT 20,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS clinic_settings (
      id TEXT PRIMARY KEY,
      clinic_name TEXT NOT NULL,
      tagline TEXT,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      address TEXT NOT NULL,
      operating_hours_open TEXT NOT NULL DEFAULT '08:00',
      operating_hours_close TEXT NOT NULL DEFAULT '20:00',
      working_days TEXT NOT NULL DEFAULT '[1,2,3,4,5,6]',
      booking_notice_hours INTEGER NOT NULL DEFAULT 1,
      max_advance_days INTEGER NOT NULL DEFAULT 30,
      cancellation_cutoff_hours INTEGER NOT NULL DEFAULT 2,
      default_slot_duration INTEGER NOT NULL DEFAULT 20,
      ai_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      appointment_ref TEXT UNIQUE NOT NULL,
      patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id),
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(doctor_id),
      appointment_type TEXT NOT NULL,
      appointment_date TEXT NOT NULL,
      appointment_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'booked', 'confirmed', 'declined', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show')),
      booking_source TEXT NOT NULL DEFAULT 'patient_portal',
      reason TEXT,
      queue_number INTEGER,
      check_in_time TEXT,
      notes TEXT,
      decline_reason TEXT,
      reassigned_from TEXT,
      reassigned_to TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consultations (
      id TEXT PRIMARY KEY,
      appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id),
      patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id),
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(doctor_id),
      symptoms TEXT NOT NULL,
      vitals_json TEXT,
      clinical_findings TEXT NOT NULL,
      diagnosis TEXT NOT NULL,
      treatment_plan TEXT NOT NULL,
      doctor_notes TEXT,
      status TEXT NOT NULL DEFAULT 'completed',
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id TEXT PRIMARY KEY,
      consultation_id TEXT NOT NULL REFERENCES consultations(id),
      patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id),
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(doctor_id),
      medications_json TEXT NOT NULL,
      instructions TEXT NOT NULL,
      follow_up_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medical_documents (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patient_profiles(patient_id),
      consultation_id TEXT REFERENCES consultations(id),
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      content_summary TEXT NOT NULL,
      release_status TEXT NOT NULL DEFAULT 'released' CHECK(release_status IN ('pending_release', 'released')),
      released_at TEXT,
      author_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      details TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_verifications (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      otp_code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Create Indexes
    CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
    CREATE INDEX IF NOT EXISTS idx_patients_phone ON patient_profiles(phone);
    CREATE INDEX IF NOT EXISTS idx_patients_pid ON patient_profiles(patient_id);
    CREATE INDEX IF NOT EXISTS idx_appointments_date_doc ON appointments(appointment_date, doctor_id);
    CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
    CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status);
    CREATE INDEX IF NOT EXISTS idx_consultations_patient ON consultations(patient_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at);
  `);
}


/**
 * Older databases were created before doctors could accept or decline requests.
 * Rebuild the appointments table with the new statuses and columns, keeping every row.
 */
function migrateAppointmentsTable() {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'appointments'`).get() as { sql: string } | undefined;
  if (!row || row.sql.includes("'pending'")) return;

  const oldColumns = (db.prepare(`PRAGMA table_info(appointments)`).all() as Array<{ name: string }>).map((c) => c.name);
  const createSql = row.sql
    .replace(/CREATE TABLE "?appointments"?/, 'CREATE TABLE appointments_new')
    .replace(/status TEXT NOT NULL DEFAULT 'booked' CHECK\(status IN \([^)]*\)\)/, `status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'booked', 'confirmed', 'declined', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show'))`)
    .replace(/notes TEXT,/, 'notes TEXT,\n      decline_reason TEXT,\n      reassigned_from TEXT,\n      reassigned_to TEXT,');

  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(createSql);
    const cols = oldColumns.join(', ');
    db.exec(`INSERT INTO appointments_new (${cols}) SELECT ${cols} FROM appointments`);
    db.exec(`DROP TABLE appointments`);
    db.exec(`ALTER TABLE appointments_new RENAME TO appointments`);
  })();
  db.pragma('foreign_keys = ON');
  console.log('Updated the appointments table for doctor accept/decline.');
}
