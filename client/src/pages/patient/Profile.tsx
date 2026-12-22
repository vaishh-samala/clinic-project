import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useSession } from '../../lib/session';
import { formatDate, genderLabel } from '../../lib/format';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '../../components/ui';

export const Profile: React.FC = () => {
  const { profile, user, refresh } = useSession();
  const [form, setForm] = useState({ allergies: '', bloodGroup: '', emergencyContact: '', address: '' });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (profile)
      setForm({
        allergies: profile.allergies || '',
        bloodGroup: profile.blood_group || '',
        emergencyContact: profile.emergency_contact || '',
        address: profile.address || '',
      });
  }, [profile]);

  if (!profile || !user?.patientId) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await api.patients.update(user.patientId!, form);
      await refresh();
      setMsg({ tone: 'success', text: 'Your details were saved.' });
    } catch (err: any) {
      setMsg({ tone: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="max-w-2xl">
      <PageHeader title="My details" />
      <Card className="mb-6 p-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Name</dt>
            <dd className="font-medium text-slate-900">{profile.full_name}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Patient ID</dt>
            <dd className="font-medium text-slate-900">{profile.patient_id}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Mobile</dt>
            <dd className="font-medium text-slate-900">{profile.phone}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Date of birth</dt>
            <dd className="font-medium text-slate-900">
              {formatDate(profile.dob, { long: true })} {genderLabel(profile.gender) && `· ${genderLabel(profile.gender)}`}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-slate-500">To change your name, number or date of birth, please ask the front desk.</p>
      </Card>

      <Card className="p-5">
        <form onSubmit={save} className="space-y-4">
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <Field label="Allergies" hint="Medicines or foods you're allergic to. Your doctor sees this.">
            <Input value={form.allergies} onChange={set('allergies')} placeholder="None" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Blood group">
              <Select value={form.bloodGroup} onChange={set('bloodGroup')}>
                <option value="">Not known</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            </Field>
            <Field label="Emergency contact">
              <Input value={form.emergencyContact} onChange={set('emergencyContact')} placeholder="Name and phone" />
            </Field>
          </div>
          <Field label="Address">
            <Input value={form.address} onChange={set('address')} />
          </Field>
          <Button type="submit" loading={saving}>
            Save changes
          </Button>
        </form>
      </Card>
    </div>
  );
};
