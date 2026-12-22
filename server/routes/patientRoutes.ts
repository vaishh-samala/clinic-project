import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { authenticateToken, requireRoles, requirePatientSelfOrStaff } from '../middleware/auth.js';
import { normalizePhone } from '../services/authService.js';
import { recordAuditLog } from '../services/auditService.js';
import crypto from 'crypto';

const router = Router();

// Search patients (Staff only)
router.get('/', authenticateToken, requireRoles('receptionist', 'doctor', 'admin'), (req: Request, res: Response) => {
  try {
    const q = req.query.q ? String(req.query.q).trim() : '';
    let patients;

    if (!q) {
      patients = db.prepare(`
        SELECT p.*, u.status as account_status
        FROM patient_profiles p
        JOIN users u ON p.user_id = u.id
        ORDER BY p.created_at DESC
        LIMIT 50
      `).all();
    } else {
      const cleaned = q.replace(/[\s\(\)\-\.]/g, '');
      patients = db.prepare(`
        SELECT p.*, u.status as account_status
        FROM patient_profiles p
        JOIN users u ON p.user_id = u.id
        WHERE p.patient_id LIKE ? OR p.full_name LIKE ? OR p.phone LIKE ?
        ORDER BY p.full_name ASC
        LIMIT 50
      `).all(`%${q}%`, `%${q}%`, `%${cleaned}%`);
    }

    res.json({ patients });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Register Walk-In Patient (Receptionist/Admin only)
router.post('/walkin', authenticateToken, requireRoles('receptionist', 'admin'), (req: Request, res: Response) => {
  try {
    const { fullName, phone: rawPhone, dob, gender, bloodGroup, emergencyContact, address, allergies } = req.body;

    if (!fullName || !rawPhone || !dob || !gender) {
      res.status(400).json({ error: 'Full name, phone, date of birth, and gender are required.' });
      return;
    }

    const phone = normalizePhone(rawPhone);

    // Prevent duplicate registration
    const existing = db.prepare(`
      SELECT p.* FROM patient_profiles p
      JOIN users u ON p.user_id = u.id
      WHERE p.phone = ?
    `).get(phone) as any;

    if (existing) {
      res.status(409).json({
        error: `Patient already registered with phone ${phone}. Patient ID: ${existing.patient_id} (${existing.full_name}).`,
        existingPatient: existing,
      });
      return;
    }

    const userId = `usr-pat-${crypto.randomUUID()}`;
    const dateStr = new Date().toISOString().slice(0, 7).replace('-', '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
    const patientId = `PAT-${dateStr}-${randomSuffix}`;
    const profileId = `prof-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const transaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, phone, role, full_name, status, created_at, updated_at)
        VALUES (?, ?, 'patient', ?, 'active', ?, ?)
      `).run(userId, phone, fullName.trim(), now, now);

      db.prepare(`
        INSERT INTO patient_profiles (
          id, user_id, patient_id, full_name, phone, dob, gender,
          blood_group, emergency_contact, address, allergies, consent_agreed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        profileId,
        userId,
        patientId,
        fullName.trim(),
        phone,
        dob,
        gender,
        bloodGroup || null,
        emergencyContact || null,
        address || null,
        allergies || null,
        now
      );
    });

    transaction();

    const created = db.prepare(`SELECT * FROM patient_profiles WHERE patient_id = ?`).get(patientId);

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: req.user!.role,
      action: 'WALKIN_PATIENT_REGISTERED',
      resourceType: 'patient',
      resourceId: patientId,
      details: `Walk-in patient registered: ${fullName} (${patientId}) by receptionist ${req.user!.fullName}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ patient: created });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Get Patient Details (Authorized Self or Staff)
router.get('/:patientId', authenticateToken, requirePatientSelfOrStaff('patientId'), (req: Request, res: Response) => {
  try {
    const patient = db.prepare(`
      SELECT p.*, u.status as account_status, u.created_at as account_created_at
      FROM patient_profiles p
      JOIN users u ON p.user_id = u.id
      WHERE p.patient_id = ?
    `).get(String(req.params.patientId));

    if (!patient) {
      res.status(404).json({ error: 'Patient record not found.' });
      return;
    }

    res.json({ patient });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update Patient Profile
router.put('/:patientId', authenticateToken, requirePatientSelfOrStaff('patientId'), (req: Request, res: Response) => {
  try {
    const { emergencyContact, address, allergies, bloodGroup } = req.body;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE patient_profiles
      SET emergency_contact = ?, address = ?, allergies = ?, blood_group = ?, updated_at = ?
      WHERE patient_id = ?
    `).run(
      emergencyContact || null,
      address || null,
      allergies || null,
      bloodGroup || null,
      now,
      String(req.params.patientId)
    );

    const updated = db.prepare(`SELECT * FROM patient_profiles WHERE patient_id = ?`).get(String(req.params.patientId));

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: req.user!.role,
      action: 'PATIENT_PROFILE_UPDATED',
      resourceType: 'patient',
      resourceId: String(req.params.patientId),
      details: `Updated profile details for patient ${String(req.params.patientId)}`,
      ipAddress: req.ip,
    });

    res.json({ patient: updated });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Get Patient's Clinical History (Authorized Self or Doctor/Staff)
router.get('/:patientId/history', authenticateToken, requirePatientSelfOrStaff('patientId'), (req: Request, res: Response) => {
  try {
    const consultations = db.prepare(`
      SELECT
        c.*,
        a.appointment_date,
        a.appointment_time,
        a.appointment_type,
        a.reason as visit_reason,
        d.name as doctor_name,
        d.specialty as doctor_specialty,
        d.room_number as doctor_room
      FROM consultations c
      JOIN appointments a ON c.appointment_id = a.id
      JOIN doctor_profiles d ON c.doctor_id = d.doctor_id
      WHERE c.patient_id = ?
      ORDER BY a.appointment_date DESC, a.appointment_time DESC
    `).all(String(req.params.patientId));

    const prescriptions = db.prepare(`
      SELECT
        p.*,
        d.name as doctor_name,
        d.specialty as doctor_specialty
      FROM prescriptions p
      JOIN doctor_profiles d ON p.doctor_id = d.doctor_id
      WHERE p.patient_id = ?
      ORDER BY p.created_at DESC
    `).all(String(req.params.patientId));

    res.json({ consultations, prescriptions });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get Patient Medical Documents (Released for patient, or all for doctor)
router.get('/:patientId/documents', authenticateToken, requirePatientSelfOrStaff('patientId'), (req: Request, res: Response) => {
  try {
    let query = `
      SELECT m.*, d.name as doctor_name
      FROM medical_documents m
      LEFT JOIN doctor_profiles d ON m.author_id = d.doctor_id
      WHERE m.patient_id = ?
    `;

    // Patients can only see released documents
    if (req.user!.role === 'patient') {
      query += ` AND m.release_status = 'released'`;
    }

    query += ` ORDER BY m.created_at DESC`;

    const documents = db.prepare(query).all(String(req.params.patientId));
    res.json({ documents });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

