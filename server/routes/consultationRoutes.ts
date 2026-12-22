import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { authenticateToken, requireRoles } from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';
import crypto from 'crypto';

const router = Router();

// Save Consultation & Mark Completed (Doctor only)
router.post('/', authenticateToken, requireRoles('doctor'), (req: Request, res: Response) => {
  try {
    const {
      appointmentId,
      symptoms,
      vitals,
      clinicalFindings,
      diagnosis,
      treatmentPlan,
      doctorNotes,
      medications,
      instructions,
      followUpDate,
    } = req.body;

    if (!appointmentId || !symptoms || !clinicalFindings || !diagnosis || !treatmentPlan) {
      res.status(400).json({
        error: 'Appointment ID, symptoms, clinical findings, diagnosis, and treatment plan are required.',
      });
      return;
    }

    const appointment = db.prepare(`SELECT * FROM appointments WHERE id = ?`).get(appointmentId) as any;
    if (!appointment) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    if (['completed', 'cancelled', 'no_show', 'declined', 'pending'].includes(appointment.status)) {
      res.status(409).json({ error: appointment.status === 'pending' ? 'Accept this request before starting the visit.' : `This appointment is already ${appointment.status.replace('_', '-')}.` });
      return;
    }

    // Verify doctor attribution: doctor must be assigned to this appointment
    if (appointment.doctor_id !== req.user!.doctorId) {
      res.status(403).json({
        error: 'Unauthorized: You may only record clinical consultations for appointments assigned to you.',
      });
      return;
    }

    const doctorProfile = db.prepare(`SELECT * FROM doctor_profiles WHERE doctor_id = ?`).get(req.user!.doctorId) as any;

    const consultationId = `cns-${crypto.randomUUID()}`;
    const prescriptionId = `rx-${crypto.randomUUID()}`;
    const documentId = `doc-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const transaction = db.transaction(() => {
      // 1. Create or replace consultation
      db.prepare(`
        INSERT INTO consultations (
          id, appointment_id, patient_id, doctor_id, symptoms, vitals_json,
          clinical_findings, diagnosis, treatment_plan, doctor_notes, status,
          completed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)
      `).run(
        consultationId,
        appointmentId,
        appointment.patient_id,
        req.user!.doctorId,
        symptoms,
        vitals ? JSON.stringify(vitals) : null,
        clinicalFindings,
        diagnosis,
        treatmentPlan,
        doctorNotes || null,
        now,
        now,
        now
      );

      // 2. Create prescription if medications are present
      const hasMeds = Array.isArray(medications) && medications.length > 0;
      if (hasMeds || instructions || followUpDate) {
        db.prepare(`
          INSERT INTO prescriptions (
            id, consultation_id, patient_id, doctor_id, medications_json, instructions, follow_up_date, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          prescriptionId,
          consultationId,
          appointment.patient_id,
          req.user!.doctorId,
          JSON.stringify(hasMeds ? medications : []),
          instructions || '',
          followUpDate || null,
          now
        );
      }

      // 3. Mark appointment as completed
      db.prepare(`
        UPDATE appointments
        SET status = 'completed', updated_at = ?
        WHERE id = ?
      `).run(now, appointmentId);

      // 4. Create released Visit Summary Document for the patient
      const summaryContent = `Consultation with ${doctorProfile.name} (${doctorProfile.specialty}) on ${appointment.appointment_date}.\nDiagnosis: ${diagnosis}.\nTreatment Plan: ${treatmentPlan}.\nPrescriptions: ${medications?.length || 0} medication(s) prescribed.`;

      db.prepare(`
        INSERT INTO medical_documents (
          id, patient_id, consultation_id, title, doc_type, content_summary,
          release_status, released_at, author_id, created_at
        ) VALUES (?, ?, ?, ?, 'visit_summary', ?, 'released', ?, ?, ?)
      `).run(
        documentId,
        appointment.patient_id,
        consultationId,
        `Visit Summary: ${diagnosis}`,
        summaryContent,
        now,
        req.user!.doctorId,
        now
      );

      // 5. Patient notification
      const patient = db.prepare(`SELECT user_id, full_name FROM patient_profiles WHERE patient_id = ?`).get(appointment.patient_id) as any;
      if (patient) {
        db.prepare(`
          INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at)
          VALUES (?, ?, ?, ?, 'clinical', 0, ?)
        `).run(
          `notif-${crypto.randomUUID()}`,
          patient.user_id,
          'Consultation Completed & Summary Released',
          `Your visit summary and prescription from ${doctorProfile.name} are now available in your patient records.`,
          now
        );
      }
    });

    transaction();

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'doctor',
      action: 'CONSULTATION_COMPLETED',
      resourceType: 'consultation',
      resourceId: consultationId,
      details: `Completed consultation for patient ${appointment.patient_id} on appointment ${appointment.appointment_ref}. Diagnosis: ${diagnosis}`,
      ipAddress: req.ip,
    });

    const consultation = db.prepare(`SELECT * FROM consultations WHERE id = ?`).get(consultationId);
    res.status(201).json({
      consultation,
      prescriptionId: (Array.isArray(medications) && medications.length > 0) || instructions || followUpDate ? prescriptionId : null,
      documentId,
      message: 'Consultation recorded and appointment completed successfully.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Get consultation by Appointment ID
router.get('/by-appointment/:appointmentId', authenticateToken, (req: Request, res: Response) => {
  try {
    const consultation = db.prepare(`
      SELECT
        c.*,
        a.appointment_date,
        a.appointment_time,
        a.appointment_type,
        a.appointment_ref,
        d.name as doctor_name,
        d.specialty as doctor_specialty,
        d.room_number as doctor_room,
        p.full_name as patient_name,
        p.dob as patient_dob
      FROM consultations c
      JOIN appointments a ON c.appointment_id = a.id
      JOIN doctor_profiles d ON c.doctor_id = d.doctor_id
      JOIN patient_profiles p ON c.patient_id = p.patient_id
      WHERE c.appointment_id = ?
    `).get(String(req.params.appointmentId)) as any;

    if (!consultation) {
      res.status(404).json({ error: 'No consultation recorded for this appointment.' });
      return;
    }

    // Role check: patient can only view their own
    if (req.user!.role === 'patient' && consultation.patient_id !== req.user!.patientId) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const prescription = db.prepare(`
      SELECT * FROM prescriptions WHERE consultation_id = ?
    `).get(consultation.id);

    res.json({ consultation, prescription });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

