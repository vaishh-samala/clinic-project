import { localDateString } from '../utils/dates.js';
import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { authenticateToken, requireRoles } from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';
import { normalizePhone } from '../services/authService.js';
import crypto from 'crypto';

const router = Router();

// Enforce admin role for all routes in this file
router.use(authenticateToken, requireRoles('admin'));

// 1. Clinic Operational Statistics & Analytics
router.get('/stats', (req: Request, res: Response) => {
  try {
    const today = localDateString();

    const totalPatients = (db.prepare(`SELECT COUNT(*) as count FROM patient_profiles`).get() as any).count;
    const totalAppointments = (db.prepare(`SELECT COUNT(*) as count FROM appointments`).get() as any).count;
    
    const todayAppointments = (db.prepare(`
      SELECT COUNT(*) as count FROM appointments WHERE appointment_date = ?
    `).get(today) as any).count;

    const completedToday = (db.prepare(`
      SELECT COUNT(*) as count FROM appointments WHERE appointment_date = ? AND status = 'completed'
    `).get(today) as any).count;

    const inQueueToday = (db.prepare(`
      SELECT COUNT(*) as count FROM appointments WHERE appointment_date = ? AND status IN ('checked_in', 'in_consultation')
    `).get(today) as any).count;

    const statusCounts = db.prepare(`
      SELECT status, COUNT(*) as count FROM appointments GROUP BY status
    `).all();

    const doctorWorkload = db.prepare(`
      SELECT d.name as doctor_name, d.specialty, COUNT(a.id) as total_appointments,
             SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END) as completed_appointments
      FROM doctor_profiles d
      LEFT JOIN appointments a ON d.doctor_id = a.doctor_id
      GROUP BY d.doctor_id
    `).all();

    const recentAudit = db.prepare(`
      SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 10
    `).all();

    res.json({
      stats: {
        totalPatients,
        totalAppointments,
        todayAppointments,
        completedToday,
        inQueueToday,
        statusCounts,
        doctorWorkload,
        recentAudit,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Staff Management: List all staff and doctors
router.get('/staff', (req: Request, res: Response) => {
  try {
    const doctors = db.prepare(`
      SELECT d.*, u.phone, u.status as account_status, u.created_at as joined_date
      FROM doctor_profiles d
      JOIN users u ON d.user_id = u.id
      ORDER BY d.name ASC
    `).all();

    const staff = db.prepare(`
      SELECT s.*, u.phone, u.status as account_status, u.created_at as joined_date
      FROM staff_profiles s
      JOIN users u ON s.user_id = u.id
      ORDER BY s.name ASC
    `).all();

    res.json({ doctors, staff });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Create new Staff member (Doctor or Receptionist)
router.post('/staff', (req: Request, res: Response) => {
  try {
    const { role, name, phone: rawPhone, specialty, qualification, experienceYears, consultationFee, roomNumber, department, bio } = req.body;

    if (!role || !name || !rawPhone) {
      res.status(400).json({ error: 'Role, name, and phone are required.' });
      return;
    }

    if (!['doctor', 'receptionist'].includes(role)) {
      res.status(400).json({ error: 'Role must be doctor or receptionist.' });
      return;
    }

    const phone = normalizePhone(rawPhone);

    const existingUser = db.prepare(`SELECT id FROM users WHERE phone = ?`).get(phone);
    if (existingUser) {
      res.status(409).json({ error: `A user account with phone ${phone} already exists.` });
      return;
    }

    const userId = `usr-${role}-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const transaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, phone, role, full_name, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?)
      `).run(userId, phone, role, name.trim(), now, now);

      if (role === 'doctor') {
        const docCount = (db.prepare(`SELECT COUNT(*) as count FROM doctor_profiles`).get() as any).count + 1;
        const doctorId = `DOC-${docCount.toString().padStart(3, '0')}`;
        
        db.prepare(`
          INSERT INTO doctor_profiles (
            id, user_id, doctor_id, name, specialty, qualification,
            experience_years, bio, consultation_fee, room_number, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `).run(
          `prof-${crypto.randomUUID()}`,
          userId,
          doctorId,
          name.trim(),
          specialty || 'General Medicine',
          qualification || '',
          Number(experienceYears) || 0,
          bio || '',
          Number(consultationFee) || 0,
          roomNumber || '',
          now
        );

        // Add default availability Mon-Fri 09:00 - 17:00
        for (let day = 1; day <= 5; day++) {
          db.prepare(`
            INSERT INTO doctor_availability (
              id, doctor_id, day_of_week, start_time, end_time, break_start, break_end, slot_duration_minutes, max_patients, is_active
            ) VALUES (?, ?, ?, '09:00', '17:00', '13:00', '14:00', 20, 20, 1)
          `).run(`avail-${doctorId}-${day}`, doctorId, day);
        }
      } else {
        const stfCount = (db.prepare(`SELECT COUNT(*) as count FROM staff_profiles`).get() as any).count + 1;
        const staffId = `STF-${stfCount.toString().padStart(3, '0')}`;

        db.prepare(`
          INSERT INTO staff_profiles (id, user_id, staff_id, name, role, department, created_at)
          VALUES (?, ?, ?, ?, 'receptionist', ?, ?)
        `).run(
          `stf-${crypto.randomUUID()}`,
          userId,
          staffId,
          name.trim(),
          department || 'Front desk',
          now
        );
      }
    });

    transaction();

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'admin',
      action: 'STAFF_ACCOUNT_CREATED',
      resourceType: 'user',
      resourceId: userId,
      details: `Created new ${role} account for ${name} (${phone})`,
      ipAddress: req.ip,
    });

    res.status(201).json({ message: `Successfully added ${name} as ${role}.` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Update a doctor's public profile
router.put('/doctors/:doctorId', (req: Request, res: Response) => {
  try {
    const { name, specialty, qualification, experienceYears, consultationFee, roomNumber, bio } = req.body;
    const doctor = db.prepare(`SELECT * FROM doctor_profiles WHERE doctor_id = ?`).get(String(req.params.doctorId)) as any;
    if (!doctor) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }
    const newName = (name || doctor.name).trim();
    db.transaction(() => {
      db.prepare(
        `UPDATE doctor_profiles SET name = ?, specialty = ?, qualification = ?, experience_years = ?,
         consultation_fee = ?, room_number = ?, bio = ? WHERE doctor_id = ?`
      ).run(
        newName,
        specialty ?? doctor.specialty,
        qualification ?? doctor.qualification,
        Number(experienceYears ?? doctor.experience_years) || 0,
        Number(consultationFee ?? doctor.consultation_fee) || 0,
        roomNumber ?? doctor.room_number,
        bio ?? doctor.bio,
        String(req.params.doctorId)
      );
      db.prepare(`UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?`).run(newName, new Date().toISOString(), doctor.user_id);
    })();

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'admin',
      action: 'DOCTOR_PROFILE_UPDATED',
      resourceType: 'doctor',
      resourceId: String(req.params.doctorId),
      details: `Updated profile for ${newName}`,
      ipAddress: req.ip,
    });
    res.json({ message: 'Doctor profile updated.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Toggle Staff active/inactive status
router.put('/staff/:userId/status', (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!['active', 'inactive', 'suspended'].includes(status)) {
      res.status(400).json({ error: 'Valid status: active, inactive, suspended.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE users SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, String(req.params.userId));

    // Also update doctor is_active if doctor
    const doctor = db.prepare(`SELECT doctor_id FROM doctor_profiles WHERE user_id = ?`).get(String(req.params.userId)) as any;
    if (doctor) {
      db.prepare(`UPDATE doctor_profiles SET is_active = ? WHERE doctor_id = ?`).run(status === 'active' ? 1 : 0, doctor.doctor_id);
    }

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'admin',
      action: 'STAFF_STATUS_UPDATED',
      resourceType: 'user',
      resourceId: String(req.params.userId),
      details: `Updated staff status to '${status}'`,
      ipAddress: req.ip,
    });

    res.json({ message: `Staff account status updated to ${status}.` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Update Doctor Availability Schedule
router.put('/availability/:doctorId', (req: Request, res: Response) => {
  try {
    const { schedules } = req.body; // array of { dayOfWeek, startTime, endTime, breakStart, breakEnd, slotDurationMinutes, isActive }

    if (!Array.isArray(schedules)) {
      res.status(400).json({ error: 'Schedules must be an array of daily availability settings.' });
      return;
    }

    const transaction = db.transaction(() => {
      // Delete existing
      db.prepare(`DELETE FROM doctor_availability WHERE doctor_id = ?`).run(String(req.params.doctorId));

      const insert = db.prepare(`
        INSERT INTO doctor_availability (
          id, doctor_id, day_of_week, start_time, end_time, break_start, break_end, slot_duration_minutes, max_patients, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const item of schedules) {
        insert.run(
          `avail-${String(req.params.doctorId)}-${item.dayOfWeek}`,
          String(req.params.doctorId),
          item.dayOfWeek,
          item.startTime || '09:00',
          item.endTime || '17:00',
          item.breakStart || null,
          item.breakEnd || null,
          item.slotDurationMinutes || 20,
          item.maxPatients || 20,
          item.isActive !== false ? 1 : 0
        );
      }
    });

    transaction();

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'admin',
      action: 'DOCTOR_AVAILABILITY_UPDATED',
      resourceType: 'doctor_availability',
      resourceId: String(req.params.doctorId),
      details: `Updated schedule for doctor ${String(req.params.doctorId)}`,
      ipAddress: req.ip,
    });

    res.json({ message: 'Doctor availability updated successfully.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Get Clinic Settings
router.get('/settings', (req: Request, res: Response) => {
  try {
    const settings = db.prepare(`SELECT * FROM clinic_settings LIMIT 1`).get();
    res.json({ settings });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update Clinic Settings
router.put('/settings', (req: Request, res: Response) => {
  try {
    const {
      clinicName,
      tagline,
      phone,
      email,
      address,
      operatingHoursOpen,
      operatingHoursClose,
      workingDays,
      bookingNoticeHours,
      maxAdvanceDays,
      cancellationCutoffHours,
      defaultSlotDuration,
      aiEnabled,
    } = req.body;

    const now = new Date().toISOString();

    db.prepare(`
      UPDATE clinic_settings
      SET
        clinic_name = ?,
        tagline = ?,
        phone = ?,
        email = ?,
        address = ?,
        operating_hours_open = ?,
        operating_hours_close = ?,
        working_days = ?,
        booking_notice_hours = ?,
        max_advance_days = ?,
        cancellation_cutoff_hours = ?,
        default_slot_duration = ?,
        ai_enabled = ?,
        updated_at = ?
      WHERE id = 'clinic-settings-1'
    `).run(
      clinicName,
      tagline,
      phone,
      email,
      address,
      operatingHoursOpen,
      operatingHoursClose,
      JSON.stringify(workingDays || [1, 2, 3, 4, 5, 6]),
      Number(bookingNoticeHours) || 1,
      Number(maxAdvanceDays) || 30,
      Number(cancellationCutoffHours) || 2,
      Number(defaultSlotDuration) || 20,
      aiEnabled ? 1 : 0,
      now
    );

    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'admin',
      action: 'CLINIC_SETTINGS_UPDATED',
      resourceType: 'clinic_settings',
      resourceId: 'clinic-settings-1',
      details: `Updated clinic operating parameters and booking rules`,
      ipAddress: req.ip,
    });

    const updated = db.prepare(`SELECT * FROM clinic_settings LIMIT 1`).get();
    res.json({ settings: updated, message: 'Clinic settings updated successfully.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Get Paginated Audit Logs
router.get('/audit-logs', (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(5, parseInt(req.query.limit as string) || 20));
    const offset = (page - 1) * limit;

    const action = req.query.action as string;
    const actorRole = req.query.actorRole as string;

    let query = `SELECT * FROM audit_logs`;
    let countQuery = `SELECT COUNT(*) as total FROM audit_logs`;
    const conditions: string[] = [];
    const params: any[] = [];

    if (action) {
      conditions.push('action LIKE ?');
      params.push(`%${action}%`);
    }

    if (actorRole) {
      conditions.push('actor_role = ?');
      params.push(actorRole);
    }

    if (conditions.length > 0) {
      const whereClause = ' WHERE ' + conditions.join(' AND ');
      query += whereClause;
      countQuery += whereClause;
    }

    query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;

    const logs = db.prepare(query).all(...params, limit, offset);
    const total = (db.prepare(countQuery).get(...params) as any).total;

    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

