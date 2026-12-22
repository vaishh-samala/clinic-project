import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, Medication } from '../../api/client';
import { useLoad, useSession } from '../../lib/session';
import { addDays, formatDate, formatTime, patientLine, today } from '../../lib/format';
import { Alert, Button, Card, CardHeader, Field, Input, PageHeader, Spinner, StatusBadge, Tag, Textarea } from '../../components/ui';
import { HistorySummaryCard } from '../../components/HistorySummaryCard';
import { VisitRecord } from '../../components/VisitRecord';

const emptyMed = (): Medication => ({ name: '', dosage: '', frequency: '', duration: '', instructions: '' });

export const Consultation: React.FC = () => {
  const { appointmentId = '' } = useParams();
  const navigate = useNavigate();
  const { aiAvailable } = useSession();

  const { data, loading, error: loadError } = useLoad(async () => {
    const { appointment } = await api.appointments.get(appointmentId);
    const [history, saved] = await Promise.all([
      api.patients.history(appointment.patient_id),
      appointment.status === 'completed' ? api.consultations.byAppointment(appointmentId) : Promise.resolve(null),
    ]);
    return { appointment, pastVisits: history.consultations.filter((c) => c.appointment_id !== appointmentId).length, saved };
  }, [appointmentId]);

  const [notes, setNotes] = useState('');
  const [vitals, setVitals] = useState({ bloodPressure: '', heartRate: '', temperature: '', oxygenSaturation: '', weight: '' });
  const [form, setForm] = useState({ symptoms: '', clinicalFindings: '', diagnosis: '', treatmentPlan: '', instructions: '', followUpDate: '' });
  const [meds, setMeds] = useState<Medication[]>([]);
  const [flags, setFlags] = useState<string[]>([]);
  const [drafting, setDrafting] = useState(false);
  const [drafted, setDrafted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading && !data) return <Spinner />;
  if (loadError || !data) return <Alert>{loadError || 'Appointment not found.'}</Alert>;
  const { appointment: a, pastVisits, saved } = data;

  const header = (
    <PageHeader
      title={a.patient_name}
      subtitle={[patientLine({ dob: a.patient_dob, gender: a.patient_gender }), `${formatDate(a.appointment_date)} · ${formatTime(a.appointment_time)}`].filter(Boolean).join(' · ')}
      back={{ to: '/doctor', label: 'My patients today' }}
      action={<StatusBadge status={a.status} />}
    />
  );

  const patientCard = (
    <Card className="space-y-3 p-5 text-sm">
      <div>
        <div className="text-slate-500">Reason for visit</div>
        <div className="text-slate-900">{a.reason || 'Not given'}</div>
      </div>
      <div>
        <div className="text-slate-500">Allergies</div>
        {a.patient_allergies ? <Tag tone="warn">{a.patient_allergies}</Tag> : <div className="text-slate-900">None recorded</div>}
      </div>
      {a.patient_blood_group && (
        <div>
          <div className="text-slate-500">Blood group</div>
          <div className="text-slate-900">{a.patient_blood_group}</div>
        </div>
      )}
      <button className="text-brand-700 hover:underline" onClick={() => navigate(`/doctor/patients/${a.patient_id}`)}>
        Open full record →
      </button>
    </Card>
  );

  if (saved) {
    return (
      <>
        {header}
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-1">{patientCard}</div>
          <Card className="lg:col-span-2">
            <CardHeader title="Visit record" subtitle={`Saved ${formatDate(saved.consultation.completed_at?.slice(0, 10))}`} />
            <div className="p-5">
              <VisitRecord consultation={saved.consultation} prescription={saved.prescription} />
            </div>
          </Card>
        </div>
      </>
    );
  }

  if (['cancelled', 'no_show'].includes(a.status)) {
    return (
      <>
        {header}
        <Alert tone="info">This appointment was {a.status === 'cancelled' ? 'cancelled' : 'marked as a no-show'}.</Alert>
      </>
    );
  }

  const setF = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const setV = (k: keyof typeof vitals) => (e: React.ChangeEvent<HTMLInputElement>) => setVitals({ ...vitals, [k]: e.target.value });
  const cleanVitals = () => Object.fromEntries(Object.entries(vitals).filter(([, v]) => v.trim())) as Record<string, string>;

  const draft = async () => {
    setDrafting(true);
    setError(null);
    try {
      const { draft: d } = await api.ai.draftNote({ appointmentId: a.id, notes, vitals: cleanVitals() });
      setForm({
        symptoms: d.symptoms,
        clinicalFindings: d.clinicalFindings,
        diagnosis: d.diagnosis,
        treatmentPlan: d.treatmentPlan,
        instructions: d.patientInstructions,
        followUpDate: d.followUpInDays ? addDays(today(), d.followUpInDays) : form.followUpDate,
      });
      setMeds(d.medications.length ? d.medications : meds);
      setFlags(d.safetyFlags);
      setDrafted(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDrafting(false);
    }
  };

  const complete = async () => {
    setError(null);
    const missing = (['symptoms', 'clinicalFindings', 'diagnosis', 'treatmentPlan'] as const).filter((k) => !form[k].trim());
    if (missing.length) {
      setError('Please fill in symptoms, findings, diagnosis and plan before completing the visit.');
      return;
    }
    setSaving(true);
    try {
      await api.consultations.save({
        appointmentId: a.id,
        ...form,
        vitals: cleanVitals(),
        doctorNotes: notes || undefined,
        medications: meds.filter((m) => m.name.trim()),
        instructions: form.instructions || undefined,
        followUpDate: form.followUpDate || undefined,
      });
      navigate(`/doctor?done=${encodeURIComponent(a.patient_name)}`);
    } catch (e: any) {
      setError(e.message);
      setSaving(false);
    }
  };

  const updateMed = (i: number, k: keyof Medication, v: string) => setMeds(meds.map((m, j) => (j === i ? { ...m, [k]: v } : m)));

  return (
    <>
      {header}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-1">
          {patientCard}
          <HistorySummaryCard patientId={a.patient_id} visitCount={pastVisits} reason={a.reason || undefined} autoLoad />
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Notes" subtitle={aiAvailable ? 'Jot down what you found, in your own shorthand. The assistant turns it into the record below.' : 'Your private notes for this visit.'} />
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <Field label="BP">
                  <Input value={vitals.bloodPressure} onChange={setV('bloodPressure')} placeholder="120/80" />
                </Field>
                <Field label="Pulse">
                  <Input value={vitals.heartRate} onChange={setV('heartRate')} placeholder="bpm" inputMode="numeric" />
                </Field>
                <Field label="Temp">
                  <Input value={vitals.temperature} onChange={setV('temperature')} placeholder="°F / °C" />
                </Field>
                <Field label="SpO₂">
                  <Input value={vitals.oxygenSaturation} onChange={setV('oxygenSaturation')} placeholder="%" inputMode="numeric" />
                </Field>
                <Field label="Weight">
                  <Input value={vitals.weight} onChange={setV('weight')} placeholder="kg" inputMode="decimal" />
                </Field>
              </div>
              <Textarea
                rows={5}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. c/o sore throat & fever x3d, no cough. O/E tonsils enlarged w/ exudate, tender ant. cervical LN. Dx strep pharyngitis. Rx amoxicillin 500mg tds x10d, paracetamol 500mg sos. Review 1 wk if not better."
              />
              {aiAvailable && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" onClick={draft} loading={drafting} disabled={notes.trim().length < 5}>
                    <Sparkles className="h-4 w-4 text-brand-700" /> {drafted ? 'Redraft from notes' : 'Draft record with AI'}
                  </Button>
                  {drafted && <span className="text-sm text-slate-500">Draft filled in below. Please review and edit before saving.</span>}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Visit record" subtitle="This is what gets saved. The diagnosis, plan, medicines and advice are shared with the patient." />
            <div className="space-y-4 p-5">
              {error && <Alert onClose={() => setError(null)}>{error}</Alert>}
              {flags.length > 0 && (
                <Alert>
                  <div className="font-medium">Please check:</div>
                  <ul className="mt-1 list-disc pl-5">
                    {flags.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Symptoms">
                  <Textarea rows={3} value={form.symptoms} onChange={setF('symptoms')} />
                </Field>
                <Field label="Examination findings">
                  <Textarea rows={3} value={form.clinicalFindings} onChange={setF('clinicalFindings')} />
                </Field>
              </div>
              <Field label="Diagnosis">
                <Input value={form.diagnosis} onChange={setF('diagnosis')} />
              </Field>
              <Field label="Plan">
                <Textarea rows={3} value={form.treatmentPlan} onChange={setF('treatmentPlan')} />
              </Field>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">Medicines</span>
                  <Button size="sm" variant="ghost" onClick={() => setMeds([...meds, emptyMed()])}>
                    <Plus className="h-4 w-4" /> Add medicine
                  </Button>
                </div>
                {meds.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-sm text-slate-500">No medicines prescribed.</p>
                ) : (
                  <div className="space-y-2">
                    {meds.map((m, i) => (
                      <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[2fr_1fr_1.3fr_1fr_auto]">
                        <Input placeholder="Medicine" value={m.name} onChange={(e) => updateMed(i, 'name', e.target.value)} />
                        <Input placeholder="Dose" value={m.dosage} onChange={(e) => updateMed(i, 'dosage', e.target.value)} />
                        <Input placeholder="How often" value={m.frequency} onChange={(e) => updateMed(i, 'frequency', e.target.value)} />
                        <Input placeholder="For how long" value={m.duration} onChange={(e) => updateMed(i, 'duration', e.target.value)} />
                        <button className="flex items-center justify-center rounded-md px-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => setMeds(meds.filter((_, j) => j !== i))} aria-label="Remove medicine">
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <Input className="col-span-2 sm:col-span-5" placeholder="Instructions (e.g. after food)" value={m.instructions || ''} onChange={(e) => updateMed(i, 'instructions', e.target.value)} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <Field label="Advice for the patient" hint="Shown to the patient in plain language.">
                <Textarea rows={4} value={form.instructions} onChange={setF('instructions')} />
              </Field>
              <Field label="Follow-up date (optional)" className="max-w-xs">
                <Input type="date" min={today()} value={form.followUpDate} onChange={setF('followUpDate')} />
              </Field>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                <Button size="lg" onClick={complete} loading={saving}>
                  Complete visit
                </Button>
                <Button size="lg" variant="ghost" onClick={() => navigate('/doctor')}>
                  Back to list
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
};
