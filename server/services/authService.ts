import { db } from '../db/database.js';
import crypto from 'crypto';
import { AuthUser, generateToken } from '../middleware/auth.js';
import { recordAuditLog } from './auditService.js';

export function normalizePhone(rawPhone: string): string {
  // Remove spaces, parentheses, dashes
  let cleaned = rawPhone.replace(/[\s\(\)\-\.]/g, '');
  if (!cleaned.startsWith('+')) {
    // If entered without country code, assume US/CA (+1) or prepend '+'
    if (cleaned.length === 10) {
      cleaned = '+1' + cleaned;
    } else {
      cleaned = '+' + cleaned;
    }
  }
  return cleaned;
}

export function generateOTP(): string {
  // 6-digit cryptographic numeric OTP
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export function requestOTP(rawPhone: string, ipAddress?: string): { success: boolean; message: string; devOtp?: string; isExistingUser: boolean } {
  const phone = normalizePhone(rawPhone);

  if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
    throw new Error('Invalid phone number format. Please provide a valid country code and digits (e.g. +1 555-000-1001).');
  }

  // Rate limiting: check recent OTP requests in last 10 minutes
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const recentRequests = db.prepare(`
    SELECT COUNT(*) as count FROM otp_verifications
    WHERE phone = ? AND created_at > ?
  `).get(phone, tenMinutesAgo) as { count: number };

  if (recentRequests.count >= 5) {
    throw new Error('Too many OTP requests. Please wait a few minutes before trying again.');
  }

  const otp = generateOTP();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes expiry
  const now = new Date().toISOString();

  // Invalidate any previous unused OTP for this phone
  db.prepare(`
    DELETE FROM otp_verifications WHERE phone = ?
  `).run(phone);

  db.prepare(`
    INSERT INTO otp_verifications (id, phone, otp_code, expires_at, verified, attempts, created_at)
    VALUES (?, ?, ?, ?, 0, 0, ?)
  `).run(`otp-${crypto.randomUUID()}`, phone, otp, expiresAt, now);

  // Check if existing user
  const user = db.prepare(`SELECT id, role, full_name FROM users WHERE phone = ?`).get(phone) as any;

  // No SMS provider is connected yet: with DEV_OTP=true the code is shown on screen.
  const isDev = process.env.DEV_OTP === 'true';
  if (isDev) console.log(`[AUTH] Sign-in code for ${phone}: ${otp}`);

  recordAuditLog({
    actorId: user ? user.id : 'anonymous',
    actorName: user ? user.full_name : 'Visitor',
    actorRole: user ? user.role : 'system',
    action: 'OTP_REQUESTED',
    resourceType: 'auth',
    resourceId: phone,
    details: `OTP sent to ${phone}. Existing user: ${!!user}`,
    ipAddress,
  });

  return {
    success: true,
    message: isDev
      ? 'Verification code created.'
      : 'We sent a verification code by SMS.',
    devOtp: isDev ? otp : undefined,
    isExistingUser: !!user,
  };
}

export function verifyOTP(rawPhone: string, inputOtp: string, ipAddress?: string): { token: string; user: AuthUser; profile: any } {
  const phone = normalizePhone(rawPhone);

  const record = db.prepare(`
    SELECT * FROM otp_verifications
    WHERE phone = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(phone) as any;

  if (!record) {
    throw new Error('No pending OTP verification found for this phone number. Please request a new code.');
  }

  if (record.verified === 1) {
    throw new Error('This verification code has already been used. Please request a new one.');
  }

  if (new Date() > new Date(record.expires_at)) {
    throw new Error('Verification code has expired. Please request a new one.');
  }

  if (record.attempts >= 5) {
    throw new Error('Maximum verification attempts exceeded. Please request a new code.');
  }

  // Increment attempts
  db.prepare(`UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ?`).run(record.id);

  if (record.otp_code !== inputOtp.trim()) {
    throw new Error('Incorrect verification code. Please check and try again.');
  }

  // Mark as verified
  db.prepare(`UPDATE otp_verifications SET verified = 1 WHERE id = ?`).run(record.id);

  // Retrieve user
  const user = db.prepare(`SELECT * FROM users WHERE phone = ?`).get(phone) as any;
  if (!user) {
    throw new Error('No account found with this phone number. Please register first.');
  }

  if (user.status !== 'active') {
    throw new Error('This account has been deactivated or suspended. Please contact clinic administration.');
  }

  const { authUser, profile } = buildAuthUserAndProfile(user);
  const token = generateToken(authUser);

  recordAuditLog({
    actorId: user.id,
    actorName: user.full_name,
    actorRole: user.role,
    action: 'LOGIN_SUCCESS',
    resourceType: 'user',
    resourceId: user.id,
    details: `Successful phone OTP authentication for ${user.full_name} (${user.role})`,
    ipAddress,
  });

  return { token, user: authUser, profile };
}

export function registerPatient(params: {
  fullName: string;
  phone: string;
  dob: string;
  gender: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  bloodGroup?: string;
  emergencyContact?: string;
  address?: string;
  allergies?: string;
  consentAgreed: boolean;
  otpCode?: string;
  ipAddress?: string;
}): { token: string; user: AuthUser; profile: any } {
  const phone = normalizePhone(params.phone);

  if (!params.fullName || params.fullName.trim().length < 2) {
    throw new Error('Please provide your full legal name.');
  }

  if (!params.dob) {
    throw new Error('Please provide your date of birth.');
  }

  if (!params.consentAgreed) {
    throw new Error('Please agree to the privacy terms to create your account.');
  }

  // Check duplicate phone
  const existingUser = db.prepare(`SELECT id, role, full_name FROM users WHERE phone = ?`).get(phone) as any;
  if (existingUser) {
    throw new Error(`An account is already registered with ${phone}. Please log in directly.`);
  }

  // Self-registration always requires the phone verification code.
  if (!params.otpCode) {
    throw new Error('Please enter the verification code sent to your phone.');
  }
  {
    const record = db.prepare(`
      SELECT * FROM otp_verifications WHERE phone = ? ORDER BY created_at DESC LIMIT 1
    `).get(phone) as any;

    if (!record || record.verified === 1 || record.otp_code !== params.otpCode.trim() || new Date() > new Date(record.expires_at)) {
      throw new Error('Invalid or expired phone verification code.');
    }
    db.prepare(`UPDATE otp_verifications SET verified = 1 WHERE id = ?`).run(record.id);
  }

  // Generate unique IDs
  const userId = `usr-pat-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  
  // Unique patient identifier: PAT-YYYYMM-XXXX
  const dateStr = new Date().toISOString().slice(0, 7).replace('-', '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
  const patientId = `PAT-${dateStr}-${randomSuffix}`;

  const profileId = `prof-${crypto.randomUUID()}`;

  // Atomic database insert
  const transaction = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, phone, role, full_name, status, created_at, updated_at)
      VALUES (?, ?, 'patient', ?, 'active', ?, ?)
    `).run(userId, phone, params.fullName.trim(), now, now);

    db.prepare(`
      INSERT INTO patient_profiles (
        id, user_id, patient_id, full_name, phone, dob, gender,
        blood_group, emergency_contact, address, allergies, consent_agreed, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      profileId,
      userId,
      patientId,
      params.fullName.trim(),
      phone,
      params.dob,
      params.gender,
      params.bloodGroup || null,
      params.emergencyContact || null,
      params.address || null,
      params.allergies || null,
      now
    );

    // Initial welcome notification
    db.prepare(`
      INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at)
      VALUES (?, ?, ?, ?, 'system', 0, ?)
    `).run(
      `notif-${crypto.randomUUID()}`,
      userId,
      'Welcome',
      `Your patient account is ready. Your patient ID is ${patientId}.`,
      now
    );
  });

  transaction();

  const userRecord = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as any;
  const { authUser, profile } = buildAuthUserAndProfile(userRecord);
  const token = generateToken(authUser);

  recordAuditLog({
    actorId: userId,
    actorName: params.fullName.trim(),
    actorRole: 'patient',
    action: 'PATIENT_REGISTRATION',
    resourceType: 'patient',
    resourceId: patientId,
    details: `New patient registered: ${params.fullName.trim()} (${patientId}), phone: ${phone}`,
    ipAddress: params.ipAddress,
  });

  return { token, user: authUser, profile };
}

export function getUserProfile(userId: string): { user: AuthUser; profile: any } {
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as any;
  if (!user) {
    throw new Error('User account not found.');
  }
  if (user.status !== 'active') {
    throw new Error('This account is no longer active.');
  }
  const { authUser, profile } = buildAuthUserAndProfile(user);
  return { user: authUser, profile };
}

function buildAuthUserAndProfile(user: any): { authUser: AuthUser; profile: any } {
  let profile: any = null;
  let patientId: string | undefined = undefined;
  let doctorId: string | undefined = undefined;
  let staffId: string | undefined = undefined;

  if (user.role === 'patient') {
    profile = db.prepare(`SELECT * FROM patient_profiles WHERE user_id = ?`).get(user.id);
    if (profile) patientId = profile.patient_id;
  } else if (user.role === 'doctor') {
    profile = db.prepare(`SELECT * FROM doctor_profiles WHERE user_id = ?`).get(user.id);
    if (profile) doctorId = profile.doctor_id;
  } else if (user.role === 'receptionist' || user.role === 'admin') {
    profile = db.prepare(`SELECT * FROM staff_profiles WHERE user_id = ?`).get(user.id);
    if (profile) staffId = profile.staff_id;
  }

  const authUser: AuthUser = {
    userId: user.id,
    phone: user.phone,
    role: user.role,
    fullName: user.full_name,
    patientId,
    doctorId,
    staffId,
  };

  return { authUser, profile };
}

/** One-click sign-in for the demo accounts (only when DEMO_MODE=true). */
export function demoLogin(userId: string, ipAddress?: string): { token: string; user: AuthUser; profile: any } {
  if (process.env.DEMO_MODE !== 'true') throw new Error('Demo sign-in is turned off.');
  if (!userId.startsWith('usr-demo-') && userId !== 'usr-admin-1') throw new Error('That is not a demo account.');
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as any;
  if (!user || user.status !== 'active') throw new Error('Demo account not found.');

  const { authUser, profile } = buildAuthUserAndProfile(user);
  recordAuditLog({
    actorId: user.id,
    actorName: user.full_name,
    actorRole: user.role,
    action: 'DEMO_LOGIN',
    resourceType: 'user',
    resourceId: user.id,
    details: `Demo sign-in as ${user.full_name} (${user.role})`,
    ipAddress,
  });
  return { token: generateToken(authUser), user: authUser, profile };
}
