import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SessionProvider } from './lib/session';
import { AppLayout, PublicLayout } from './components/Layout';
import { Home } from './pages/public/Home';
import { SignIn } from './pages/public/SignIn';
import { NotFound } from './pages/public/NotFound';
import { PatientHome } from './pages/patient/PatientHome';
import { BookPage } from './pages/patient/BookPage';
import { AppointmentDetail } from './pages/patient/AppointmentDetail';
import { Profile } from './pages/patient/Profile';
import { DeskToday } from './pages/desk/DeskToday';
import { DeskBook } from './pages/desk/DeskBook';
import { DoctorToday } from './pages/doctor/DoctorToday';
import { Consultation } from './pages/doctor/Consultation';
import { AdminHome } from './pages/admin/AdminHome';
import { Team } from './pages/admin/Team';
import { Settings } from './pages/admin/Settings';
import { Activity } from './pages/admin/Activity';
import { PatientsSearch } from './pages/shared/PatientsSearch';
import { PatientDetail } from './pages/shared/PatientDetail';

export const App: React.FC = () => (
  <BrowserRouter>
    <SessionProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<SignIn />} />
          <Route path="/register" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<NotFound />} />
        </Route>

        <Route element={<AppLayout roles={['patient']} />}>
          <Route path="/book" element={<BookPage />} />
          <Route path="/patient" element={<PatientHome />} />
          <Route path="/patient/appointments/:id" element={<AppointmentDetail />} />
          <Route path="/patient/profile" element={<Profile />} />
        </Route>

        <Route element={<AppLayout roles={['receptionist', 'admin']} />}>
          <Route path="/desk" element={<DeskToday />} />
          <Route path="/desk/book" element={<DeskBook />} />
          <Route path="/desk/patients" element={<PatientsSearch basePath="/desk/patients" />} />
          <Route path="/desk/patients/:patientId" element={<PatientDetail backTo="/desk/patients" />} />
        </Route>

        <Route element={<AppLayout roles={['doctor']} />}>
          <Route path="/doctor" element={<DoctorToday />} />
          <Route path="/doctor/visit/:appointmentId" element={<Consultation />} />
          <Route path="/doctor/patients" element={<PatientsSearch basePath="/doctor/patients" />} />
          <Route path="/doctor/patients/:patientId" element={<PatientDetail backTo="/doctor/patients" />} />
        </Route>

        <Route element={<AppLayout roles={['admin']} />}>
          <Route path="/admin" element={<AdminHome />} />
          <Route path="/admin/team" element={<Team />} />
          <Route path="/admin/patients" element={<PatientsSearch basePath="/admin/patients" />} />
          <Route path="/admin/patients/:patientId" element={<PatientDetail backTo="/admin/patients" />} />
          <Route path="/admin/settings" element={<Settings />} />
          <Route path="/admin/activity" element={<Activity />} />
        </Route>
      </Routes>
    </SessionProvider>
  </BrowserRouter>
);
