import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Demo mode on a throwaway database: the patient ↔ doctor request flow with redirects.
const env = vi.hoisted(() => {
  const os = require('os');
  const path = require('path');
  const dbPath = path.join(os.tmpdir(), `clinic-demo-test-${process.pid}-${Date.now()}.db`);
  process.env.DATABASE_PATH = dbPath;
  process.env.DEMO_MODE = 'true';
  process.env.ADMIN_PHONE = '+15550009998';
  // Force the built-in assistant so tests never make paid API calls.
  process.env.ANTHROPIC_API_KEY = '';
  process.env.XDG_CONFIG_HOME = path.join(os.tmpdir(), `no-anthropic-${process.pid}`);
  return { dbPath };
});

import fs from 'fs';
import request from 'supertest';
import { app } from '../app.js';
import { db } from '../db/database.js';
import { seedData } from '../db/seed.js';

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function demoLogin(userId: string) {
  const res = await request(app).post('/api/auth/demo-login').send({ userId });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

const chat = (content: string, token?: string) => {
  const r = request(app).post('/api/ai/chat');
  if (token) r.set(auth(token));
  return r.send({ messages: [{ role: 'user', content }] });
};

describe('Demo: patient ↔ doctor requests through the assistant', () => {
  let priya: string;
  let kavya: string;
  let arjun: string;
  let firstRequestId: string;

  beforeAll(async () => {
    seedData();
    priya = await demoLogin('usr-demo-pat-priya');
    kavya = await demoLogin('usr-demo-doc-kavya');
    arjun = await demoLogin('usr-demo-doc-arjun');
  });

  afterAll(() => {
    db.close();
    for (const suffix of ['', '-shm', '-wal']) fs.rmSync(env.dbPath + suffix, { force: true });
  });

  it('lists demo accounts for every role, and only demo accounts can use one-click sign-in', async () => {
    const res = await request(app).get('/api/auth/demo-accounts');
    expect(res.status).toBe(200);
    const roles = new Set(res.body.accounts.map((a: any) => a.role));
    expect([...roles].sort()).toEqual(['admin', 'doctor', 'patient', 'receptionist']);
    const bad = await request(app).post('/api/auth/demo-login').send({ userId: 'usr-someone-else' });
    expect(bad.status).toBe(400);
  });

  it('the assistant recommends the right specialist with open times', async () => {
    const skin = await chat('I have an itchy rash on my arms for a week', priya);
    expect(skin.status).toBe(200);
    expect(skin.body.mode).toBe('built-in');
    expect(skin.body.suggestions.specialty).toBe('Dermatologist');
    expect(skin.body.suggestions.doctors[0].name).toBe('Dr. Sneha Kapoor');
    expect(skin.body.suggestions.doctors[0].times.length).toBeGreaterThan(0);

    const knee = await chat('knee pain when I walk');
    expect(knee.body.suggestions.specialty).toBe('Orthopedist');

    const emergency = await chat('I have severe chest pain and trouble breathing');
    expect(emergency.body.reply).toMatch(/emergency/i);
    expect(emergency.body.suggestions).toBeNull();
  });

  it('the doctor sees the request and can only answer their own', async () => {
    const list = await request(app).get('/api/appointments?status=pending').set(auth(kavya));
    const req = list.body.appointments.find((a: any) => a.patient_name === 'Priya Sharma');
    expect(req).toBeTruthy();
    firstRequestId = req.id;

    const wrongDoctor = await request(app).post(`/api/appointments/${firstRequestId}/respond`).set(auth(arjun)).send({ decision: 'accept' });
    expect(wrongDoctor.status).toBe(403);
  });

  it('a declined request is redirected to another doctor of the same specialty', async () => {
    const res = await request(app)
      .post(`/api/appointments/${firstRequestId}/respond`)
      .set(auth(kavya))
      .send({ decision: 'decline', reason: 'In surgery that morning' });
    expect(res.status).toBe(200);
    expect(res.body.appointment.status).toBe('declined');
    expect(res.body.redirectedTo.doctor_name).toBe('Dr. Arjun Nair');
    expect(res.body.redirectedTo.status).toBe('pending');
    expect(res.body.redirectedTo.reassigned_from).toBe(firstRequestId);
  });

  it('if the next doctor declines too, it goes to a General Physician, who accepts', async () => {
    const pending = await request(app).get('/api/appointments?status=pending').set(auth(arjun));
    const req = pending.body.appointments.find((a: any) => a.patient_name === 'Priya Sharma');
    expect(req.redirected_from_doctor).toBe('Dr. Kavya Reddy');

    const declined = await request(app).post(`/api/appointments/${req.id}/respond`).set(auth(arjun)).send({ decision: 'decline' });
    const next = declined.body.redirectedTo;
    expect(next.doctor_specialty).toBe('General Physician');

    const gpUser = next.doctor_name === 'Dr. Ananya Iyer' ? 'usr-demo-doc-ananya' : 'usr-demo-doc-rohan';
    const gp = await demoLogin(gpUser);
    const accepted = await request(app).post(`/api/appointments/${next.id}/respond`).set(auth(gp)).send({ decision: 'accept' });
    expect(accepted.body.appointment.status).toBe('confirmed');

    // Priya sees it confirmed, with where it came from.
    const mine = await request(app).get('/api/appointments').set(auth(priya));
    const confirmed = mine.body.appointments.find((a: any) => a.id === next.id);
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.redirected_from_doctor).toBe('Dr. Arjun Nair');
  });

  it('a request sent from the chat cards is pending until the doctor accepts', async () => {
    const rec = await chat('itchy rash', priya);
    const d = rec.body.suggestions.doctors[0];
    const sent = await request(app)
      .post('/api/appointments')
      .set(auth(priya))
      .send({ doctorId: d.doctorId, appointmentDate: d.date, appointmentTime: d.times[0], reason: 'itchy rash', bookingSource: 'ai_assistant' });
    expect(sent.status).toBe(201);
    expect(sent.body.appointment.status).toBe('pending');

    const status = await chat('what is the status of my requests?', priya);
    expect(status.body.reply).toMatch(/Dr\. Sneha Kapoor/);
  });
});
