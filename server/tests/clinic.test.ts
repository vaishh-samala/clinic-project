import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Use a throwaway database so tests never touch the real clinic.db.
const env = vi.hoisted(() => {
  const os = require('os');
  const path = require('path');
  const dbPath = path.join(os.tmpdir(), `clinic-test-${process.pid}-${Date.now()}.db`);
  process.env.DATABASE_PATH = dbPath;
  process.env.DEV_OTP = 'true';
  process.env.ADMIN_PHONE = '+15550009999';
  process.env.ADMIN_NAME = 'Test Admin';
  process.env.DEMO_MODE = 'false';
  return { dbPath };
});

import fs from 'fs';
import request from 'supertest';
import { app } from '../app.js';
import { db } from '../db/database.js';
import { seedData } from '../db/seed.js';
import { localDateString } from '../utils/dates.js';

async function signIn(phone: string) {
  const sent = await request(app).post('/api/auth/send-otp').send({ phone });
  expect(sent.status).toBe(200);
  const res = await request(app).post('/api/auth/verify-otp').send({ phone, otp: sent.body.devOtp });
  expect(res.status).toBe(200);
  return res.body as { token: string; user: any; profile: any };
}

/** Next date (from tomorrow) that falls on Monday–Friday, the default hours for new doctors. */
function nextWeekday(): string {
  const d = new Date();
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return localDateString(d);
}

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('Clinic end-to-end flow', () => {
  let admin: string;
  let doctor: string;
  let doctorId: string;
  let desk: string;
  let patient: string;
  let patientId: string;
  let appointmentId: string;
  const date = nextWeekday();

  beforeAll(() => {
    seedData();
  });

  afterAll(() => {
    db.close();
    for (const suffix of ['', '-shm', '-wal']) fs.rmSync(env.dbPath + suffix, { force: true });
  });

  it('starts clean: only the admin account exists', () => {
    const users = db.prepare('SELECT role FROM users').all() as any[];
    expect(users).toEqual([{ role: 'admin' }]);
  });

  it('admin signs in, and /auth/me returns the user after a reload', async () => {
    const res = await signIn('+1 555 000 9999');
    expect(res.user.role).toBe('admin');
    admin = res.token;
    const me = await request(app).get('/api/auth/me').set(auth(admin));
    expect(me.status).toBe(200);
    expect(me.body.user.fullName).toBe('Test Admin');
  });

  it('dev login shortcuts are gone', async () => {
    const res = await request(app).post('/api/auth/dev-login').send({ role: 'admin' });
    expect(res.status).toBe(404);
  });

  it('admin adds a doctor and a front-desk member', async () => {
    const d = await request(app)
      .post('/api/admin/staff')
      .set(auth(admin))
      .send({ role: 'doctor', name: 'Dr. Asha Rao', phone: '+15550001111', specialty: 'General Medicine' });
    expect(d.status).toBe(201);
    const r = await request(app).post('/api/admin/staff').set(auth(admin)).send({ role: 'receptionist', name: 'Ravi', phone: '+15550002222' });
    expect(r.status).toBe(201);

    const docs = await request(app).get('/api/doctors');
    expect(docs.body.doctors).toHaveLength(1);
    doctorId = docs.body.doctors[0].doctor_id;

    doctor = (await signIn('+15550001111')).token;
    desk = (await signIn('+15550002222')).token;
  });

  it('public clinic info is available', async () => {
    const res = await request(app).get('/api/clinic');
    expect(res.status).toBe(200);
    expect(res.body.clinic.name).toBeTruthy();
  });

  it('patient registration requires the phone code', async () => {
    const noCode = await request(app)
      .post('/api/auth/register-patient')
      .send({ fullName: 'Meera N', phone: '+15550003333', dob: '1990-05-01', gender: 'female', consentAgreed: true });
    expect(noCode.status).toBe(400);

    const sent = await request(app).post('/api/auth/send-otp').send({ phone: '+15550003333' });
    expect(sent.body.isExistingUser).toBe(false);
    const res = await request(app).post('/api/auth/register-patient').send({
      fullName: 'Meera N',
      phone: '+15550003333',
      dob: '1990-05-01',
      gender: 'female',
      allergies: 'Penicillin',
      consentAgreed: true,
      otpCode: sent.body.devOtp,
    });
    expect(res.status).toBe(201);
    patient = res.body.token;
    patientId = res.body.user.patientId;
    expect(patientId).toMatch(/^PAT-/);
  });

  it('booking only accepts real open slots', async () => {
    const slots = await request(app).get(`/api/doctors/${doctorId}/slots?date=${date}`);
    expect(slots.body.slots.length).toBeGreaterThan(0);

    const bad = await request(app).post('/api/appointments').set(auth(patient)).send({ doctorId, appointmentDate: date, appointmentTime: '03:00' });
    expect(bad.status).toBe(400);

    const time = slots.body.slots.find((s: any) => s.isAvailable).time;
    const ok = await request(app)
      .post('/api/appointments')
      .set(auth(patient))
      .send({ doctorId, appointmentDate: date, appointmentTime: time, reason: 'Sore throat' });
    expect(ok.status).toBe(201);
    expect(ok.body.appointment.status).toBe('pending');
    appointmentId = ok.body.appointment.id;

    const again = await request(app).post('/api/appointments').set(auth(patient)).send({ doctorId, appointmentDate: date, appointmentTime: time });
    expect(again.status).toBe(409);
  });

  it('patients cannot reach staff or admin data', async () => {
    expect((await request(app).get('/api/admin/stats').set(auth(patient))).status).toBe(403);
    expect((await request(app).get('/api/patients').set(auth(patient))).status).toBe(403);
  });

  it('a request must be accepted by its doctor before check-in', async () => {
    const early = await request(app).patch(`/api/appointments/${appointmentId}/status`).set(auth(desk)).send({ status: 'checked_in' });
    expect(early.status).toBe(400);

    const byPatient = await request(app).post(`/api/appointments/${appointmentId}/respond`).set(auth(patient)).send({ decision: 'accept' });
    expect(byPatient.status).toBe(403);

    const accept = await request(app).post(`/api/appointments/${appointmentId}/respond`).set(auth(doctor)).send({ decision: 'accept' });
    expect(accept.status).toBe(200);
    expect(accept.body.appointment.status).toBe('confirmed');

    const again = await request(app).post(`/api/appointments/${appointmentId}/respond`).set(auth(doctor)).send({ decision: 'decline' });
    expect(again.status).toBe(409);
  });

  it('front desk checks in, doctor sees and completes the visit', async () => {
    const checkIn = await request(app).patch(`/api/appointments/${appointmentId}/status`).set(auth(desk)).send({ status: 'checked_in' });
    expect(checkIn.status).toBe(200);
    expect(checkIn.body.appointment.queue_number).toBe(1);

    const list = await request(app).get(`/api/appointments?date=${date}`).set(auth(doctor));
    expect(list.body.appointments.map((a: any) => a.id)).toContain(appointmentId);

    const start = await request(app).patch(`/api/appointments/${appointmentId}/status`).set(auth(doctor)).send({ status: 'in_consultation' });
    expect(start.status).toBe(200);

    const save = await request(app).post('/api/consultations').set(auth(doctor)).send({
      appointmentId,
      symptoms: 'Sore throat for 3 days',
      clinicalFindings: 'Inflamed tonsils',
      diagnosis: 'Acute pharyngitis',
      treatmentPlan: 'Rest, fluids, review in a week',
      medications: [],
      instructions: 'Drink warm fluids and rest.',
    });
    expect(save.status).toBe(201);

    const twice = await request(app).post('/api/consultations').set(auth(doctor)).send({
      appointmentId,
      symptoms: 'x',
      clinicalFindings: 'x',
      diagnosis: 'x',
      treatmentPlan: 'x',
    });
    expect(twice.status).toBe(409);
  });

  it('the patient sees the visit summary and advice', async () => {
    const res = await request(app).get(`/api/consultations/by-appointment/${appointmentId}`).set(auth(patient));
    expect(res.status).toBe(200);
    expect(res.body.consultation.diagnosis).toBe('Acute pharyngitis');
    expect(res.body.prescription.instructions).toBe('Drink warm fluids and rest.');
  });

  it('booked patients can be marked as no-show', async () => {
    const slots = await request(app).get(`/api/doctors/${doctorId}/slots?date=${date}`);
    const time = slots.body.slots.find((s: any) => s.isAvailable).time;
    const b = await request(app).post('/api/appointments').set(auth(desk)).send({ patientId, doctorId, appointmentDate: date, appointmentTime: time });
    expect(b.status).toBe(201);
    expect(b.body.appointment.status).toBe('confirmed'); // front-desk bookings need no doctor approval
    const ns = await request(app).patch(`/api/appointments/${b.body.appointment.id}/status`).set(auth(desk)).send({ status: 'no_show' });
    expect(ns.status).toBe(200);
  });

  it('the chat assistant works without an API key, and doctor AI tools say clearly they need one', async () => {
    const status = await request(app).get('/api/ai/status');
    expect(status.status).toBe(200);
    expect(status.body.chat).toBe(true);
    if (status.body.available) return; // credentials present on this machine; don't make paid calls in tests
    const chat = await request(app).post('/api/ai/chat').send({ messages: [{ role: 'user', content: 'Hi' }] });
    expect(chat.status).toBe(200);
    expect(chat.body.mode).toBe('built-in');
    const draft = await request(app).post('/api/ai/clinical-draft').set(auth(doctor)).send({ appointmentId, notes: 'fever for two days' });
    expect(draft.status).toBe(503);
  });

  it('only doctors can use the note assistant', async () => {
    const res = await request(app).post('/api/ai/clinical-draft').set(auth(desk)).send({ appointmentId, notes: 'fever' });
    expect(res.status).toBe(403);
  });
});
