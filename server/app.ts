import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';

import authRoutes from './routes/authRoutes.js';
import patientRoutes from './routes/patientRoutes.js';
import appointmentRoutes from './routes/appointmentRoutes.js';
import doctorRoutes from './routes/doctorRoutes.js';
import consultationRoutes from './routes/consultationRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import { db } from './db/database.js';

export const app = express();

app.use(
  cors({
    origin: ['http://localhost:3000', 'http://127.0.0.1:3000'],
    credentials: true,
  })
);

app.use(express.json());
app.use(cookieParser());

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/consultations', consultationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);

// Public clinic details for the website
app.get('/api/clinic', (_req: Request, res: Response) => {
  const c = db.prepare(`SELECT * FROM clinic_settings LIMIT 1`).get() as any;
  if (!c) {
    res.status(404).json({ error: 'Clinic is not set up yet.' });
    return;
  }
  res.json({
    clinic: {
      name: c.clinic_name,
      tagline: c.tagline,
      phone: c.phone,
      email: c.email,
      address: c.address,
      open: c.operating_hours_open,
      close: c.operating_hours_close,
      workingDays: JSON.parse(c.working_days || '[]'),
      maxAdvanceDays: c.max_advance_days,
    },
  });
});

// Health check
app.get('/api/health', (req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    
    timestamp: new Date().toISOString(),
  });
});

// Serve frontend in production
const clientDistPath = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.use((req: Request, res: Response, next: NextFunction) => {
    // If request is for /api, continue to 404 handler, else serve index.html for SPA routing
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Global error handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('Unhandled API Error:', err);
  const status = err.status || 500;
  res.status(status).json({
    error: err.message || 'An internal server error occurred. Please try again.',
  });
});
