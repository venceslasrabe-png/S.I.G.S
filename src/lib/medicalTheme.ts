import { UserRole } from '../types/clinic';

export interface RoleColorTokens {
  codeName: string;
  accentText: string;
  surfaceTint: string;
  borderTint: string;
  dotColor: string;
}

export const MEDICAL_ROLE_COLORS: Record<UserRole, RoleColorTokens> = {
  admin: {
    codeName: 'Administration · Bleu Nuit Chirurgical',
    accentText: 'text-[#0B2239]',
    surfaceTint: 'bg-slate-100',
    borderTint: 'border-slate-300',
    dotColor: 'bg-[#0B2239]',
  },
  directeur_general: {
    codeName: 'Direction Générale · Lecture seule',
    accentText: 'text-violet-900',
    surfaceTint: 'bg-violet-50',
    borderTint: 'border-violet-200',
    dotColor: 'bg-violet-700',
  },
  medecin: {
    codeName: 'Corps médical · Vert Émeraude Clinique',
    accentText: 'text-teal-800',
    surfaceTint: 'bg-teal-50',
    borderTint: 'border-teal-200',
    dotColor: 'bg-teal-700',
  },
  infirmier: {
    codeName: 'Soins infirmiers · Cyan Hospitalier',
    accentText: 'text-sky-800',
    surfaceTint: 'bg-sky-50',
    borderTint: 'border-sky-200',
    dotColor: 'bg-sky-700',
  },
  accueil: {
    codeName: 'Admissions · Bleu Accueil',
    accentText: 'text-blue-800',
    surfaceTint: 'bg-blue-50',
    borderTint: 'border-blue-200',
    dotColor: 'bg-blue-700',
  },
  guerite: {
    codeName: 'Contrôle périmètre · Ardoise Sécurité',
    accentText: 'text-slate-700',
    surfaceTint: 'bg-slate-100',
    borderTint: 'border-slate-300',
    dotColor: 'bg-slate-600',
  },
  caissier: {
    codeName: 'Facturation FCFA · Ambre Officine',
    accentText: 'text-amber-800',
    surfaceTint: 'bg-amber-50',
    borderTint: 'border-amber-200',
    dotColor: 'bg-amber-600',
  },
  laborantin: {
    codeName: 'Laboratoire · Indigo Biologie',
    accentText: 'text-indigo-800',
    surfaceTint: 'bg-indigo-50',
    borderTint: 'border-indigo-200',
    dotColor: 'bg-indigo-600',
  },
  pharmacien: {
    codeName: 'Pharmacie · Émeraude Stock',
    accentText: 'text-emerald-800',
    surfaceTint: 'bg-emerald-50',
    borderTint: 'border-emerald-200',
    dotColor: 'bg-emerald-600',
  },
  aucun: {
    codeName: 'En attente · Triage Restreint',
    accentText: 'text-amber-800',
    surfaceTint: 'bg-amber-50',
    borderTint: 'border-amber-200',
    dotColor: 'bg-amber-500',
  },
};
