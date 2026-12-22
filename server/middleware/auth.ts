import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { UserRole } from '../../shared/types.js';

const JWT_SECRET = process.env.JWT_SECRET || 'clinic_agent_ai_super_secret_jwt_key_2026_production';

export interface AuthUser {
  userId: string;
  phone: string;
  role: UserRole;
  fullName: string;
  patientId?: string;
  doctorId?: string;
  staffId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function generateToken(payload: AuthUser): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

export function authenticateToken(req: Request, res: Response, next: NextFunction) {
  let token = req.cookies?.token;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7);
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Session expired or invalid token. Please log in again.' });
  }
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. Role '${req.user.role}' is not authorized for this action. Required: ${allowedRoles.join(', ')}`,
      });
      return;
    }

    next();
  };
}

export function requirePatientSelfOrStaff(paramKey: string = 'patientId') {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const requestedPatientId = req.params[paramKey] || req.query[paramKey] || req.body[paramKey];

    // Staff roles (doctor, receptionist, admin) can access permitted patient records
    if (['doctor', 'receptionist', 'admin'].includes(req.user.role)) {
      next();
      return;
    }

    // Patient can only access their own patientId
    if (req.user.role === 'patient') {
      if (req.user.patientId && req.user.patientId === requestedPatientId) {
        next();
        return;
      }
      res.status(403).json({ error: 'Access denied: You may only view or manage your own patient records.' });
      return;
    }

    res.status(403).json({ error: 'Unauthorized record access.' });
  };
}


/** Attaches req.user when a valid token is present, but never rejects the request. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  let token = req.cookies?.token;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) token = authHeader.substring(7);
  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET) as AuthUser;
    } catch {
      // ignore invalid/expired tokens for optional routes
    }
  }
  next();
}
