import React from 'react';
import { ButtonLink } from '../../components/ui';

export const NotFound: React.FC = () => (
  <div className="mx-auto max-w-md px-4 py-24 text-center">
    <h1 className="text-2xl font-semibold text-slate-900">Page not found</h1>
    <p className="mt-2 text-slate-500">The page you were looking for doesn't exist or has moved.</p>
    <div className="mt-6">
      <ButtonLink to="/">Back to home</ButtonLink>
    </div>
  </div>
);
