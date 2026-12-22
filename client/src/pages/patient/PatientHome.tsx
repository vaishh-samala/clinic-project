import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Shuffle, Sparkles } from 'lucide-react';
import { api, Appointment } from '../../api/client';
import { useLoad, useSession } from '../../lib/session';
import { formatDate, formatTime, isUpcoming, relativeDay, today } from '../../lib/format';
import { Alert, Button, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { APPOINTMENTS_CHANGED, openAssistant } from '../../components/AssistantChat';

const byTime = (a: Appointment, b: Appointment) => (a.appointment_date + a.appointment_time).localeCompare(b.appointment_date + b.appointment_time);

export const PatientHome: React.FC = () => {
  const { user, chatAvailable } = useSession();
  const { data, error, loading, reload } = useLoad(() => api.appointments.list().then((r) => r.appointments), []);

  // Keep request status fresh: doctors may accept or decline while the page is open.
  useEffect(() => {
    window.addEventListener(APPOINTMENTS_CHANGED, reload);
    const t = setInterval(reload, 15000);
    return () => {
      window.removeEventListener(APPOINTMENTS_CHANGED, reload);
      clearInterval(t);
    };
  }, [reload]);

  const all = data || [];
  const upcoming = all.filter(isUpcoming).sort(byTime);
  const waiting = upcoming.filter((a) => a.status === 'pending');
  const confirmed = upcoming.filter((a) => a.status !== 'pending');
  // Declined with no other doctor free: the patient needs to choose again.
  const needsAction = all.filter((a) => a.status === 'declined' && !a.reassigned_to && a.appointment_date >= today());
  const past = all.filter((a) => !isUpcoming(a) && a.status !== 'declined').sort(byTime).reverse();

  return (
    <>
      <PageHeader
        title={`Hello, ${user?.fullName.split(' ')[0]}`}
        subtitle={upcoming.length ? `${confirmed.length} confirmed · ${waiting.length} waiting for a doctor` : 'You have no upcoming appointments.'}
        action={
          <ButtonLink to="/book" variant="secondary">
            Choose a doctor myself
          </ButtonLink>
        }
      />

      {chatAvailable && (
        <div className="mb-6 overflow-hidden rounded-2xl bg-gradient-to-r from-brand-600 to-brand-800 text-white shadow-lift">
          <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Sparkles className="h-6 w-6" />
              </span>
              <div className="max-w-xl">
                <div className="font-display text-lg font-bold">Not feeling well?</div>
                <p className="text-sm text-brand-100">
                  Tell our care assistant your symptoms. It recommends the right doctor and sends them your request. If that doctor can't take it, the
                  assistant passes it to another one for you.
                </p>
              </div>
            </div>
            <button onClick={() => openAssistant()} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-brand-800 shadow hover:bg-brand-50">
              Talk to the assistant
            </button>
          </div>
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : (
        <div className="space-y-6">
          {needsAction.map((a) => (
            <Alert key={a.id}>
              {a.doctor_name} couldn't take your request for {relativeDay(a.appointment_date)} at {formatTime(a.appointment_time)}
              {a.decline_reason ? ` (${a.decline_reason})` : ''}, and no other doctor was free then.{' '}
              <button className="font-semibold underline" onClick={() => openAssistant(a.reason || 'I need to see a doctor')}>
                Find another time
              </button>
            </Alert>
          ))}

          {waiting.length > 0 && (
            <Card>
              <CardHeader title="Waiting for the doctor" subtitle="This page updates by itself as soon as the doctor answers." />
              <ul className="divide-y divide-slate-100">
                {waiting.map((a) => (
                  <AppointmentRow key={a.id} a={a} highlight />
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Upcoming appointments" />
            {confirmed.length === 0 ? (
              <EmptyState
                title="No confirmed appointments"
                text={waiting.length ? 'Your requests above move here once a doctor accepts them.' : 'Describe your symptoms to the assistant and it will find you the right doctor.'}
                action={
                  chatAvailable && !waiting.length ? (
                    <Button variant="secondary" onClick={() => openAssistant()}>
                      Find a doctor
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {confirmed.map((a) => (
                  <AppointmentRow key={a.id} a={a} highlight />
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Past visits" subtitle="Open a completed visit to see your summary and prescription." />
            {past.length === 0 ? (
              <EmptyState title="No past visits yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {past.map((a) => (
                  <AppointmentRow key={a.id} a={a} />
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
};

const AppointmentRow: React.FC<{ a: Appointment; highlight?: boolean }> = ({ a, highlight }) => (
  <li>
    <Link to={`/patient/appointments/${a.id}`} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50">
      <div className={`w-24 shrink-0 text-sm ${highlight ? 'font-semibold text-brand-800' : 'text-slate-500'}`}>
        <div>{highlight ? relativeDay(a.appointment_date) : formatDate(a.appointment_date)}</div>
        <div className="font-normal text-slate-500">{formatTime(a.appointment_time)}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-slate-900">{a.doctor_name}</div>
        <div className="truncate text-sm text-slate-500">
          {a.doctor_specialty}
          {a.reason ? ` · ${a.reason}` : ''}
        </div>
        {a.redirected_from_doctor && (
          <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">
            <Shuffle className="h-3 w-3" /> Moved here by the assistant after {a.redirected_from_doctor} declined
          </div>
        )}
      </div>
      <StatusBadge status={a.status} />
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
    </Link>
  </li>
);
