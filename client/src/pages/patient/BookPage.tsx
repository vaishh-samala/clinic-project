import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookingPicker } from '../../components/BookingPicker';
import { PageHeader } from '../../components/ui';

export const BookPage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (
    <div className="max-w-3xl">
      <PageHeader title="Request an appointment" subtitle="Pick a doctor and time. The doctor confirms your request, usually within the day." back={{ to: '/patient', label: 'My appointments' }} />
      <BookingPicker
        initialDoctorId={params.get('doctor') || undefined}
        bookingSource="patient_portal"
        submitLabel="Send request"
        onBooked={(a) => navigate(`/patient/appointments/${a.id}?booked=1`)}
      />
    </div>
  );
};
