import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api, HistorySummary } from '../api/client';
import { useSession } from '../lib/session';
import { Alert, Button, Card, CardHeader, Spinner } from './ui';

/** AI summary of a patient's past visits, for doctors. */
export const HistorySummaryCard: React.FC<{ patientId: string; visitCount: number; reason?: string; autoLoad?: boolean }> = ({
  patientId,
  visitCount,
  reason,
  autoLoad,
}) => {
  const { aiAvailable } = useSession();
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setSummary((await api.ai.patientSummary(patientId, reason)).summary);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSummary(null);
    if (autoLoad && aiAvailable && visitCount > 0) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, autoLoad, aiAvailable, visitCount]);

  if (visitCount === 0) {
    return (
      <Card className="p-5 text-sm text-slate-600">
        <span className="font-medium text-slate-900">First visit.</span> No previous consultations at this clinic.
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand-700" /> History at a glance
          </span>
        }
        subtitle={`AI summary of ${visitCount} past visit${visitCount === 1 ? '' : 's'} · check the records before acting on it`}
        action={
          aiAvailable && !loading ? (
            <Button size="sm" variant="secondary" onClick={load}>
              {summary ? 'Refresh' : 'Summarize'}
            </Button>
          ) : undefined
        }
      />
      <div className="p-5 text-sm">
        {!aiAvailable && <p className="text-slate-500">The AI assistant is not set up. See the full visit history below.</p>}
        {loading && <Spinner label="Reading past visits…" />}
        {error && <Alert>{error}</Alert>}
        {summary && !loading && (
          <div className="space-y-4">
            <p className="text-slate-800">{summary.overview}</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <List title="Ongoing problems" items={summary.activeProblems} />
              <List title="Recent medicines" items={summary.recentMedications} />
              <List title="Keep in mind" items={summary.watchOuts} warn />
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};

const List: React.FC<{ title: string; items: string[]; warn?: boolean }> = ({ title, items, warn }) => (
  <div>
    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">{title}</div>
    {items.length === 0 ? (
      <p className="text-slate-400">None</p>
    ) : (
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={i} className={warn ? 'text-rose-700' : 'text-slate-800'}>
            • {it}
          </li>
        ))}
      </ul>
    )}
  </div>
);
