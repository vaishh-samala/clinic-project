import React from 'react';
import type { ConsultationRecord, PrescriptionRecord } from '../api/client';
import { formatDate, parseMeds } from '../lib/format';

/** Read-only view of a completed visit: diagnosis, plan, medicines and instructions. */
export const VisitRecord: React.FC<{
  consultation: ConsultationRecord;
  prescription?: PrescriptionRecord | null;
  forPatient?: boolean;
}> = ({ consultation: c, prescription, forPatient }) => {
  const meds = parseMeds(prescription?.medications_json);
  const vitals = c.vitals_json ? (JSON.parse(c.vitals_json) as Record<string, string>) : null;
  const vitalItems = vitals
    ? ([
        ['BP', vitals.bloodPressure],
        ['Pulse', vitals.heartRate && `${vitals.heartRate} bpm`],
        ['Temp', vitals.temperature && `${vitals.temperature}°`],
        ['SpO₂', vitals.oxygenSaturation && `${vitals.oxygenSaturation}%`],
        ['Weight', vitals.weight && `${vitals.weight} kg`],
      ].filter(([, v]) => v) as [string, string][])
    : [];

  return (
    <div className="space-y-5 text-sm">
      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Diagnosis</div>
        <div className="mt-1 text-base font-semibold text-slate-900">{c.diagnosis}</div>
      </div>

      {!forPatient && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Section title="Symptoms">{c.symptoms}</Section>
          <Section title="Findings">{c.clinical_findings}</Section>
        </div>
      )}

      {vitalItems.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {vitalItems.map(([k, v]) => (
            <span key={k} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">
              {k}: <b>{v}</b>
            </span>
          ))}
        </div>
      )}

      <Section title={forPatient ? 'What happens next' : 'Plan'}>{c.treatment_plan}</Section>

      {meds.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Medicines</div>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {meds.map((m, i) => (
              <div key={i} className="px-3 py-2.5">
                <div className="font-medium text-slate-900">
                  {m.name} <span className="font-normal text-slate-500">{m.dosage}</span>
                </div>
                <div className="text-slate-600">
                  {[m.frequency, m.duration].filter(Boolean).join(' · ')}
                  {m.instructions ? ` · ${m.instructions}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {prescription?.instructions && <Section title={forPatient ? 'Advice from your doctor' : 'Patient instructions'}>{prescription.instructions}</Section>}

      {prescription?.follow_up_date && (
        <div className="rounded-lg bg-brand-50 px-3 py-2 text-brand-900">
          Follow-up visit suggested around <b>{formatDate(prescription.follow_up_date)}</b>.
        </div>
      )}
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</div>
    <p className="mt-1 whitespace-pre-wrap text-slate-800">{children}</p>
  </div>
);
