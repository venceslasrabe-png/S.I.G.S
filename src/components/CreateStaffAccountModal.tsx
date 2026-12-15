import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  DEFAULT_SERVICES_BY_ROLE,
  Doctor,
  ROLE_LABELS,
  SERVICE_CATALOG,
  ServiceModuleId,
} from '../types/clinic';

export interface CreatedStaffAccountSummary {
  fullName: string;
  email: string;
  role: ActiveRole;
  verificationSent?: boolean;
}

interface CreateStaffAccountModalProps {
  open: boolean;
  doctors: Doctor[];
  onClose: () => void;
  onCreated?: (summary: CreatedStaffAccountSummary) => void;
}

const ALL_ACTIVE_ROLES: ActiveRole[] = [
  'accueil',
  'guerite',
  'caissier',
  'laborantin',
  'pharmacien',
  'infirmier',
  'medecin',
  'directeur_general',
  'admin',
];

const ASSIGNABLE_SERVICES = SERVICE_CATALOG.filter((s) => !s.adminOnly);

export function CreateStaffAccountModal({
  open,
  doctors,
  onClose,
  onCreated,
}: CreateStaffAccountModalProps) {
  const { clinic, userAccount, effectiveRole, canCreateClinic, createStaffAccount } = useAuth();

  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffConfirmPassword, setStaffConfirmPassword] = useState('');
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const [staffRole, setStaffRole] = useState<ActiveRole>('accueil');
  const [staffLinkedDoctorId, setStaffLinkedDoctorId] = useState('');
  const [staffServices, setStaffServices] = useState<ServiceModuleId[]>([
    ...DEFAULT_SERVICES_BY_ROLE.accueil,
  ]);
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [createStaffError, setCreateStaffError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffConfirmPassword('');
      setShowStaffPassword(false);
      setStaffRole('accueil');
      setStaffLinkedDoctorId('');
      setStaffServices([...DEFAULT_SERVICES_BY_ROLE.accueil]);
      setCreateStaffError(null);
    }
  }, [open]);

  if (!open || effectiveRole !== 'admin') return null;

  const availableRoles = canCreateClinic
    ? ALL_ACTIVE_ROLES
    : ALL_ACTIVE_ROLES.filter((r) => r !== 'admin');

  const clinicDisplayName = clinic?.name || userAccount?.clinicName || 'Centre de Santé';

  const handleStaffRoleChange = (nextRole: ActiveRole) => {
    setStaffRole(nextRole);
    setStaffServices([...(DEFAULT_SERVICES_BY_ROLE[nextRole] ?? [])]);
    if (nextRole !== 'medecin') {
      setStaffLinkedDoctorId('');
    }
  };

  const toggleStaffService = (serviceId: ServiceModuleId) => {
    if (staffRole === 'admin' || staffRole === 'directeur_general') return;
    if (serviceId === 'roles' || serviceId === 'audit') return;
    setStaffServices((prev) => {
      const exists = prev.includes(serviceId);
      if (exists && prev.length <= 1) return prev;
      return exists ? prev.filter((s) => s !== serviceId) : [...prev, serviceId];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateStaffError(null);

    const trimmedName = staffName.trim();
    const trimmedEmail = staffEmail.trim();

    if (trimmedName.length < 2) {
      setCreateStaffError('Veuillez saisir le nom complet (2 caractères minimum).');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setCreateStaffError('Veuillez saisir une adresse mail valide.');
      return;
    }
    if (staffPassword.length < 6) {
      setCreateStaffError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (staffPassword !== staffConfirmPassword) {
      setCreateStaffError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setCreatingStaff(true);
    try {
      const res = await createStaffAccount({
        fullName: trimmedName,
        email: trimmedEmail,
        password: staffPassword,
        role: staffRole,
        linkedDoctorId: staffRole === 'medecin' ? staffLinkedDoctorId : '',
        allowedServices: staffServices,
      });
      if (!res.ok) {
        setCreateStaffError(res.error || 'Impossible de créer les accès.');
        return;
      }
      onClose();
      onCreated?.({
        fullName: trimmedName,
        email: res.email || trimmedEmail,
        role: staffRole,
        verificationSent: res.verificationSent,
      });
    } finally {
      setCreatingStaff(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-staff-modal-title"
    >
      <div className="bg-white border border-[#DDE7EA] rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-3 bg-[#F9FCFC]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="create-staff-modal-title"
                className="text-base font-bold text-[#0B2239] truncate"
              >
                Créer les accès du personnel
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Rattaché directement à {clinicDisplayName}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={creatingStaff}
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="p-6 space-y-4 overflow-y-auto"
        >
          {createStaffError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {createStaffError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nom complet *
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Ex. : Dr. Jean-Claude Moukala"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Adresse mail *
            </label>
            <input
              type="email"
              required
              maxLength={160}
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="prenom.nom@etablissement.cg"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mot de passe (6 car. min.) *
              </label>
              <div className="relative">
                <input
                  type={showStaffPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowStaffPassword((p) => !p)}
                  aria-label={
                    showStaffPassword
                      ? 'Masquer le mot de passe'
                      : 'Afficher le mot de passe'
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  {showStaffPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Confirmer le mot de passe *
              </label>
              <input
                type={showStaffPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={staffConfirmPassword}
                onChange={(e) => setStaffConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Rôle / Poste attribué *
              </label>
              <select
                value={staffRole}
                onChange={(e) => handleStaffRoleChange(e.target.value as ActiveRole)}
                className="w-full min-h-[42px] px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
              >
                {availableRoles.map((r) => (
                  <option key={r} value={r}>
                    {r === 'admin' ? '2ᵉ Administrateur (délégué)' : ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            {staffRole === 'medecin' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fiche médecin associée
                </label>
                <select
                  value={staffLinkedDoctorId}
                  onChange={(e) => setStaffLinkedDoctorId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Associer plus tard…</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="p-3 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#0B2239]">
                Services autorisés pour ce compte
              </span>
              {staffRole === 'admin' ? (
                <span className="text-[11px] font-medium text-teal-800">
                  Tous les 12 services
                </span>
              ) : staffRole === 'directeur_general' ? (
                <span className="text-[11px] font-medium text-violet-800">
                  12 rubriques en lecture seule
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setStaffServices([...(DEFAULT_SERVICES_BY_ROLE[staffRole] ?? [])])
                  }
                  className="text-[11px] font-medium text-teal-800 hover:underline cursor-pointer"
                >
                  Réinitialiser
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ASSIGNABLE_SERVICES.map((svc) => {
                const checked =
                  staffRole === 'admin' ||
                  staffRole === 'directeur_general' ||
                  staffServices.includes(svc.id);
                const disabled =
                  staffRole === 'admin' ||
                  staffRole === 'directeur_general' ||
                  (checked && staffServices.length <= 1);
                return (
                  <label
                    key={svc.id}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-2 transition-colors ${
                      checked
                        ? 'bg-teal-50/70 border-teal-300 text-[#0B2239] font-medium'
                        : 'bg-white border-slate-200 text-slate-600'
                    } ${disabled ? 'opacity-80 cursor-default' : 'cursor-pointer hover:border-teal-400'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleStaffService(svc.id)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span className="truncate">{svc.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={creatingStaff}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={creatingStaff}
              className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {creatingStaff && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{creatingStaff ? 'Création en cours…' : 'Créer les accès'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
