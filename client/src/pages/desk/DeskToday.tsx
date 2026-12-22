import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api, Appointment, AppointmentStatus, Doctor } from '../../api/client';
import { useLoad } from '../../lib/session';
import { addDays, formatDate, formatTime, relativeDay, today } from '../../lib/format';
import { Alert, Button, ButtonLink, Card, EmptyState, Modal, PageHeader, Select, Spinner, StatusBadge } from '../../components/ui';

export const DeskToday: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || today();
  const [doctorId, setDoctorId] = useState('');
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<Appointment | null>(null);

  useEffect(() => {
    api.doctors.list().then((r) => setDoctors(r.doctors));
  }, []);

  const { data, loading, reload } = useLoad(() => api.appointments.list({ date, doctorId }).then((r) => r.appointments), [date, doctorId]);

  // Keep the list fresh while the desk is open.
  useEffect(() => {
    const t = setInterval(reload, 30000);
    return () => clearInterval(t);
  }, [reload]);

  const list = useMemo(() => [...(data || [])].sort((a, b) => a.appointment_time.localeCompare(b.appointment_time)), [data]);
  const count = (s: AppointmentStatus[]) => list.filter((a) => s.includes(a.status)).length;

  const setStatus = async (a: Appointment, status: AppointmentStatus) => {
    setBusyId(a.id);
    setError(null);
    try {
      if (status === 'cancelled') await api.appointments.cancel(a.id, 'Cancelled by front desk');
      else await api.appointments.setStatus(a.id, status);
      await reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
      setToCancel(null);
    }
  };

  const go = (d: string) => setParams(d === today() ? {} : { date: d });

  return (
    <>
      <PageHeader
        title={date === today() ? 'Today' : relativeDay(date)}
        subtitle={formatDate(date, { long: true })}
        action={<ButtonLink to="/desk/book">New booking</ButtonLink>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-xl border border-slate-200 bg-white shadow-card">
          <button className="p-2 text-slate-600 hover:bg-slate-50" onClick={() => go(addDays(date, -1))} aria-label="Previous day">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input type="date" value={date} onChange={(e) => e.target.value && go(e.target.value)} className="border-x border-slate-200 px-2 py-1.5 text-sm" />
          <button className="p-2 text-slate-600 hover:bg-slate-50" onClick={() => go(addDays(date, 1))} aria-label="Next day">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {date !== today() && (
          <Button variant="ghost" size="sm" onClick={() => go(today())}>
            Back to today
          </Button>
        )}
        <div className="w-60">
        <Select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
          <option value="">All doctors</option>
          {doctors.map((d) => (
            <option key={d.doctor_id} value={d.doctor_id}>
              {d.name}
            </option>
          ))}
        </Select>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Confirmed" value={count(['booked', 'confirmed'])} />
        <Stat label="Waiting" value={count(['checked_in'])} />
        <Stat label="With doctor" value={count(['in_consultation'])} />
        <Stat label="Done" value={count(['completed'])} />
      </div>

      {error && (
        <div className="mb-4">
          <Alert onClose={() => setError(null)}>{error}</Alert>
        </div>
      )}

      <Card>
        {loading && !data ? (
          <Spinner />
        ) : list.length === 0 ? (
          <EmptyState title="No appointments" text="Nothing is booked for this day yet." action={<ButtonLink to="/desk/book" variant="secondary">Book a patient</ButtonLink>} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {list.map((a) => (
              <li key={a.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 ${['cancelled', 'no_show', 'declined'].includes(a.status) ? 'opacity-50' : ''}`}>
                <div className="w-20 text-sm font-medium text-slate-900">{formatTime(a.appointment_time)}</div>
                <div className="min-w-0 flex-1">
                  <Link to={`/desk/patients/${a.patient_id}`} className="font-medium text-slate-900 hover:underline">
                    {a.patient_name}
                  </Link>
                  <div className="truncate text-sm text-slate-500">
                    {a.doctor_name} · {a.patient_phone}
                    {a.reason ? ` · ${a.reason}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {a.status === 'checked_in' && a.queue_number && <span className="text-sm font-semibold text-amber-800">#{a.queue_number}</span>}
                  <StatusBadge status={a.status} />
                </div>
                <div className="flex w-full justify-end gap-2 sm:w-auto">
                  {['booked', 'confirmed'].includes(a.status) && date === today() && (
                    <Button size="sm" loading={busyId === a.id} onClick={() => setStatus(a, 'checked_in')}>
                      Check in
                    </Button>
                  )}
                  {['booked', 'confirmed'].includes(a.status) && date <= today() && (
                    <Button size="sm" variant="ghost" disabled={busyId === a.id} onClick={() => setStatus(a, 'no_show')}>
                      No-show
                    </Button>
                  )}
                  {a.status === 'pending' && <span className="text-xs text-amber-700">Waiting for {a.doctor_name} to accept</span>}
                  {a.status === 'declined' && a.redirected_to_doctor && <span className="text-xs text-violet-700">Moved to {a.redirected_to_doctor}</span>}
                  {['pending', 'booked', 'confirmed', 'checked_in'].includes(a.status) && (
                    <Button size="sm" variant="ghost" disabled={busyId === a.id} onClick={() => setToCancel(a)}>
                      Cancel
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={!!toCancel} title="Cancel appointment?" onClose={() => setToCancel(null)}>
        {toCancel && (
          <>
            <p className="text-sm text-slate-600">
              {toCancel.patient_name} with {toCancel.doctor_name} at {formatTime(toCancel.appointment_time)}.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setToCancel(null)}>
                Keep
              </Button>
              <Button variant="danger" loading={busyId === toCancel.id} onClick={() => setStatus(toCancel, 'cancelled')}>
                Cancel appointment
              </Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
};

const Stat: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className="relative overflow-hidden rounded-2xl border border-slate-200/70 bg-white px-5 py-4 shadow-card">
    <span className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-brand-400 to-brand-700" />
    <div className="font-display text-3xl font-bold text-slate-900">{value}</div>
    <div className="mt-0.5 text-sm text-slate-500">{label}</div>
  </div>
);
