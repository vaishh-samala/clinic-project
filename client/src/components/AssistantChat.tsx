import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bot, Send, Sparkles, Stethoscope, X } from 'lucide-react';
import { api, ChatAction, ChatMessage, ChatSuggestions, DoctorSuggestion } from '../api/client';
import { useSession } from '../lib/session';
import { formatTime, relativeDay } from '../lib/format';

type Entry = ChatMessage & { actions?: ChatAction[]; suggestions?: ChatSuggestions | null; error?: boolean };

const STORAGE_KEY = 'clinic_chat';

/** Fired after the assistant sends or cancels a request, so open pages can refresh. */
export const APPOINTMENTS_CHANGED = 'appointments-changed';

/** Fire this to open the assistant from anywhere, optionally with a first message. */
export const OPEN_ASSISTANT = 'open-assistant';
export function openAssistant(message?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_ASSISTANT, { detail: { message } }));
}

export const AssistantChat: React.FC = () => {
  const { user, chatAvailable } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [requesting, setRequesting] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [entries, busy]);

  // Switching between two different accounts starts a new conversation
  // (signing in from a guest chat keeps it, so the patient can continue).
  const lastUser = useRef(user?.userId);
  useEffect(() => {
    if (lastUser.current && lastUser.current !== user?.userId) setEntries([]);
    lastUser.current = user?.userId;
  }, [user?.userId]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    const next: Entry[] = [...entriesRef.current.filter((e) => !e.error), { role: 'user', content }];
    setEntries(next);
    setInput('');
    setBusy(true);
    try {
      const res = await api.ai.chat(next.map(({ role, content }) => ({ role, content })));
      setEntries([...next, { role: 'assistant', content: res.reply, actions: res.actions, suggestions: res.suggestions }]);
      if (res.actions.length) window.dispatchEvent(new Event(APPOINTMENTS_CHANGED));
    } catch (e: any) {
      setEntries([...next, { role: 'assistant', content: e.message || 'Something went wrong. Please try again.', error: true }]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onOpen = (e: Event) => {
      setOpen(true);
      const message = (e as CustomEvent<{ message?: string }>).detail?.message;
      if (message) send(message);
    };
    window.addEventListener(OPEN_ASSISTANT, onOpen);
    return () => window.removeEventListener(OPEN_ASSISTANT, onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestTime = async (doctor: DoctorSuggestion, date: string, time: string, concern: string) => {
    if (!user) {
      setOpen(false);
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`);
      return;
    }
    if (!user.patientId) {
      setEntries((e) => [...e, { role: 'assistant', content: 'Appointment requests are sent from a patient account.', error: true }]);
      return;
    }
    const key = `${doctor.doctorId}-${date}-${time}`;
    setRequesting(key);
    try {
      const { appointment } = await api.appointments.book({
        doctorId: doctor.doctorId,
        appointmentDate: date,
        appointmentTime: time,
        reason: concern,
        bookingSource: 'ai_assistant',
      });
      setEntries((e) => [
        ...e,
        { role: 'user', content: `Request ${doctor.name}, ${relativeDay(date)} at ${formatTime(time)}` },
        {
          role: 'assistant',
          content: `Done! I've sent your request to ${doctor.name}. It shows under "My appointments" as "Awaiting doctor" until they confirm. If they can't take it, I'll pass it to another suitable doctor straight away.`,
          actions: [{ type: 'requested', appointmentId: appointment.id, summary: `${doctor.name}, ${relativeDay(date)} at ${formatTime(time)}` }],
        },
      ]);
      window.dispatchEvent(new Event(APPOINTMENTS_CHANGED));
    } catch (err: any) {
      setEntries((e) => [...e, { role: 'assistant', content: `${err.message} Please pick another time.`, error: true }]);
    } finally {
      setRequesting(null);
    }
  };

  if (!chatAvailable) return null;
  // Staff use their own dashboards; the assistant is for patients and visitors.
  if (user && !user.patientId) return null;

  const starters = user?.patientId
    ? ['I have an itchy skin rash', 'Knee pain when walking', 'Status of my requests']
    : ['Fever and sore throat for 2 days', 'Which doctors are available?', 'Back pain after lifting'];

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-gradient-to-r from-brand-600 to-brand-800 px-5 py-3 text-sm font-medium text-white shadow-lg shadow-brand-700/30 transition-transform hover:-translate-y-0.5"
        >
          <Sparkles className="h-5 w-5" /> Find a doctor
        </button>
      )}

      {open && (
        <div className="fixed inset-x-3 bottom-3 z-50 flex max-h-[85vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[26rem]">
          <div className="flex items-center justify-between bg-gradient-to-r from-brand-600 to-brand-800 px-4 py-3.5 text-white">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15">
                <Bot className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-semibold">Care assistant</div>
                <div className="text-xs text-brand-100/90">Tell me what's wrong, I'll find the right doctor</div>
              </div>
            </div>
            <button onClick={() => setOpen(false)} className="rounded-md p-1 hover:bg-white/10" aria-label="Close chat">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4" style={{ minHeight: 300 }}>
            {entries.length === 0 && (
              <div className="space-y-3">
                <p className="rounded-xl rounded-tl-sm bg-white p-3 text-sm text-slate-700 shadow-sm">
                  Hi{user ? ` ${user.fullName.split(' ')[0]}` : ''}! Describe your symptoms in your own words. I'll suggest the right specialist and show their open times. Tap a time and I'll send the request to the doctor.
                </p>
                <div className="flex flex-wrap gap-2">
                  {starters.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="rounded-full border border-brand-200 bg-white px-3 py-1.5 text-xs text-brand-800 hover:bg-brand-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {entries.map((e, i) => (
              <div key={i} className="space-y-2">
                <div className={e.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={
                      e.role === 'user'
                        ? 'max-w-[85%] rounded-xl rounded-tr-sm bg-brand-700 px-3 py-2 text-sm text-white'
                        : `max-w-[90%] rounded-xl rounded-tl-sm px-3 py-2 text-sm shadow-sm ${e.error ? 'bg-rose-50 text-rose-800' : 'bg-white text-slate-800'}`
                    }
                  >
                    <p className="whitespace-pre-wrap">{e.content}</p>
                    {e.actions?.map((a) =>
                      a.type === 'requested' ? (
                        <Link
                          key={a.appointmentId}
                          to={`/patient/appointments/${a.appointmentId}`}
                          onClick={() => setOpen(false)}
                          className="mt-2 block rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
                        >
                          Request sent: {a.summary}. View status →
                        </Link>
                      ) : (
                        <div key={a.appointmentId} className="mt-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                          Cancelled: {a.summary}
                        </div>
                      )
                    )}
                  </div>
                </div>
                {e.suggestions && e.suggestions.doctors.length > 0 && (
                  <div className="space-y-2">
                    {e.suggestions.doctors.map((d) => (
                      <DoctorCard
                        key={d.doctorId}
                        doctor={d}
                        best={isBestMatch(d, e.suggestions!)}
                        requesting={requesting}
                        onPick={(date, time) => requestTime(d, date, time, e.suggestions!.concern)}
                      />
                    ))}
                    {!user && (
                      <p className="text-center text-xs text-slate-500">
                        <Link to={`/login?redirect=${encodeURIComponent(location.pathname)}`} className="font-medium text-brand-700 underline">
                          Sign in or register
                        </Link>{' '}
                        to send a request.
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}

            {busy && (
              <div className="flex justify-start">
                <div className="rounded-xl rounded-tl-sm bg-white px-3 py-2 text-sm text-slate-500 shadow-sm">
                  <span className="inline-flex gap-1">
                    <span className="animate-bounce">•</span>
                    <span className="animate-bounce [animation-delay:150ms]">•</span>
                    <span className="animate-bounce [animation-delay:300ms]">•</span>
                  </span>
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-end gap-2 border-t border-slate-200 p-3"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder="e.g. headache and fever since yesterday"
              maxLength={2000}
              className="max-h-28 flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-40"
              aria-label="Send"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <p className="border-t border-slate-100 px-3 py-1.5 text-center text-[11px] text-slate-400">
            AI assistant · not medical advice · emergencies: call your local emergency number
          </p>
        </div>
      )}
    </>
  );
};

function isBestMatch(d: DoctorSuggestion, s: ChatSuggestions): boolean {
  if (!s.specialty) return false;
  const stem = s.specialty.toLowerCase().split(' ')[0].slice(0, 5);
  return d.specialty.toLowerCase().includes(stem);
}

const DoctorCard: React.FC<{
  doctor: DoctorSuggestion;
  best: boolean;
  requesting: string | null;
  onPick: (date: string, time: string) => void;
}> = ({ doctor: d, best, requesting, onPick }) => (
  <div className={`rounded-xl border bg-white p-3 shadow-sm ${best ? 'border-brand-300 ring-1 ring-brand-100' : 'border-slate-200'}`}>
    <div className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-white">
        <Stethoscope className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">{d.name}</span>
          {best && <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">Best match</span>}
        </div>
        <div className="text-xs text-slate-500">
          {d.specialty} · {d.experienceYears} yrs exp{d.fee ? ` · ₹${d.fee}` : ''}
        </div>
      </div>
    </div>
    {d.date ? (
      <div className="mt-2.5">
        <div className="mb-1.5 text-xs font-medium text-slate-600">Open {relativeDay(d.date) === 'Today' ? 'today' : relativeDay(d.date) === 'Tomorrow' ? 'tomorrow' : `on ${relativeDay(d.date)}`}</div>
        <div className="flex flex-wrap gap-1.5">
          {d.times.slice(0, 6).map((t) => {
            const key = `${d.doctorId}-${d.date}-${t}`;
            return (
              <button
                key={t}
                disabled={!!requesting}
                onClick={() => onPick(d.date!, t)}
                className="rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-100 disabled:opacity-50"
              >
                {requesting === key ? 'Sending…' : formatTime(t)}
              </button>
            );
          })}
        </div>
      </div>
    ) : (
      <div className="mt-2 text-xs text-slate-500">No open times in the next two weeks.</div>
    )}
  </div>
);
