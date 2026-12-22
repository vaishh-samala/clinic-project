import { Router, Request, Response } from 'express';
import { authenticateToken, optionalAuth, requireRoles } from '../middleware/auth.js';
import {
  AIUnavailableError,
  chatRequestSchema,
  clinicalDraftRequestSchema,
  generateClinicalDraft,
  getAIStatus,
  runPatientAssistant,
  summarizePatientHistory,
} from '../services/aiService.js';
import { recordAuditLog } from '../services/auditService.js';
import { ZodError } from 'zod';

const router = Router();

function sendError(res: Response, err: unknown) {
  if (err instanceof AIUnavailableError) {
    res.status(err.status).json({ error: err.message });
  } else if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues[0]?.message || 'Invalid request.' });
  } else {
    console.error('[AI] Unexpected error', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}

router.get('/status', (_req: Request, res: Response) => {
  res.json(getAIStatus());
});

// Patient assistant chat (website visitors and signed-in users)
router.post('/chat', optionalAuth, async (req: Request, res: Response) => {
  try {
    const { messages } = chatRequestSchema.parse(req.body);
    const result = await runPatientAssistant({ messages, user: req.user, ipAddress: req.ip });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// Doctor note assistant
router.post('/clinical-draft', authenticateToken, requireRoles('doctor'), async (req: Request, res: Response) => {
  try {
    const body = clinicalDraftRequestSchema.parse(req.body);
    const draft = await generateClinicalDraft(body, req.user!.doctorId!);
    recordAuditLog({
      actorId: req.user!.userId,
      actorName: req.user!.fullName,
      actorRole: 'doctor',
      action: 'AI_NOTE_DRAFTED',
      resourceType: 'appointment',
      resourceId: body.appointmentId,
      details: 'Doctor used the AI note assistant',
      ipAddress: req.ip,
    });
    res.json({ draft });
  } catch (err) {
    sendError(res, err);
  }
});

// Patient history summary for the doctor
router.get('/patient-summary/:patientId', authenticateToken, requireRoles('doctor'), async (req: Request, res: Response) => {
  try {
    const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 500) : undefined;
    const summary = await summarizePatientHistory(String(req.params.patientId), reason);
    res.json({ summary });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
