import { Router, Request, Response } from 'express';
import {
  requestOTP,
  verifyOTP,
  registerPatient,
  getUserProfile,
  demoLogin,
} from '../services/authService.js';
import { isDemoMode, listDemoAccounts } from '../db/seed.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

router.post('/send-otp', (req: Request, res: Response) => {
  try {
    const { phone } = req.body;
    if (!phone) {
      res.status(400).json({ error: 'Phone number is required.' });
      return;
    }
    const result = requestOTP(phone, req.ip);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to send OTP.' });
  }
});

router.post('/verify-otp', (req: Request, res: Response) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) {
      res.status(400).json({ error: 'Both phone number and OTP code are required.' });
      return;
    }
    const result = verifyOTP(phone, otp, req.ip);
    
    // Also set HTTP cookie
    res.cookie('token', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'OTP verification failed.' });
  }
});

router.post('/register-patient', (req: Request, res: Response) => {
  try {
    const result = registerPatient({
      ...req.body,
      ipAddress: req.ip,
    });

    res.cookie('token', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.status(201).json(result);
  } catch (err: any) {
    const status = err.message?.includes('already registered') ? 409 : 400;
    res.status(status).json({ error: err.message || 'Registration failed.' });
  }
});

router.get('/me', authenticateToken, (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    const result = getUserProfile(req.user.userId);
    res.json(result);
  } catch (err: any) {
    res.status(404).json({ error: err.message || 'User not found.' });
  }
});

// Demo accounts for one-click sign-in (DEMO_MODE=true only)
router.get('/demo-accounts', (_req: Request, res: Response) => {
  if (!isDemoMode()) {
    res.status(404).json({ error: 'Demo mode is off.' });
    return;
  }
  res.json({ accounts: listDemoAccounts() });
});

router.post('/demo-login', (req: Request, res: Response) => {
  if (!isDemoMode()) {
    res.status(404).json({ error: 'Demo mode is off.' });
    return;
  }
  try {
    const result = demoLogin(String(req.body?.userId || ''), req.ip);
    res.cookie('token', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/logout', (req: Request, res: Response) => {
  res.clearCookie('token');
  res.json({ success: true, message: 'Logged out successfully.' });
});

export default router;

