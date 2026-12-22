import React, { useEffect, useState } from 'react';
import { api, Doctor, StaffMember } from '../../api/client';
import { useLoad } from '../../lib/session';
import { DAY_NAMES } from '../../lib/format';
import { Alert, Button, Card, CardHeader, EmptyState, Field, Input, Modal, PageHeader, Select, Spinner, Tag, Textarea } from '../../components/ui';

export const Team: React.FC = () => {
  const { data, loading, reload } = useLoad(() => api.admin.team(), []);
  const [adding, setAdding] = useState<'doctor' | 'receptionist' | null>(null);
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [hoursFor, setHoursFor] = useState<Doctor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const toggle = async (userId: string, active: boolean) => {
    setError(null);
    try {
      await api.admin.setMemberStatus(userId, active ? 'inactive' : 'active');
      reload();
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (loading && !data) return <Spinner />;
  const doctors = data?.doctors || [];
  const desk = (data?.staff || []).filter((s) => s.role === 'receptionist');

  return (
    <>
      <PageHeader title="Doctors & staff" subtitle="Everyone here signs in with their own mobile number." />
      {error && (
        <div className="mb-4">
          <Alert onClose={() => setError(null)}>{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Alert tone="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        </div>
      )}

      <Card className="mb-6">
        <CardHeader title="Doctors" action={<Button size="sm" onClick={() => setAdding('doctor')}>Add doctor</Button>} />
        {doctors.length === 0 ? (
          <EmptyState title="No doctors yet" text="Add your first doctor so patients can book." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {doctors.map((d) => {
              const active = d.account_status === 'active';
              return (
                <li key={d.doctor_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      {d.name} {!active && <Tag>Inactive</Tag>}
                    </div>
                    <div className="text-sm text-slate-500">
                      {d.specialty} · {d.phone}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setHoursFor(d)}>
                      Hours
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(d)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => toggle(d.user_id, active)}>
                      {active ? 'Deactivate' : 'Reactivate'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Front desk" action={<Button size="sm" variant="secondary" onClick={() => setAdding('receptionist')}>Add staff</Button>} />
        {desk.length === 0 ? (
          <EmptyState title="No front-desk staff" text="Front-desk staff check patients in and book walk-ins." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {desk.map((s: StaffMember) => {
              const active = s.account_status === 'active';
              return (
                <li key={s.staff_id} className="flex items-center gap-4 px-5 py-3.5">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      {s.name} {!active && <Tag>Inactive</Tag>}
                    </div>
                    <div className="text-sm text-slate-500">{s.phone}</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => toggle(s.user_id, active)}>
                    {active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <AddMemberModal
        role={adding}
        onClose={() => setAdding(null)}
        onAdded={(msg) => {
          setAdding(null);
          setNotice(msg);
          reload();
        }}
      />
      <EditDoctorModal
        doctor={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
      <HoursModal doctor={hoursFor} onClose={() => setHoursFor(null)} onSaved={(n) => { setHoursFor(null); setNotice(n); }} />
    </>
  );
};

const DoctorFields: React.FC<{ form: Record<string, string>; set: (k: string) => (e: React.ChangeEvent<any>) => void }> = ({ form, set }) => (
  <>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Specialty">
        <Input required value={form.specialty} onChange={set('specialty')} placeholder="e.g. General Medicine" />
      </Field>
      <Field label="Qualification">
        <Input value={form.qualification} onChange={set('qualification')} placeholder="e.g. MBBS, MD" />
      </Field>
      <Field label="Years of experience">
        <Input type="number" min={0} value={form.experienceYears} onChange={set('experienceYears')} />
      </Field>
      <Field label="Consultation fee">
        <Input type="number" min={0} value={form.consultationFee} onChange={set('consultationFee')} />
      </Field>
      <Field label="Room">
        <Input value={form.roomNumber} onChange={set('roomNumber')} placeholder="e.g. Room 2" />
      </Field>
    </div>
    <Field label="Short bio (shown on the website)">
      <Textarea rows={2} value={form.bio} onChange={set('bio')} />
    </Field>
  </>
);

const AddMemberModal: React.FC<{ role: 'doctor' | 'receptionist' | null; onClose: () => void; onAdded: (msg: string) => void }> = ({ role, onClose, onAdded }) => {
  const blank = { name: '', phone: '', specialty: '', qualification: '', experienceYears: '', consultationFee: '', roomNumber: '', bio: '' };
  const [form, setForm] = useState<Record<string, string>>(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setForm(blank);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);
  const set = (k: string) => (e: React.ChangeEvent<any>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.admin.addMember({ ...form, role });
      onAdded(
        role === 'doctor'
          ? `${form.name} was added with Mon–Fri, 9 AM–5 PM hours. Use "Hours" to change them.`
          : `${form.name} was added. They can now sign in with ${form.phone}.`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={!!role} title={role === 'doctor' ? 'Add a doctor' : 'Add front-desk staff'} onClose={onClose} wide={role === 'doctor'}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <Input required value={form.name} onChange={set('name')} placeholder={role === 'doctor' ? 'Dr. …' : ''} autoFocus />
          </Field>
          <Field label="Mobile number" hint="Used to sign in.">
            <Input required type="tel" value={form.phone} onChange={set('phone')} placeholder="+91 98765 43210" />
          </Field>
        </div>
        {role === 'doctor' && <DoctorFields form={form} set={set} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Add
          </Button>
        </div>
      </form>
    </Modal>
  );
};

const EditDoctorModal: React.FC<{ doctor: Doctor | null; onClose: () => void; onSaved: () => void }> = ({ doctor, onClose, onSaved }) => {
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (doctor)
      setForm({
        name: doctor.name,
        specialty: doctor.specialty,
        qualification: doctor.qualification || '',
        experienceYears: String(doctor.experience_years || ''),
        consultationFee: String(doctor.consultation_fee || ''),
        roomNumber: doctor.room_number || '',
        bio: doctor.bio || '',
      });
    setError(null);
  }, [doctor]);
  const set = (k: string) => (e: React.ChangeEvent<any>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctor) return;
    setSaving(true);
    try {
      await api.admin.updateDoctor(doctor.doctor_id, form);
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={!!doctor} title="Edit doctor" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Full name">
          <Input required value={form.name || ''} onChange={set('name')} />
        </Field>
        <DoctorFields form={form} set={set} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
};

type DayRow = { dayOfWeek: number; isActive: boolean; startTime: string; endTime: string; breakStart: string; breakEnd: string; slotDurationMinutes: number };

const HoursModal: React.FC<{ doctor: Doctor | null; onClose: () => void; onSaved: (msg: string) => void }> = ({ doctor, onClose, onSaved }) => {
  const [rows, setRows] = useState<DayRow[] | null>(null);
  const [slot, setSlot] = useState(20);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows(null);
    setError(null);
    if (!doctor) return;
    api.doctors.schedule(doctor.doctor_id).then(({ schedule }) => {
      if (schedule[0]) setSlot(schedule[0].slot_duration_minutes);
      setRows(
        [1, 2, 3, 4, 5, 6, 0].map((d) => {
          const s = schedule.find((x) => x.day_of_week === d);
          return {
            dayOfWeek: d,
            isActive: !!s,
            startTime: s?.start_time || '09:00',
            endTime: s?.end_time || '17:00',
            breakStart: s?.break_start || '',
            breakEnd: s?.break_end || '',
            slotDurationMinutes: s?.slot_duration_minutes || 20,
          };
        })
      );
    });
  }, [doctor]);

  const update = (i: number, patch: Partial<DayRow>) => setRows((r) => r!.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const save = async () => {
    if (!doctor || !rows) return;
    setSaving(true);
    try {
      await api.admin.saveSchedule(
        doctor.doctor_id,
        rows.filter((r) => r.isActive).map((r) => ({ ...r, slotDurationMinutes: slot, breakStart: r.breakStart || null, breakEnd: r.breakEnd || null }))
      );
      onSaved(`Hours saved for ${doctor.name}.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={!!doctor} title={`Hours · ${doctor?.name || ''}`} onClose={onClose} wide>
      {!rows ? (
        <Spinner />
      ) : (
        <div className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-1 pr-2 font-medium">Day</th>
                  <th className="px-1 py-1 font-medium">From</th>
                  <th className="px-1 py-1 font-medium">To</th>
                  <th className="px-1 py-1 font-medium">Break from</th>
                  <th className="px-1 py-1 font-medium">Break to</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.dayOfWeek} className={r.isActive ? '' : 'text-slate-400'}>
                    <td className="py-1 pr-2">
                      <label className="flex items-center gap-2 whitespace-nowrap">
                        <input type="checkbox" checked={r.isActive} onChange={(e) => update(i, { isActive: e.target.checked })} />
                        {DAY_NAMES[r.dayOfWeek]}
                      </label>
                    </td>
                    {(['startTime', 'endTime', 'breakStart', 'breakEnd'] as const).map((k) => (
                      <td key={k} className="px-1 py-1">
                        <Input type="time" disabled={!r.isActive} value={r[k]} onChange={(e) => update(i, { [k]: e.target.value })} className="h-9 min-w-[7rem]" />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Field label="Appointment length" className="max-w-xs">
            <Select value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
              {[10, 15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-slate-500">Existing bookings are kept. New times apply to future bookings.</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={saving} onClick={save}>
              Save hours
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
