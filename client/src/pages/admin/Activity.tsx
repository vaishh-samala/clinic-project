import React, { useState } from 'react';
import { api } from '../../api/client';
import { useLoad } from '../../lib/session';
import { formatDateTime, ROLE_LABEL } from '../../lib/format';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../../components/ui';

const humanize = (action: string) => action.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export const Activity: React.FC = () => {
  const [page, setPage] = useState(1);
  const { data, loading } = useLoad(() => api.admin.activity(page), [page]);

  return (
    <>
      <PageHeader title="Activity" subtitle="Sign-ins, bookings and record changes, newest first." />
      <Card>
        {loading && !data ? (
          <Spinner />
        ) : !data || data.logs.length === 0 ? (
          <EmptyState title="No activity yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-100 text-left text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">When</th>
                  <th className="px-5 py-2.5 font-medium">Who</th>
                  <th className="px-5 py-2.5 font-medium">What</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.logs.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="whitespace-nowrap px-5 py-2.5 text-slate-500">{formatDateTime(l.created_at)}</td>
                    <td className="whitespace-nowrap px-5 py-2.5">
                      <div className="text-slate-900">{l.actor_name}</div>
                      <div className="text-xs text-slate-500">{(ROLE_LABEL as any)[l.actor_role] || l.actor_role}</div>
                    </td>
                    <td className="px-5 py-2.5">
                      <div className="font-medium text-slate-800">{humanize(l.action)}</div>
                      <div className="text-slate-500">{l.details}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {data && data.pagination.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
          <span>
            Page {data.pagination.page} of {data.pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Newer
            </Button>
            <Button size="sm" variant="secondary" disabled={page >= data.pagination.totalPages} onClick={() => setPage(page + 1)}>
              Older
            </Button>
          </div>
        </div>
      )}
    </>
  );
};
