import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Inbox, Shuffle, X } from 'lucide-react';
import { api, Appointment } from '../../api/client';
import { useLoad, useSession } from '../../lib/session';
import { addDays, formatDate, formatTime, patientLine, relativeDay, relativeDayInline, today } from '../../lib/format';
import { Alert, Button, Card, CardHeader, EmptyState, Field, Modal, PageHeader, Spinner, StatusBadge, Tag, Textarea } from '../../components/ui';

const ORDER: Record<string, number> = { in_consultation: 0, checked_in: 1, confirmed: 2, booked: 2, pending: 3, completed: 4, no_show: 5, cancelled: 6, declined: 7 };

export const DoctorToday: React.FC = () => {
  const { user } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || today();
  const done = params.get('done');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, loading, reload } = useLoad(() => api.appointments.list({ date }).then((r) => r.appointments), [date]);
  const requests = useLoad(
    () =>
      api.appointments
        .list({ status: 'pending' })
        .then((r) => r.appointments.filter((a) => a.appointment_date >= today()).sort((a, b) => (a.appointment_date + a.appointment_time).localeCompare(b.appointment_date + b.appointment_time))),
    []
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [declining, setDeclining] = useState<Appointment | null>(null);
  const [declineReason, setDeclineReason] = useState('');

  useEffect(() => {
    const t = setInterval(() => {
      reload();
      requests.reload();
    }, 20000);
    return () => clearInterval(t);
  }, [reload, requests.reload]);

  const respond = async (a: Appointment, decision: 'accept' | 'decline', reason?: string) => {
    setBusyId(a.id);
    setError(null);
    try {
      const res = await api.appointments.respond(a.id, decision, reason);
      if (decision === 'accept') {
        setNotice(`Confirmed ${a.patient_name} for ${relativeDayInline(a.appointment_date)} at ${formatTime(a.appointment_time)}. The patient has been notified.`);
      } else if (res.redirectedTo) {
        const r = res.redirectedTo;
        setNotice(`Declined. The assistant passed ${a.patient_name}'s request to ${r.doctor_name} (${r.doctor_specialty}) for ${relativeDayInline(r.appointment_date)} at ${formatTime(r.appointment_time)}.`);
      } else {
        setNotice(`Declined. No other doctor was free, so ${a.patient_name} has been asked to choose another time.`);
      }
      setDeclining(null);
      setDeclineReason('');
      await Promise.all([requests.reload(), reload()]);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const list = useMemo(
    () =>
      [...(data || [])].filter((a) => a.status !== 'declined').sort(
        (a, b) => ORDER[a.status] - ORDER[b.status] || (a.queue_number ?? 999) - (b.queue_number ?? 999) || a.appointment_time.localeCompare(b.appointment_time)
      ),
    [data]
  );
  const waiting = list.filter((a) => a.status === 'checked_in');
  const current = list.find((a) => a.status === 'in_consultation');
  const next = current || waiting[0];

  const start = async (a: Appointment) => {
    setBusyId(a.id);
    setError(null);
    try {
      if (a.status === 'booked' || a.status === 'confirmed') await api.appointments.setStatus(a.id, 'checked_in');
      if (a.status !== 'in_consultation') await api.appointments.setStatus(a.id, 'in_consultation');
      navigate(`/doctor/visit/${a.id}`);
    } catch (e: any) {
      setError(e.message);
      setBusyId(null);
    }
  };

  const go = (d: string) => setParams(d === today() ? {} : { date: d });

  return (
    <>
      <PageHeader
        title={date === today() ? `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${user?.fullName.split(',')[0]}` : relativeDay(date)}
        subtitle={`${formatDate(date, { long: true })} · ${list.filter((a) => ['confirmed', 'booked', 'checked_in', 'in_consultation', 'completed'].includes(a.status)).length} confirmed · ${waiting.length} waiting`}
        action={
          <div className="flex items-center rounded-xl border border-slate-200 bg-white shadow-card">
            <button className="p-2 text-slate-600 hover:bg-slate-50" onClick={() => go(addDays(date, -1))} aria-label="Previous day">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button className="px-3 text-sm text-slate-700" onClick={() => go(today())}>
              Today
            </button>
            <button className="p-2 text-slate-600 hover:bg-slate-50" onClick={() => go(addDays(date, 1))} aria-label="Next day">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        }
      />

      {notice && (
        <div className="mb-4">
          <Alert tone="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        </div>
      )}

      <Card className="mb-6">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-brand-700" /> New appointment requests
              {!!requests.data?.length && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{requests.data.length}</span>}
            </span>
          }
          subtitle="Patients sent these through the website assistant. Accept to confirm, or decline and the assistant will pass it to another suitable doctor."
        />
        {requests.loading && !requests.data ? (
          <Spinner />
        ) : !requests.data?.length ? (
          <EmptyState title="No requests waiting" text="New requests from patients will appear here." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {requests.data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
                <div className="w-28 shrink-0 text-sm">
                  <div className="font-semibold text-slate-900">{relativeDay(a.appointment_date)}</div>
                  <div className="text-slate-500">{formatTime(a.appointment_time)}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                    {a.patient_name}
                    {a.patient_allergies && <Tag tone="warn">Allergy: {a.patient_allergies}</Tag>}
                    {a.redirected_from_doctor && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">
                        <Shuffle className="h-3 w-3" /> Redirected from {a.redirected_from_doctor}
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-slate-500">
                    {[patientLine({ dob: a.patient_dob, gender: a.patient_gender }), a.reason].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={busyId === a.id} onClick={() => setDeclining(a)}>
                    <X className="h-4 w-4" /> Decline
                  </Button>
                  <Button size="sm" loading={busyId === a.id} onClick={() => respond(a, 'accept')}>
                    <Check className="h-4 w-4" /> Accept
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={!!declining} title="Decline this request?" onClose={() => setDeclining(null)}>
        {declining && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {declining.patient_name} asked for {relativeDayInline(declining.appointment_date)} at {formatTime(declining.appointment_time)}. The assistant will
              pass the request to another {declining.doctor_specialty || 'suitable doctor'} (or a General Physician) who is free, and let the patient know.
            </p>
            <Field label="Reason (optional, shared with the patient)">
              <Textarea rows={2} value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} placeholder="e.g. On leave that day" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeclining(null)}>
                Keep it
              </Button>
              <Button variant="danger" loading={busyId === declining.id} onClick={() => respond(declining, 'decline', declineReason)}>
                Decline and redirect
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {done && (
        <div className="mb-4">
          <Alert tone="success" onClose={() => setParams({})}>
            Visit for {done} saved. The summary and prescription are now in the patient's account.
          </Alert>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Alert onClose={() => setError(null)}>{error}</Alert>
        </div>
      )}

      {date === today() && next && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-4 border-brand-200 bg-brand-50/50 p-5">
          <div>
            <div className="text-sm font-medium text-brand-800">{current ? 'In progress' : 'Next patient'}</div>
            <div className="text-lg font-semibold text-slate-900">{next.patient_name}</div>
            <div className="text-sm text-slate-600">
              {[patientLine({ dob: next.patient_dob, gender: next.patient_gender }), next.reason].filter(Boolean).join(' · ')}
            </div>
          </div>
          <Button size="lg" loading={busyId === next.id} onClick={() => start(next)}>
            {current ? 'Continue visit' : 'Start visit'}
          </Button>
        </Card>
      )}

      <Card>
        <CardHeader title={date === today() ? "Today's schedule" : 'Schedule'} />
        {loading && !data ? (
          <Spinner />
        ) : list.length === 0 ? (
          <EmptyState title="No appointments" text="Nothing is booked with you on this day." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {list.map((a) => (
              <li key={a.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 ${['cancelled', 'no_show', 'declined'].includes(a.status) ? 'opacity-50' : ''}`}>
                <div className="w-20 text-sm text-slate-700">
                  {a.status === 'checked_in' && a.queue_number ? <span className="font-semibold text-amber-800">#{a.queue_number}</span> : formatTime(a.appointment_time)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-medium text-slate-900">
                    {a.patient_name}
                    {a.patient_allergies && <Tag tone="warn">Allergy</Tag>}
                  </div>
                  <div className="truncate text-sm text-slate-500">
                    {[patientLine({ dob: a.patient_dob, gender: a.patient_gender }), a.reason].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <StatusBadge status={a.status} />
                <div className="w-28 text-right">
                  {a.status === 'completed' ? (
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/doctor/visit/${a.id}`)}>
                      View
                    </Button>
                  ) : a.status === 'pending' ? (
                    <span className="text-xs text-amber-700">Answer above</span>
                  ) : ['checked_in', 'in_consultation', 'booked', 'confirmed'].includes(a.status) && date === today() ? (
                    <Button size="sm" variant={a.status === 'checked_in' || a.status === 'in_consultation' ? 'primary' : 'secondary'} loading={busyId === a.id} onClick={() => start(a)}>
                      {a.status === 'in_consultation' ? 'Continue' : 'Start'}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
};
