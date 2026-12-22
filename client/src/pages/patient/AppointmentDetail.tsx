import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useLoad } from '../../lib/session';
import { formatDate, formatTime, isUpcoming, relativeDay } from '../../lib/format';
import { openAssistant } from '../../components/AssistantChat';
import { Alert, Button, ButtonLink, Card, CardHeader, Modal, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { VisitRecord } from '../../components/VisitRecord';

export const AppointmentDetail: React.FC = () => {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, loading, error: loadError, reload } = useLoad(async () => {
    const { appointment } = await api.appointments.get(id);
    const visit = appointment.status === 'completed' ? await api.consultations.byAppointment(id).catch(() => null) : null;
    return { appointment, visit };
  }, [id]);

  if (loading && !data) return <Spinner />;
  if (loadError || !data) return <Alert>{loadError || 'Appointment not found.'}</Alert>;
  const { appointment: a, visit } = data;
  const canCancel = ['pending', 'booked', 'confirmed'].includes(a.status) && isUpcoming(a);

  const cancel = async () => {
    setCancelling(true);
    try {
      await api.appointments.cancel(a.id);
      setConfirmCancel(false);
      reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={a.status === 'completed' ? 'Visit summary' : 'Appointment'} back={{ to: '/patient', label: 'My appointments' }} />

      {a.status === 'pending' && (
        <Alert tone="info">
          {params.get('booked') ? 'Request sent! ' : ''}Waiting for {a.doctor_name} to confirm. If they can't, the assistant will pass your request to another suitable doctor and
          you'll see it here.
        </Alert>
      )}
      {a.status === 'confirmed' && isUpcoming(a) && <Alert tone="success">{a.doctor_name} confirmed your appointment. See you on {formatDate(a.appointment_date)}!</Alert>}
      {a.redirected_from_doctor && (
        <Alert tone="info">
          {a.redirected_from_doctor} couldn't take your original request{a.redirected_from_reason ? ` (${a.redirected_from_reason})` : ''}, so the assistant moved it
          to {a.doctor_name}.
        </Alert>
      )}
      {a.status === 'declined' &&
        (a.reassigned_to ? (
          <Alert tone="info">
            {a.doctor_name} couldn't take this request{a.decline_reason ? ` (${a.decline_reason})` : ''}. The assistant sent it to {a.redirected_to_doctor} instead.{' '}
            <Link to={`/patient/appointments/${a.reassigned_to}`} className="font-semibold underline">
              View the new request
            </Link>
          </Alert>
        ) : (
          <Alert>
            {a.doctor_name} couldn't take this request{a.decline_reason ? ` (${a.decline_reason})` : ''} and no other doctor was free on{' '}
            {relativeDay(a.appointment_date)}.{' '}
            <button className="font-semibold underline" onClick={() => openAssistant(a.reason || 'I need to see a doctor')}>
              Find another time
            </button>
          </Alert>
        ))}
      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-lg font-semibold text-slate-900">{a.doctor_name}</div>
            <div className="text-sm text-brand-700">{a.doctor_specialty}</div>
          </div>
          <StatusBadge status={a.status} />
        </div>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-slate-500">Date</dt>
            <dd className="font-medium text-slate-900">{formatDate(a.appointment_date, { long: true })}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Time</dt>
            <dd className="font-medium text-slate-900">{formatTime(a.appointment_time)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Reference</dt>
            <dd className="font-medium text-slate-900">{a.appointment_ref}</dd>
          </div>
          {a.doctor_room && (
            <div>
              <dt className="text-slate-500">Room</dt>
              <dd className="font-medium text-slate-900">{a.doctor_room}</dd>
            </div>
          )}
          {a.reason && (
            <div className="sm:col-span-2">
              <dt className="text-slate-500">Reason</dt>
              <dd className="text-slate-900">{a.reason}</dd>
            </div>
          )}
          {a.queue_number && a.status === 'checked_in' && (
            <div>
              <dt className="text-slate-500">Queue number</dt>
              <dd className="text-lg font-semibold text-slate-900">#{a.queue_number}</dd>
            </div>
          )}
        </dl>
        {canCancel && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <ButtonLink to={`/book?doctor=${a.doctor_id}`} variant="secondary" size="sm">
              Book another time
            </ButtonLink>
            <Button variant="danger" size="sm" onClick={() => setConfirmCancel(true)}>
              {a.status === 'pending' ? 'Cancel request' : 'Cancel appointment'}
            </Button>
          </div>
        )}
      </Card>

      {visit && (
        <Card>
          <CardHeader title="Your visit summary" subtitle={`From ${visit.consultation.doctor_name}`} />
          <div className="p-5">
            <VisitRecord consultation={visit.consultation} prescription={visit.prescription} forPatient />
          </div>
        </Card>
      )}

      <Modal open={confirmCancel} title="Cancel this appointment?" onClose={() => setConfirmCancel(false)}>
        <p className="text-sm text-slate-600">
          {a.doctor_name} on {formatDate(a.appointment_date)} at {formatTime(a.appointment_time)}. The time will be released for other patients.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
            Keep it
          </Button>
          <Button variant="danger" loading={cancelling} onClick={cancel}>
            Yes, cancel
          </Button>
        </div>
      </Modal>
    </div>
  );
};
