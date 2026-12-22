import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { api, Patient } from '../../api/client';
import { patientLine } from '../../lib/format';
import { useSession } from '../../lib/session';
import { Alert, ButtonLink, Card, EmptyState, Input, PageHeader, Spinner } from '../../components/ui';

/** Patient search used by the front desk, doctors and admin. */
export const PatientsSearch: React.FC<{ basePath: string }> = ({ basePath }) => {
  const { user } = useSession();
  const [q, setQ] = useState('');
  const [patients, setPatients] = useState<Patient[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      api.patients
        .search(q.trim())
        .then((r) => {
          setPatients(r.patients);
          setError(null);
        })
        .catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <>
      <PageHeader
        title="Patients"
        subtitle="Search by name, mobile number or patient ID."
        action={user?.role === 'receptionist' || user?.role === 'admin' ? <ButtonLink to="/desk/book?new=1" variant="secondary">Register a patient</ButtonLink> : undefined}
      />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patients…" className="pl-9" />
      </div>
      {error && <Alert>{error}</Alert>}
      <Card>
        {!patients ? (
          <Spinner />
        ) : patients.length === 0 ? (
          <EmptyState title={q ? 'No matching patients' : 'No patients yet'} text={q ? 'Check the spelling or try their mobile number.' : 'Patients appear here once they register or are added by the front desk.'} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {patients.map((p) => (
              <li key={p.patient_id}>
                <Link to={`${basePath}/${p.patient_id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">{p.full_name}</div>
                    <div className="text-sm text-slate-500">
                      {[patientLine(p), p.phone, p.patient_id].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
};
