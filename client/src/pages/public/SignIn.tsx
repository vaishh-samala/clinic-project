import React, { useEffect, useState } from 'react';
import { ClipboardList, ShieldCheck, Stethoscope, User } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, DemoAccount } from '../../api/client';
import { useSession } from '../../lib/session';
import { ROLE_HOME, today } from '../../lib/format';
import { Alert, Button, Card, Field, Input, Select } from '../../components/ui';

type Step = 'phone' | 'code' | 'register';

export const SignIn: React.FC = () => {
  const { user, signIn, clinic } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get('redirect');

  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [allergies, setAllergies] = useState('');
  const [consent, setConsent] = useState(false);

  const [demo, setDemo] = useState<DemoAccount[]>([]);
  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  useEffect(() => {
    api.auth.demoAccounts().then((r) => setDemo(r.accounts), () => setDemo([]));
  }, []);

  if (user) return <Navigate to={redirect?.startsWith('/') ? redirect : ROLE_HOME[user.role]} replace />;

  const finish = (token: string, u: any, profile: any) => {
    signIn(token, u, profile);
    navigate(redirect?.startsWith('/') ? redirect : ROLE_HOME[u.role as keyof typeof ROLE_HOME], { replace: true });
  };

  const demoSignIn = async (a: DemoAccount) => {
    setDemoBusy(a.userId);
    setError(null);
    try {
      const res = await api.auth.demoLogin(a.userId);
      finish(res.token, res.user, res.profile);
    } catch (err: any) {
      setError(err.message);
      setDemoBusy(null);
    }
  };

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.auth.sendCode(phone);
      setDevCode(res.devOtp);
      setCode('');
      setStep(res.isExistingUser ? 'code' : 'register');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.auth.verifyCode(phone, code);
      finish(res.token, res.user, res.profile);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const register = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.auth.register({ fullName, phone, dob, gender, allergies: allergies || undefined, otpCode: code, consentAgreed: consent });
      finish(res.token, res.user, res.profile);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const codeField = (
    <Field label="Verification code" hint={devCode ? `Test mode — no SMS is sent. Your code is ${devCode}.` : `We sent a 6-digit code to ${phone}.`}>
      <Input
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        required
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        placeholder="6-digit code"
        className="tracking-widest"
        autoFocus={step === 'code'}
      />
    </Field>
  );

  return (
    <div className="relative min-h-[calc(100vh-8.5rem)] overflow-hidden bg-gradient-to-br from-brand-50 via-white to-sky-50">
    <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-200/40 blur-3xl" />
    <div className={`relative mx-auto grid gap-10 px-4 py-14 ${demo.length && step === 'phone' ? 'max-w-5xl lg:grid-cols-[minmax(0,26rem)_1fr]' : 'max-w-md'}`}>
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        {step === 'register' ? 'Create your account' : `Sign in to ${clinic?.name || 'the clinic'}`}
      </h1>
      <p className="mt-1 text-slate-500">
        {step === 'phone' && 'Patients and clinic staff sign in with their mobile number.'}
        {step === 'code' && 'Enter the code to continue.'}
        {step === 'register' && "This number isn't registered yet. Add a few details to create your patient account."}
      </p>

      <Card className="mt-6 p-6 shadow-lift">
        {error && (
          <div className="mb-4">
            <Alert onClose={() => setError(null)}>{error}</Alert>
          </div>
        )}

        {step === 'phone' && (
          <form onSubmit={sendCode} className="space-y-4">
            <Field label="Mobile number" hint="Include your country code, e.g. +91 98765 43210">
              <Input type="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" autoFocus />
            </Field>
            <Button type="submit" loading={busy} className="w-full">
              Continue
            </Button>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={verify} className="space-y-4">
            {codeField}
            <Button type="submit" loading={busy} className="w-full" disabled={code.length !== 6}>
              Sign in
            </Button>
          </form>
        )}

        {step === 'register' && (
          <form onSubmit={register} className="space-y-4">
            {codeField}
            <Field label="Full name">
              <Input required autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date of birth">
                <Input type="date" required max={today()} value={dob} onChange={(e) => setDob(e.target.value)} />
              </Field>
              <Field label="Gender">
                <Select required value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="">Select</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </Select>
              </Field>
            </div>
            <Field label="Allergies (optional)" hint="Medicines or foods you're allergic to.">
              <Input value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="e.g. Penicillin" />
            </Field>
            <label className="flex items-start gap-2 text-sm text-slate-600">
              <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
              <span>I agree that the clinic may store my details and medical records to provide my care.</span>
            </label>
            <Button type="submit" loading={busy} className="w-full" disabled={code.length !== 6}>
              Create account
            </Button>
          </form>
        )}

        {step !== 'phone' && (
          <div className="mt-4 flex justify-between text-sm">
            <button className="text-slate-500 hover:text-slate-800" onClick={() => setStep('phone')}>
              ← Change number
            </button>
            <button className="text-brand-700 hover:underline" onClick={() => sendCode()} disabled={busy}>
              Send a new code
            </button>
          </div>
        )}
      </Card>
    </div>
    {demo.length > 0 && step === 'phone' && <DemoAccounts accounts={demo} busy={demoBusy} onPick={demoSignIn} />}
    </div>
    </div>
  );
};

const GROUPS: Array<{ role: DemoAccount['role']; title: string; text: string; icon: React.ElementType }> = [
  { role: 'patient', title: 'Patients', text: 'Chat with the assistant, send requests, see confirmations.', icon: User },
  { role: 'doctor', title: 'Doctors', text: 'Accept or decline requests, run visits.', icon: Stethoscope },
  { role: 'receptionist', title: 'Front desk', text: "Check patients in for today's visits.", icon: ClipboardList },
  { role: 'admin', title: 'Admin', text: 'Manage doctors, hours and settings.', icon: ShieldCheck },
];

const DemoAccounts: React.FC<{ accounts: DemoAccount[]; busy: string | null; onPick: (a: DemoAccount) => void }> = ({ accounts, busy, onPick }) => (
  <div>
    <div className="flex items-center gap-2">
      <h2 className="text-lg font-bold text-slate-900">Try a demo account</h2>
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Demo</span>
    </div>
    <p className="mt-1 text-sm text-slate-500">One click, no code needed. Sign in as a patient and a doctor in two browser windows to watch a request go back and forth.</p>
    <div className="mt-5 space-y-5">
      {GROUPS.map((g) => {
        const list = accounts.filter((a) => a.role === g.role);
        if (!list.length) return null;
        return (
          <div key={g.role}>
            <div className="mb-2 flex items-baseline gap-2">
              <g.icon className="h-4 w-4 self-center text-brand-700" />
              <span className="text-sm font-semibold text-slate-800">{g.title}</span>
              <span className="text-xs text-slate-500">{g.text}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {list.map((a) => (
                <button
                  key={a.userId}
                  onClick={() => onPick(a)}
                  disabled={!!busy}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-brand-300 disabled:opacity-60"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-sm font-semibold text-white">
                    {a.name.replace(/^Dr\.?\s*/, '').charAt(0)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{busy === a.userId ? 'Signing in…' : a.name}</span>
                    <span className="block truncate text-xs text-slate-500">{a.detail}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  </div>
);
