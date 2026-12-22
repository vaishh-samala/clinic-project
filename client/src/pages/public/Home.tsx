import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, FileText, Mail, MapPin, MessageCircle, Phone, Shuffle, Sparkles } from 'lucide-react';
import { api, Doctor } from '../../api/client';
import { useSession } from '../../lib/session';
import { DAY_SHORT, formatTime } from '../../lib/format';
import { buttonClass } from '../../components/ui';
import { openAssistant } from '../../components/AssistantChat';

function workingDaysText(days: number[]): string {
  if (!days.length) return '';
  if (days.length === 7) return 'Every day';
  const sorted = [...days].sort();
  const consecutive = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  if (consecutive && sorted.length > 2) return `${DAY_SHORT[sorted[0]]} – ${DAY_SHORT[sorted[sorted.length - 1]]}`;
  return sorted.map((d) => DAY_SHORT[d]).join(', ');
}

const initials = (name: string) =>
  name
    .replace(/^Dr\.?\s*/i, '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

export const Home: React.FC = () => {
  const { clinic, user, chatAvailable } = useSession();
  const [doctors, setDoctors] = useState<Doctor[] | null>(null);

  useEffect(() => {
    api.doctors
      .list()
      .then((r) => setDoctors(r.doctors))
      .catch(() => setDoctors([]));
  }, []);

  const isOpenNow = (() => {
    if (!clinic) return false;
    const now = new Date();
    const hhmm = now.toTimeString().slice(0, 5);
    return clinic.workingDays.includes(now.getDay()) && hhmm >= clinic.open && hhmm < clinic.close;
  })();

  const steps = [
    { icon: MessageCircle, title: 'Tell the assistant', text: 'Describe your symptoms. The AI assistant suggests the right specialist and their open times.' },
    { icon: CheckCircle2, title: 'The doctor confirms', text: 'Tap a time to send a request. The doctor accepts it, and you get a confirmation.' },
    { icon: Shuffle, title: 'Never left waiting', text: "If a doctor can't take it, the assistant passes your request to another suitable doctor." },
    { icon: FileText, title: 'Get your summary', text: 'Your diagnosis, medicines and advice appear in your account right after the visit.' },
  ];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-50 via-white to-sky-50">
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-200/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 left-1/3 h-80 w-80 rounded-full bg-sky-200/40 blur-3xl" />

        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:grid-cols-5 md:py-24">
          <div className="md:col-span-3">
            {clinic && (
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${
                  isOpenNow ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-white text-slate-600 ring-slate-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isOpenNow ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                {isOpenNow ? `Open now · until ${formatTime(clinic.close)}` : `Opens ${formatTime(clinic.open)}`}
              </span>
            )}
            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
              The right doctor, <span className="bg-gradient-to-r from-brand-600 to-sky-500 bg-clip-text text-transparent">in one chat</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600">
              Tell our AI care assistant what's bothering you. It recommends the right specialist, sends them your request, and keeps you posted until a
              doctor confirms.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {chatAvailable ? (
                <button onClick={() => openAssistant()} className={buttonClass('primary', 'lg')}>
                  <Sparkles className="h-5 w-5" /> Describe my symptoms
                </button>
              ) : (
                <Link to="/book" className={buttonClass('primary', 'lg')}>
                  Book an appointment
                </Link>
              )}
              {!user && (
                <Link to="/login" className={buttonClass('secondary', 'lg')}>
                  Sign in
                </Link>
              )}
            </div>
            {chatAvailable && (
              <div className="mt-6 flex flex-wrap gap-2">
                {['Itchy rash on my arm', 'Heart racing when I climb stairs', 'Knee pain for a week'].map((q) => (
                  <button
                    key={q}
                    onClick={() => openAssistant(q)}
                    className="rounded-full border border-brand-200 bg-white/80 px-3 py-1.5 text-xs text-brand-800 hover:bg-brand-50"
                  >
                    “{q}”
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <div className="rounded-3xl border border-white/60 bg-white/80 p-6 shadow-lift backdrop-blur">
              <h2 className="text-lg font-bold text-slate-900">Visit us</h2>
              {clinic && (
                <ul className="mt-4 space-y-4 text-sm text-slate-700">
                  <InfoRow icon={Clock}>
                    <div className="font-medium text-slate-900">{workingDaysText(clinic.workingDays)}</div>
                    {formatTime(clinic.open)} – {formatTime(clinic.close)}
                  </InfoRow>
                  {clinic.address && <InfoRow icon={MapPin}>{clinic.address}</InfoRow>}
                  {clinic.phone && (
                    <InfoRow icon={Phone}>
                      <a href={`tel:${clinic.phone}`} className="hover:text-brand-700">
                        {clinic.phone}
                      </a>
                    </InfoRow>
                  )}
                  {clinic.email && (
                    <InfoRow icon={Mail}>
                      <a href={`mailto:${clinic.email}`} className="hover:text-brand-700">
                        {clinic.email}
                      </a>
                    </InfoRow>
                  )}
                </ul>
              )}
              <Link to="/book" className={buttonClass('primary', 'md', 'mt-6 w-full')}>
                Find an open time
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-slate-200/70 bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <div key={s.title} className="flex gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                <s.icon className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-brand-600">Step {i + 1}</div>
                <div className="mt-0.5 font-semibold text-slate-900">{s.title}</div>
                <p className="mt-1 text-sm text-slate-600">{s.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Doctors */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-slate-900">Our doctors</h2>
            <p className="mt-1 text-slate-500">Not sure who to see? Ask the assistant. Or pick a doctor and request a time yourself.</p>
          </div>
        </div>
        {doctors === null ? null : doctors.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-brand-200 bg-white/60 px-6 py-10 text-center text-slate-500">
            Our doctors will be listed here soon.
          </div>
        ) : (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {doctors.map((d) => (
              <div
                key={d.doctor_id}
                className="group flex flex-col rounded-2xl border border-slate-200/70 bg-white p-6 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift"
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-100 to-sky-100 font-display text-lg font-bold text-brand-800">
                    {initials(d.name)}
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900">{d.name}</div>
                    <span className="mt-1 inline-block rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700">{d.specialty}</span>
                  </div>
                </div>
                {(d.qualification || d.experience_years > 0) && (
                  <p className="mt-4 text-sm text-slate-500">
                    {[d.qualification, d.experience_years > 0 ? `${d.experience_years} years experience` : ''].filter(Boolean).join(' · ')}
                  </p>
                )}
                {d.bio && <p className="mt-2 text-sm leading-relaxed text-slate-600">{d.bio}</p>}
                <div className="mt-auto pt-5">
                  <Link to={`/book?doctor=${d.doctor_id}`} className={buttonClass('secondary', 'sm', 'w-full group-hover:border-brand-400')}>
                    Request a time
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
};

const InfoRow: React.FC<{ icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }> = ({ icon: Icon, children }) => (
  <li className="flex gap-3">
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
      <Icon className="h-4 w-4" />
    </span>
    <span className="pt-1.5">{children}</span>
  </li>
);
