import React, { useEffect, useState } from 'react';
import { isValidClinicLogoDataUrl } from '../lib/clinicLogo';

interface MedicalCrossProps {
  className?: string;
}

export function MedicalCrossMark({ className = 'w-8 h-8' }: MedicalCrossProps) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="9" fill="#0F766E" />
      <path
        d="M15.5 8.5C15.5 7.94772 15.9477 7.5 16.5 7.5H19.5C20.0523 7.5 20.5 7.94772 20.5 8.5V15.5H27.5C28.0523 15.5 28.5 15.9477 28.5 16.5V19.5C28.5 20.0523 28.0523 20.5 27.5 20.5H20.5V27.5C20.5 28.0523 20.0523 28.5 19.5 28.5H16.5C15.9477 28.5 15.5 28.0523 15.5 27.5V20.5H8.5C7.94772 20.5 7.5 20.0523 7.5 19.5V16.5C7.5 15.9477 7.94772 15.5 8.5 15.5H15.5V8.5Z"
        fill="white"
      />
      <path
        d="M10 18H14L15.8 14.5L18.4 21.5L20.5 18H26"
        stroke="#0F766E"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface ClinicLogoMarkProps {
  logoDataUrl?: string;
  clinicName?: string;
  className?: string;
}

export function ClinicLogoMark({
  logoDataUrl,
  clinicName = 'Établissement',
  className = 'w-9 h-9',
}: ClinicLogoMarkProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [logoDataUrl]);

  const safeLogo = logoDataUrl && isValidClinicLogoDataUrl(logoDataUrl) ? logoDataUrl : '';

  if (!safeLogo || imgError) {
    return <MedicalCrossMark className={className} />;
  }

  return (
    <div
      className={`${className} rounded-lg bg-white border border-slate-200/80 p-1 flex items-center justify-center overflow-hidden shrink-0`}
    >
      <img
        src={safeLogo}
        alt={`Logo ${clinicName}`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-full object-contain"
      />
    </div>
  );
}

interface DoctorAvatarProps {
  photoDataUrl?: string;
  fullName?: string;
  className?: string;
  textClassName?: string;
}

function extractDoctorInitials(fullName: string): string {
  const cleaned = fullName
    .replace(/^(dr\.?|docteur|pr\.?)\s+/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function DoctorAvatar({
  photoDataUrl,
  fullName = 'Médecin',
  className = 'w-11 h-11',
  textClassName = 'text-xs',
}: DoctorAvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoDataUrl]);

  const safePhoto =
    photoDataUrl && isValidClinicLogoDataUrl(photoDataUrl) ? photoDataUrl : '';

  if (!safePhoto || imgError) {
    return (
      <div
        aria-hidden="true"
        className={`${className} rounded-full bg-teal-50 border border-teal-200 text-teal-800 font-bold flex items-center justify-center shrink-0 select-none ${textClassName}`}
      >
        {extractDoctorInitials(fullName)}
      </div>
    );
  }

  return (
    <div
      className={`${className} rounded-full bg-slate-100 border border-[#DDE7EA] overflow-hidden shrink-0`}
    >
      <img
        src={safePhoto}
        alt={`Photo de profil de ${fullName}`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
