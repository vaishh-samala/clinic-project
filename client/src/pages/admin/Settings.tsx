import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useSession } from '../../lib/session';
import { DAY_SHORT } from '../../lib/format';
import { Alert, Button, Card, CardHeader, Field, Input, PageHeader, Spinner } from '../../components/ui';

export const Settings: React.FC = () => {
  const { refreshClinic, aiAvailable } = useSession();
  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [aiReason, setAiReason] = useState<string | undefined>();

  useEffect(() => {
    api.admin.settings().then(({ settings: s }) =>
      setForm({
        clinicName: s.clinic_name,
        tagline: s.tagline || '',
        phone: s.phone || '',
        email: s.email || '',
        address: s.address || '',
        operatingHoursOpen: s.operating_hours_open,
        operatingHoursClose: s.operating_hours_close,
        workingDays: JSON.parse(s.working_days || '[]'),
        maxAdvanceDays: s.max_advance_days,
        bookingNoticeHours: s.booking_notice_hours,
        cancellationCutoffHours: s.cancellation_cutoff_hours,
        defaultSlotDuration: s.default_slot_duration,
        aiEnabled: !!s.ai_enabled,
      })
    );
    api.ai.status().then((s) => setAiReason(s.reason));
  }, [aiAvailable]);

  if (!form) return <Spinner />;
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const toggleDay = (d: number) =>
    setForm({ ...form, workingDays: form.workingDays.includes(d) ? form.workingDays.filter((x: number) => x !== d) : [...form.workingDays, d].sort() });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await api.admin.saveSettings(form);
      await refreshClinic();
      setAiReason((await api.ai.status()).reason);
      setMsg({ tone: 'success', text: 'Settings saved.' });
    } catch (err: any) {
      setMsg({ tone: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="max-w-3xl space-y-6">
      <PageHeader title="Clinic settings" />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      <Card>
        <CardHeader title="Clinic details" subtitle="Shown on the website and used by the assistant." />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Clinic name">
            <Input required value={form.clinicName} onChange={set('clinicName')} />
          </Field>
          <Field label="Tagline">
            <Input value={form.tagline} onChange={set('tagline')} />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <Input value={form.address} onChange={set('address')} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Opening hours & bookings" />
        <div className="space-y-4 p-5">
          <div>
            <div className="mb-1.5 text-sm font-medium text-slate-700">Open on</div>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button
                  type="button"
                  key={d}
                  onClick={() => toggleDay(d)}
                  className={`h-9 w-12 rounded-xl border text-sm ${form.workingDays.includes(d) ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600'}`}
                >
                  {DAY_SHORT[d]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Opens">
              <Input type="time" value={form.operatingHoursOpen} onChange={set('operatingHoursOpen')} />
            </Field>
            <Field label="Closes">
              <Input type="time" value={form.operatingHoursClose} onChange={set('operatingHoursClose')} />
            </Field>
            <Field label="Book up to (days ahead)">
              <Input type="number" min={1} max={180} value={form.maxAdvanceDays} onChange={set('maxAdvanceDays')} />
            </Field>
          </div>
          <p className="text-xs text-slate-500">Each doctor's own hours are set under Doctors &amp; staff → Hours.</p>
        </div>
      </Card>

      <Card>
        <CardHeader title="AI assistant" subtitle="Patient chat on the website, note drafting and history summaries for doctors." />
        <div className="space-y-3 p-5 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.aiEnabled} onChange={(e) => setForm({ ...form, aiEnabled: e.target.checked })} />
            Turn on the AI assistant
          </label>
          {form.aiEnabled && (aiReason ? <Alert>{aiReason}</Alert> : <Alert tone="success">Connected and working.</Alert>)}
        </div>
      </Card>

      <Button type="submit" size="lg" loading={saving}>
        Save settings
      </Button>
    </form>
  );
};
