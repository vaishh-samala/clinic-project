import { localDateString } from '../utils/dates.js';
import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { authenticateToken, requireRoles } from '../middleware/auth.js';
import {
  bookAppointment,
  updateAppointmentStatus,
  getAppointmentById,
  respondToRequest,
  APPOINTMENT_SELECT,
} from '../services/appointmentService.js';
import { recordAuditLog } from '../services/auditService.js';

const router = Router();

// List appointments with role-aware filtering
router.get('/', authenticateToken, (req: Request, res: Response) => {
  try {
    const { patientId, doctorId, date, status, todayQueue } = req.query;
    let conditions: string[] = [];
    let params: any[] = [];

    // Role-based restrictions:
    if (req.user!.role === 'patient') {
      if (!req.user!.patientId) {
        res.json({ appointments: [] });
        return;
      }
      conditions.push('a.patient_id = ?');
      params.push(req.user!.patientId);
    } else if (req.user!.role === 'doctor') {
      // Doctor views their own appointments by default unless an explicit doctorId is passed by admin
      const effectiveDoctorId = (doctorId as string) || req.user!.doctorId;
      if (effectiveDoctorId) {
        conditions.push('a.doctor_id = ?');
        params.push(effectiveDoctorId);
      }
    } else {
      // Receptionist / Admin can filter by any patientId or doctorId
      if (patientId) {
        conditions.push('a.patient_id = ?');
        params.push(patientId);
      }
      if (doctorId) {
        conditions.push('a.doctor_id = ?');
        params.push(doctorId);
      }
    }

    if (date) {
      conditions.push('a.appointment_date = ?');
      params.push(date);
    }

    if (status) {
      conditions.push('a.status = ?');
      params.push(status);
    }

    if (todayQueue === 'true') {
      const today = localDateString();
      conditions.push('a.appointment_date = ?');
      params.push(today);
      conditions.push("a.status IN ('checked_in', 'in_consultation', 'confirmed', 'booked', 'pending')");
    }

    let query = APPOINTMENT_SELECT;

    if (conditions.length > 0) {
      query += ` WHERE ` + conditions.join(' AND ');
    }

    query += ` ORDER BY a.appointment_date DESC, a.queue_number ASC, a.appointment_time ASC`;

    const appointments = db.prepare(query).all(...params);
    res.json({ appointments });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get appointment by ID
router.get('/:id', authenticateToken, (req: Request, res: Response) => {
  try {
    const appointment = getAppointmentById(String(req.params.id));
    if (!appointment) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    // Patient can only view their own appointment
    if (req.user!.role === 'patient' && appointment.patient_id !== req.user!.patientId) {
      res.status(403).json({ error: 'Access denied: You can only view your own appointments.' });
      return;
    }

    // Doctor can only view appointments assigned to them unless admin
    if (req.user!.role === 'doctor' && appointment.doctor_id !== req.user!.doctorId) {
      res.status(403).json({ error: 'Access denied: You can only view appointments assigned to you.' });
      return;
    }

    res.json({ appointment });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Book appointment
router.post('/', authenticateToken, (req: Request, res: Response) => {
  try {
    let patientId = req.body.patientId;

    // If patient is booking, enforce self patientId
    if (req.user!.role === 'patient') {
      if (!req.user!.patientId) {
        res.status(400).json({ error: 'Patient profile not found for this user account.' });
        return;
      }
      patientId = req.user!.patientId;
    } else if (!patientId) {
      res.status(400).json({ error: 'Patient ID is required.' });
      return;
    }

    const { doctorId, appointmentType, appointmentDate, appointmentTime, reason, notes, bookingSource } = req.body;

    if (!doctorId || !appointmentDate || !appointmentTime) {
      res.status(400).json({ error: 'Doctor, appointment date, and time slot are required.' });
      return;
    }

    const appointment = bookAppointment({
      patientId,
      doctorId,
      appointmentType: appointmentType || 'general_checkup',
      appointmentDate,
      appointmentTime,
      bookingSource: bookingSource || (req.user!.role === 'patient' ? 'patient_portal' : 'reception_walkin'),
      reason,
      notes,
      actor: req.user!,
      ipAddress: req.ip,
    });

    res.status(201).json({ appointment });
  } catch (err: any) {
    const status = err.message?.includes('already booked') ? 409 : 400;
    res.status(status).json({ error: err.message });
  }
});

// Update appointment status
router.patch('/:id/status', authenticateToken, (req: Request, res: Response) => {
  try {
    const { status, notes } = req.body;
    if (!status) {
      res.status(400).json({ error: 'Status is required.' });
      return;
    }

    const updated = updateAppointmentStatus({
      appointmentId: String(req.params.id),
      newStatus: status,
      actor: req.user!,
      notes,
      ipAddress: req.ip,
    });

    res.json({ appointment: updated });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Doctor answers a patient's request: accept, or decline (the assistant then redirects it)
router.post('/:id/respond', authenticateToken, requireRoles('doctor', 'admin'), (req: Request, res: Response) => {
  try {
    const { decision, reason } = req.body || {};
    if (decision !== 'accept' && decision !== 'decline') {
      res.status(400).json({ error: 'Decision must be accept or decline.' });
      return;
    }
    const result = respondToRequest({
      appointmentId: String(req.params.id),
      decision,
      reason: typeof reason === 'string' ? reason : undefined,
      actor: req.user!,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err: any) {
    const status = /not found/i.test(err.message) ? 404 : /another doctor/.test(err.message) ? 403 : /already been answered/.test(err.message) ? 409 : 400;
    res.status(status).json({ error: err.message });
  }
});

// Cancel appointment
router.post('/:id/cancel', authenticateToken, (req: Request, res: Response) => {
  try {
    const { reason } = req.body;
    const appointment = getAppointmentById(String(req.params.id));
    if (!appointment) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    if (req.user!.role === 'patient' && appointment.patient_id !== req.user!.patientId) {
      res.status(403).json({ error: 'Access denied: You can only cancel your own appointments.' });
      return;
    }

    const updated = updateAppointmentStatus({
      appointmentId: String(req.params.id),
      newStatus: 'cancelled',
      actor: req.user!,
      notes: reason ? `Cancellation reason: ${reason}` : undefined,
      ipAddress: req.ip,
    });

    res.json({ appointment: updated, message: 'Appointment cancelled successfully.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

