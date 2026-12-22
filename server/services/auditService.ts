import { db } from '../db/database.js';
import crypto from 'crypto';
import { UserRole } from '../../shared/types.js';

interface AuditParams {
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'system';
  action: string;
  resourceType: string;
  resourceId: string;
  details: string;
  ipAddress?: string;
}

export function recordAuditLog(params: AuditParams) {
  try {
    const id = `aud-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO audit_logs (
        id, actor_id, actor_name, actor_role, action, resource_type, resource_id, details, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      params.actorId,
      params.actorName,
      params.actorRole,
      params.action,
      params.resourceType,
      params.resourceId,
      params.details,
      params.ipAddress || '127.0.0.1',
      now
    );
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

