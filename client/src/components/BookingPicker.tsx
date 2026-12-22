import React, { useEffect, useMemo, useState } from 'react';
import { api, Appointment, Doctor, ScheduleDay, Slot } from '../api/client';
import { addDays, DAY_SHORT, formatDate, formatTime, today } from '../lib/format';
import { useSession } from '../lib/session';
import { Alert, Button, Card, Field, Spinner, Textarea } from './ui';

interface Props {
  /** Required when staff book for a patient; patients book for themselves. */
  patientId?: string;
  bookingSource?: 'patient_portal' | 'reception_walkin' | 'phone_booking';
  initialDoctorId?: string;
  submitLabel?: string;
  onBooked: (appointment: Appointment) => void;
}

const DAYS_SHOWN = 14;

export const BookingPicker: React.FC<Props> = ({ patientId, bookingSource, initialDoctorId, submitLabel = 'Confirm booking', onBooked }) => {
  const { clinic } = useSession();
  const [doctors, setDoctors] = useState<Doctor[] | null>(null);
  const [doctorId, setDoctorId] = useState(initialDoctorId || '');
  const [schedule, setSchedule] = useState<ScheduleDay[]>([]);
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.doctors
      .list()
      .then((r) => setDoctors(r.doctors))
      .catch((e) => setError(e.message));
  }, []);

  // When the doctor changes, load their weekly hours and jump to their next working day.
  useEffect(() => {
    setSlots(null);
    setTime('');
    if (!doctorId) return;
    let cancelled = false;
    api.doctors.schedule(doctorId).then(async (r) => {
      if (cancelled) return;
      setSchedule(r.schedule);
      const workDays = new Set(r.schedule.map((s) => s.day_of_week));
      const clinicDays = new Set(clinic?.workingDays ?? [0, 1, 2, 3, 4, 5, 6]);
      let firstWorkDay = '';
      // Jump to the first working day that still has an open time (today may be fully booked or over).
      for (let i = 0; i < DAYS_SHOWN; i++) {
        const d = addDays(today(), i);
        const dow = new Date(d + 'T00:00:00').getDay();
        if (!workDays.has(dow) || !clinicDays.has(dow)) continue;
        firstWorkDay ||= d;
        const { slots } = await api.doctors.slots(doctorId, d).catch(() => ({ slots: [] as Slot[] }));
        if (cancelled) return;
        if (slots.some((s) => s.isAvailable)) {
          setDate(d);
          return;
        }
      }
      setDate(firstWorkDay);
    });
    return () => {
      cancelled = true;
    };
  }, [doctorId, clinic]);

  useEffect(() => {
    setTime('');
    if (!doctorId || !date) {
      setSlots(null);
      return;
    }
    setSlots(null);
    api.doctors
      .slots(doctorId, date)
      .then((r) => setSlots(r.slots))
      .catch((e) => setError(e.message));
  }, [doctorId, date]);

  const days = useMemo(() => {
    const work = new Set(schedule.map((s) => s.day_of_week));
    const clinicDays = new Set(clinic?.workingDays ?? [0, 1, 2, 3, 4, 5, 6]);
    return Array.from({ length: DAYS_SHOWN }, (_, i) => {
      const d = addDays(today(), i);
      const dt = new Date(d + 'T00:00:00');
      return { date: d, dow: dt.getDay(), day: dt.getDate(), works: work.has(dt.getDay()) && clinicDays.has(dt.getDay()) };
    });
  }, [schedule, clinic]);

  const doctor = doctors?.find((d) => d.doctor_id === doctorId);
  const openSlots = slots?.filter((s) => s.isAvailable) ?? [];

  const submit = async () => {
    if (!doctorId || !date || !time) return;
    setSaving(true);
    setError(null);
    try {
      const { appointment } = await api.appointments.book({
        patientId,
        doctorId,
        appointmentDate: date,
        appointmentTime: time,
        reason: reason.trim() || undefined,
        bookingSource,
      });
      onBooked(appointment);
    } catch (e: any) {
      setError(e.message);
      // Refresh slots: someone may have taken this time.
      api.doctors.slots(doctorId, date).then((r) => setSlots(r.slots));
    } finally {
      setSaving(false);
    }
  };

  if (!doctors) return error ? <Alert>{error}</Alert> : <Spinner />;
  if (doctors.length === 0) {
    return <Alert tone="info">No doctors are taking bookings yet. Please call the clinic{clinic?.phone ? ` on ${clinic.phone}` : ''}.</Alert>;
  }

  return (
    <div className="space-y-6">
      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}

      <section>
        <h3 className="mb-3 text-sm font-semibold text-slate-900">1. Choose a doctor</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {doctors.map((d) => (
            <button
              key={d.doctor_id}
              type="button"
              onClick={() => setDoctorId(d.doctor_id)}
              className={`rounded-xl border p-4 text-left transition-colors ${
                doctorId === d.doctor_id ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="font-medium text-slate-900">{d.name}</div>
              <div className="text-sm text-brand-700">{d.specialty}</div>
              {d.consultation_fee > 0 && <div className="mt-1 text-xs text-slate-500">Consultation fee: {d.consultation_fee}</div>}
            </button>
          ))}
        </div>
      </section>

      {doctorId && (
        <section>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">2. Pick a day</h3>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {days.map((d) => (
              <button
                key={d.date}
                type="button"
                disabled={!d.works}
                onClick={() => setDate(d.date)}
                className={`flex w-14 shrink-0 flex-col items-center rounded-xl border py-2 text-sm ${
                  date === d.date
                    ? 'border-brand-700 bg-brand-700 text-white'
                    : d.works
                      ? 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                      : 'cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300'
                }`}
              >
                <span className="text-xs">{DAY_SHORT[d.dow]}</span>
                <span className="text-base font-semibold">{d.day}</span>
              </button>
            ))}
          </div>
          {days.every((d) => !d.works) && <p className="mt-2 text-sm text-slate-500">{doctor?.name} has no clinic hours set yet.</p>}
        </section>
      )}

      {doctorId && date && (
        <section>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">3. Choose a time · {formatDate(date)}</h3>
          {!slots ? (
            <Spinner label="Checking open times…" />
          ) : openSlots.length === 0 ? (
            <p className="text-sm text-slate-500">No open times on this day. Please pick another day.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {openSlots.map((s) => (
                <button
                  key={s.time}
                  type="button"
                  onClick={() => setTime(s.time)}
                  className={`rounded-xl border py-2 text-sm font-medium ${
                    time === s.time ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-800 hover:border-brand-600'
                  }`}
                >
                  {formatTime(s.time)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {time && (
        <Card className="space-y-4 p-5">
          <div>
            <div className="text-sm text-slate-500">Your appointment</div>
            <div className="mt-1 font-semibold text-slate-900">
              {doctor?.name} · {formatDate(date, { long: true })} at {formatTime(time)}
            </div>
          </div>
          <Field label="Reason for visit (optional)">
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. fever for 3 days, routine check-up" maxLength={500} />
          </Field>
          <Button onClick={submit} loading={saving} size="lg" className="w-full sm:w-auto">
            {submitLabel}
          </Button>
        </Card>
      )}
    </div>
  );
};
