import React, { useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { HeartPulse, LogOut, Menu, X } from 'lucide-react';
import type { Role } from '../api/client';
import { useSession } from '../lib/session';
import { ROLE_HOME, ROLE_LABEL } from '../lib/format';
import { buttonClass, Spinner } from './ui';
import { AssistantChat } from './AssistantChat';

const NAV: Record<Role, Array<{ to: string; label: string; end?: boolean }>> = {
  patient: [
    { to: '/patient', label: 'My appointments', end: true },
    { to: '/book', label: 'Book a visit' },
    { to: '/patient/profile', label: 'My details' },
  ],
  receptionist: [
    { to: '/desk', label: 'Today', end: true },
    { to: '/desk/book', label: 'New booking' },
    { to: '/desk/patients', label: 'Patients' },
  ],
  doctor: [
    { to: '/doctor', label: 'My patients today', end: true },
    { to: '/doctor/patients', label: 'Patient records' },
  ],
  admin: [
    { to: '/admin', label: 'Overview', end: true },
    { to: '/desk', label: 'Today', end: true },
    { to: '/admin/team', label: 'Doctors & staff' },
    { to: '/admin/patients', label: 'Patients' },
    { to: '/admin/settings', label: 'Clinic settings' },
    { to: '/admin/activity', label: 'Activity' },
  ],
};

const Logo: React.FC<{ to?: string }> = ({ to = '/' }) => {
  const { clinic } = useSession();
  return (
    <Link to={to} className="flex items-center gap-2.5 font-display text-[1.05rem] font-bold text-slate-900">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-700/30">
        <HeartPulse className="h-[18px] w-[18px]" />
      </span>
      <span className="truncate">{clinic?.name || 'Clinic'}</span>
    </Link>
  );
};

/** Public website pages (home, sign in). */
export const PublicLayout: React.FC = () => {
  const { user } = useSession();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <nav className="flex items-center gap-2">
            {user ? (
              <Link to={ROLE_HOME[user.role]} className={buttonClass('primary', 'sm')}>
                Go to my account
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonClass('ghost', 'sm')}>
                  Sign in
                </Link>
                <span className="hidden sm:block">
                  <Link to="/book" className={buttonClass('primary', 'sm')}>
                    Book appointment
                  </Link>
                </span>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <SiteFooter />
      {(!user || user.role === 'patient') && <AssistantChat />}
    </div>
  );
};

const SiteFooter: React.FC = () => {
  const { clinic } = useSession();
  return (
    <footer className="border-t border-slate-200/70 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-4 py-6 text-sm text-slate-500 sm:px-6">
        <span>© {new Date().getFullYear()} {clinic?.name}</span>
        <span>In an emergency, call your local emergency number.</span>
      </div>
    </footer>
  );
};

/** Signed-in area. Redirects to sign-in when needed and blocks other roles. */
export const AppLayout: React.FC<{ roles: Role[] }> = ({ roles }) => {
  const { user, loading, signOut } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!roles.includes(user.role)) return <Navigate to={ROLE_HOME[user.role]} replace />;

  const links = NAV[user.role];
  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-8">
            <Logo to={ROLE_HOME[user.role]} />
            <nav className="hidden items-center gap-1 md:flex">
              {links.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.end}
                  className={({ isActive }) =>
                    `rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${isActive ? 'bg-brand-700 text-white shadow-sm shadow-brand-700/30' : 'text-slate-600 hover:bg-brand-50 hover:text-brand-800'}`
                  }
                >
                  {l.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2.5 sm:flex">
              <div className="text-right">
                <div className="text-sm font-medium text-slate-900">{user.fullName}</div>
                <div className="text-xs text-slate-500">{ROLE_LABEL[user.role]}</div>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
                {user.fullName.replace(/^Dr\.?\s*/i, '').charAt(0).toUpperCase()}
              </span>
            </div>
            <span className="hidden md:block">
              <button onClick={handleSignOut} className={buttonClass('ghost', 'sm')} title="Sign out">
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </span>
            <button className="rounded-md p-2 text-slate-600 hover:bg-slate-100 md:hidden" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="border-t border-slate-100 px-4 py-2 md:hidden">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) => `block rounded-md px-3 py-2 text-sm ${isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-700'}`}
              >
                {l.label}
              </NavLink>
            ))}
            <button onClick={handleSignOut} className="block w-full rounded-md px-3 py-2 text-left text-sm text-slate-700">
              Sign out
            </button>
          </nav>
        )}
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>
      {user.role === 'patient' && <AssistantChat />}
    </div>
  );
};
