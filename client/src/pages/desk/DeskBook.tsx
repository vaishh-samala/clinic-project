import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api, Appointment, Patient } from '../../api/client';
import { formatDate, formatTime, patientLine, today } from '../../lib/format';
import { Alert, Button, ButtonLink, Card, CardHeader, Field, Input, PageHeader, Select } from '../../components/ui';
import { BookingPicker } from '../../components/BookingPicker';

/** Front desk: pick or register a patient, then book them in. */
export const DeskBook: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [mode, setMode] = useState<'search' | 'new'>(params.get('new') ? 'new' : 'search');
  const [booked, setBooked] = useState<Appointment | null>(null);
  const [checkedIn, setCheckedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const pid = params.get('patient');
    if (pid) api.patients.get(pid).then((r) => setPatient(r.patient)).catch((e) => setError(e.message));
  }, [params]);

  const reset = () => {
    setPatient(null);
    setBooked(null);
    setCheckedIn(false);
    setMode('search');
    setParams({});
  };

  const checkInNow = async () => {
    if (!booked) return;
    try {
      await api.appointments.setStatus(booked.id, 'checked_in');
      setCheckedIn(true);
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (booked) {
    return (
      <div className="max-w-xl">
        <PageHeader title="Booked" />
        <Card className="space-y-4 p-6">
          <Alert tone="success">
            {booked.patient_name} is booked with {booked.doctor_name} on {formatDate(booked.appointment_date)} at {formatTime(booked.appointment_time)}.
            {checkedIn && ' Checked in — the doctor can see them in their list.'}
          </Alert>
          {error && <Alert>{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            {booked.appointment_date === today() && !checkedIn && <Button onClick={checkInNow}>Check in now</Button>}
            <Button variant="secondary" onClick={reset}>
              Book another patient
            </Button>
            <ButtonLink to={booked.appointment_date === today() ? '/desk' : `/desk?date=${booked.appointment_date}`} variant="ghost">
              Go to day list
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="New booking" subtitle="For walk-ins and phone calls." back={{ to: '/desk', label: 'Today' }} />
      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}

      {patient ? (
        <>
          <Card className="flex items-center justify-between gap-4 p-4">
            <div>
              <div className="font-medium text-slate-900">{patient.full_name}</div>
              <div className="text-sm text-slate-500">{[patientLine(patient), patient.phone, patient.patient_id].filter(Boolean).join(' · ')}</div>
            </div>
            <Button variant="ghost" size="sm" onClick={reset}>
              Change
            </Button>
          </Card>
          <BookingPicker patientId={patient.patient_id} bookingSource="reception_walkin" submitLabel="Book appointment" onBooked={setBooked} />
        </>
      ) : mode === 'search' ? (
        <FindPatient onPick={setPatient} onNew={() => setMode('new')} />
      ) : (
        <NewPatientForm onCreated={setPatient} onCancel={() => setMode('search')} />
      )}
    </div>
  );
};

const FindPatient: React.FC<{ onPick: (p: Patient) => void; onNew: () => void }> = ({ onPick, onNew }) => {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Patient[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => api.patients.search(q.trim()).then((r) => setResults(r.patients)), 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <Card>
      <CardHeader title="1. Find the patient" action={<Button size="sm" variant="secondary" onClick={onNew}>New patient</Button>} />
      <div className="p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile number or patient ID" className="pl-9" />
        </div>
        {q.trim().length >= 2 && (
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {results.length === 0 ? (
              <li className="px-4 py-3 text-sm text-slate-500">
                No match.{' '}
                <button className="font-medium text-brand-700 hover:underline" onClick={onNew}>
                  Register as a new patient
                </button>
              </li>
            ) : (
              results.map((p) => (
                <li key={p.patient_id}>
                  <button className="w-full px-4 py-3 text-left hover:bg-slate-50" onClick={() => onPick(p)}>
                    <div className="font-medium text-slate-900">{p.full_name}</div>
                    <div className="text-sm text-slate-500">{[patientLine(p), p.phone, p.patient_id].filter(Boolean).join(' · ')}</div>
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
    </Card>
  );
};

const NewPatientForm: React.FC<{ onCreated: (p: Patient) => void; onCancel: () => void }> = ({ onCreated, onCancel }) => {
  const [form, setForm] = useState({ fullName: '', phone: '', dob: '', gender: '', allergies: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { patient } = await api.patients.registerWalkIn({ ...form, allergies: form.allergies || undefined });
      onCreated(patient);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader title="1. Register a new patient" subtitle="The patient can later sign in with this mobile number." />
      <form onSubmit={submit} className="space-y-4 p-5">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <Input required value={form.fullName} onChange={set('fullName')} autoFocus />
          </Field>
          <Field label="Mobile number">
            <Input required type="tel" value={form.phone} onChange={set('phone')} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Date of birth">
            <Input required type="date" max={today()} value={form.dob} onChange={set('dob')} />
          </Field>
          <Field label="Gender">
            <Select required value={form.gender} onChange={set('gender')}>
              <option value="">Select</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </Select>
          </Field>
        </div>
        <Field label="Allergies (optional)">
          <Input value={form.allergies} onChange={set('allergies')} />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" loading={saving}>
            Save and continue
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Back to search
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          Already registered? <Link to="/desk/patients" className="underline">Search patients</Link>.
        </p>
      </form>
    </Card>
  );
};
