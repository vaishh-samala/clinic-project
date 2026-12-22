import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle } from 'lucide-react';
import { api } from '../../api/client';
import { useLoad, useSession } from '../../lib/session';
import { Card, CardHeader, PageHeader, Spinner, ButtonLink } from '../../components/ui';

export const AdminHome: React.FC = () => {
  const { clinic, aiAvailable } = useSession();
  const { data } = useLoad(async () => {
    const [s, t] = await Promise.all([api.admin.stats(), api.admin.team()]);
    return { stats: s.stats, team: t };
  }, []);

  if (!data) return <Spinner />;
  const { stats, team } = data;
  const activeDoctors = team.doctors.filter((d) => d.is_active);
  const frontDesk = team.staff.filter((s) => s.role === 'receptionist' && s.account_status === 'active');

  const setup = [
    { done: !!(clinic?.phone && clinic?.address), label: 'Add the clinic phone number and address', to: '/admin/settings' },
    { done: activeDoctors.length > 0, label: 'Add your doctors and their hours', to: '/admin/team' },
    { done: frontDesk.length > 0, label: 'Add front-desk staff (optional)', to: '/admin/team' },
    { done: aiAvailable, label: 'Connect the AI assistant (add ANTHROPIC_API_KEY to .env)', to: '/admin/settings' },
  ];
  const setupLeft = setup.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader title="Overview" subtitle={clinic?.name} action={<ButtonLink to="/desk" variant="secondary">Open today's list</ButtonLink>} />

      {setupLeft > 0 && (
        <Card className="mb-6">
          <CardHeader title="Finish setting up" subtitle={`${setupLeft} step${setupLeft > 1 ? 's' : ''} left before patients can use the site fully.`} />
          <ul className="divide-y divide-slate-100">
            {setup.map((s) => (
              <li key={s.label}>
                <Link to={s.to} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-slate-50">
                  {s.done ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className="h-5 w-5 text-slate-300" />}
                  <span className={s.done ? 'text-slate-400 line-through' : 'text-slate-800'}>{s.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Appointments today" value={stats.todayAppointments} />
        <Stat label="Waiting / with doctor" value={stats.inQueueToday} />
        <Stat label="Completed today" value={stats.completedToday} />
        <Stat label="Registered patients" value={stats.totalPatients} />
      </div>

      <Card>
        <CardHeader title="Doctors" subtitle="All-time appointments" action={<ButtonLink to="/admin/team" size="sm" variant="ghost">Manage</ButtonLink>} />
        {stats.doctorWorkload.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No doctors added yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="px-5 py-2 font-medium">Doctor</th>
                <th className="px-5 py-2 font-medium">Specialty</th>
                <th className="px-5 py-2 text-right font-medium">Booked</th>
                <th className="px-5 py-2 text-right font-medium">Completed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stats.doctorWorkload.map((d: any) => (
                <tr key={d.doctor_name}>
                  <td className="px-5 py-2.5 font-medium text-slate-900">{d.doctor_name}</td>
                  <td className="px-5 py-2.5 text-slate-600">{d.specialty}</td>
                  <td className="px-5 py-2.5 text-right">{d.total_appointments}</td>
                  <td className="px-5 py-2.5 text-right">{d.completed_appointments || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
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
