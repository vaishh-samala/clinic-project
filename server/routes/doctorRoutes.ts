import { localDateString } from '../utils/dates.js';
import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { getDoctorAvailableSlots } from '../services/appointmentService.js';
import { authenticateToken, requireRoles } from '../middleware/auth.js';

const router = Router();

// List all active doctors (Public)
router.get('/', (req: Request, res: Response) => {
  try {
    const doctors = db.prepare(`
      SELECT
        d.*,
        u.phone,
        u.status as user_status
      FROM doctor_profiles d
      JOIN users u ON d.user_id = u.id
      WHERE d.is_active = 1 AND u.status = 'active'
      ORDER BY d.name ASC
    `).all();

    res.json({ doctors });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get single doctor details
router.get('/:doctorId', (req: Request, res: Response) => {
  try {
    const doctor = db.prepare(`
      SELECT d.*, u.phone
      FROM doctor_profiles d
      JOIN users u ON d.user_id = u.id
      WHERE d.doctor_id = ?
    `).get(String(req.params.doctorId));

    if (!doctor) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }

    res.json({ doctor });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get available slots for a doctor on a specific date (Public / Booking)
router.get('/:doctorId/slots', (req: Request, res: Response) => {
  try {
    const date = req.query.date as string;
    if (!date) {
      res.status(400).json({ error: 'Date query parameter (YYYY-MM-DD) is required.' });
      return;
    }

    const slots = getDoctorAvailableSlots(String(req.params.doctorId), date);
    res.json({ doctorId: String(req.params.doctorId), date, slots });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Get doctor availability schedule
router.get('/:doctorId/schedule', (req: Request, res: Response) => {
  try {
    const availability = db.prepare(`
      SELECT * FROM doctor_availability
      WHERE doctor_id = ? AND is_active = 1
      ORDER BY day_of_week ASC
    `).all(String(req.params.doctorId));

    res.json({ schedule: availability });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get Doctor Queue for Today
router.get('/:doctorId/queue', authenticateToken, requireRoles('doctor', 'receptionist', 'admin'), (req: Request, res: Response) => {
  try {
    const today = (req.query.date as string) || localDateString();

    const queue = db.prepare(`
      SELECT
        a.*,
        p.full_name as patient_name,
        p.phone as patient_phone,
        p.dob as patient_dob,
        p.gender as patient_gender,
        p.blood_group as patient_blood_group,
        p.allergies as patient_allergies,
        d.name as doctor_name
      FROM appointments a
      JOIN patient_profiles p ON a.patient_id = p.patient_id
      JOIN doctor_profiles d ON a.doctor_id = d.doctor_id
      WHERE a.doctor_id = ? AND a.appointment_date = ?
      ORDER BY
        CASE a.status
          WHEN 'in_consultation' THEN 1
          WHEN 'checked_in' THEN 2
          WHEN 'confirmed' THEN 3
          WHEN 'booked' THEN 4
          WHEN 'completed' THEN 5
          ELSE 6
        END,
        a.queue_number ASC,
        a.appointment_time ASC
    `).all(String(req.params.doctorId), today);

    res.json({ queue, date: today });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

