import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useLoad, useSession } from '../../lib/session';
import { formatDate, formatTime, isUpcoming, patientLine } from '../../lib/format';
import { Alert, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Spinner, StatusBadge, Tag } from '../../components/ui';
import { VisitRecord } from '../../components/VisitRecord';
import { HistorySummaryCard } from '../../components/HistorySummaryCard';

/** A patient's record for staff: details, upcoming appointments and visit history. */
export const PatientDetail: React.FC<{ backTo: string }> = ({ backTo }) => {
  const { patientId = '' } = useParams();
  const { user } = useSession();
  const [openVisit, setOpenVisit] = useState<string | null>(null);

  const { data, loading, error } = useLoad(async () => {
    const [p, appts, history] = await Promise.all([
      api.patients.get(patientId),
      user?.role === 'doctor' ? Promise.resolve({ appointments: [] }) : api.appointments.list({ patientId }),
      api.patients.history(patientId),
    ]);
    return { patient: p.patient, appointments: appts.appointments, ...history };
  }, [patientId]);

  if (loading && !data) return <Spinner />;
  if (error || !data) return <Alert>{error || 'Patient not found.'}</Alert>;
  const { patient: p, appointments, consultations, prescriptions } = data;
  const upcoming = appointments.filter(isUpcoming);
  const canBook = user?.role === 'receptionist' || user?.role === 'admin';

  return (
    <div className="space-y-6">
      <PageHeader
        title={p.full_name}
        subtitle={[patientLine(p), p.phone, p.patient_id].filter(Boolean).join(' · ')}
        back={{ to: backTo, label: 'Patients' }}
        action={canBook ? <ButtonLink to={`/desk/book?patient=${p.patient_id}`}>Book appointment</ButtonLink> : undefined}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-1">
          <Card className="p-5 text-sm">
            <dl className="space-y-3">
              <div>
                <dt className="text-slate-500">Allergies</dt>
                <dd>{p.allergies ? <Tag tone="warn">{p.allergies}</Tag> : <span className="text-slate-700">None recorded</span>}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Blood group</dt>
                <dd className="text-slate-900">{p.blood_group || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Emergency contact</dt>
                <dd className="text-slate-900">{p.emergency_contact || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Address</dt>
                <dd className="text-slate-900">{p.address || '—'}</dd>
              </div>
            </dl>
          </Card>

          {user?.role !== 'doctor' && (
            <Card>
              <CardHeader title="Upcoming" />
              {upcoming.length === 0 ? (
                <EmptyState title="No upcoming appointments" />
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {upcoming.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 px-5 py-3">
                      <div>
                        <div className="font-medium text-slate-900">
                          {formatDate(a.appointment_date)} · {formatTime(a.appointment_time)}
                        </div>
                        <div className="text-slate-500">{a.doctor_name}</div>
                      </div>
                      <StatusBadge status={a.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6 lg:col-span-2">
          {user?.role === 'doctor' && <HistorySummaryCard patientId={p.patient_id} visitCount={consultations.length} />}

          <Card>
            <CardHeader title="Visit history" subtitle={`${consultations.length} completed visit${consultations.length === 1 ? '' : 's'}`} />
            {consultations.length === 0 ? (
              <EmptyState title="No visits yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {consultations.map((c) => (
                  <li key={c.id}>
                    <button className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-slate-50" onClick={() => setOpenVisit(openVisit === c.id ? null : c.id)}>
                      <div>
                        <div className="font-medium text-slate-900">{c.diagnosis}</div>
                        <div className="text-sm text-slate-500">
                          {formatDate(c.appointment_date)} · {c.doctor_name}
                        </div>
                      </div>
                      <span className="text-sm text-brand-700">{openVisit === c.id ? 'Hide' : 'View'}</span>
                    </button>
                    {openVisit === c.id && (
                      <div className="border-t border-slate-100 bg-slate-50/50 px-5 py-4">
                        <VisitRecord consultation={c} prescription={prescriptions.find((r) => r.consultation_id === c.id)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
