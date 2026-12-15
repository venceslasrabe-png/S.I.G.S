import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import { CLINIC_CREATOR_EMAIL, useAuth } from '../contexts/AuthContext';
import { Clinic } from '../types/clinic';

interface DeleteClinicModalProps {
  open: boolean;
  clinicTarget: Clinic | null;
  isActiveClinic?: boolean;
  onClose: () => void;
  onDeleted?: (deletedName: string, switchedToClinicName?: string) => void;
}

function formatDeleteClinicError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      if (parsed.error.includes('permission-denied') || parsed.error.includes('PERMISSION_DENIED')) {
        return `Suppression refusée par les règles de sécurité Firestore. Seul le compte vérifié ${CLINIC_CREATOR_EMAIL} est autorisé.`;
      }
      return parsed.error;
    }
  } catch {
    // Message standard non JSON
  }
  return raw || 'Impossible de supprimer cet établissement.';
}

export function DeleteClinicModal({
  open,
  clinicTarget,
  isActiveClinic = false,
  onClose,
  onDeleted,
}: DeleteClinicModalProps) {
  const { canCreateClinic, managedClinics, deleteClinic } = useAuth();
  const [confirmName, setConfirmName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !clinicTarget) {
      setConfirmName('');
      setSubmitting(false);
      setErrorMsg(null);
    }
  }, [open, clinicTarget]);

  if (!open || !canCreateClinic || !clinicTarget) {
    return null;
  }

  const remainingCount = managedClinics.filter(
    (c) => c.clinicId !== clinicTarget.clinicId,
  ).length;
  const isNameConfirmed = confirmName.trim() === clinicTarget.name.trim();

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isNameConfirmed || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await deleteClinic(clinicTarget);
      onDeleted?.(clinicTarget.name, result.switchedToClinicName);
      onClose();
    } catch (err) {
      setErrorMsg(formatDeleteClinicError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-clinic-modal-title"
    >
      <div className="bg-white border border-red-200 rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-red-200 flex items-center justify-between gap-3 bg-red-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="delete-clinic-modal-title"
                className="text-base font-bold text-[#0B2239] truncate"
              >
                Supprimer définitivement l’établissement
              </h2>
              <p className="text-xs text-red-800 truncate">
                Action irréversible réservée à {CLINIC_CREATOR_EMAIL}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg hover:bg-white/80 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleConfirmDelete(e)}
          className="p-6 space-y-4 overflow-y-auto"
        >
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          <div className="p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] space-y-1 text-xs">
            <p className="font-bold text-sm text-[#0B2239]">{clinicTarget.name}</p>
            <p className="text-slate-600">
              {clinicTarget.city} · Code équipe{' '}
              <span className="font-mono font-semibold text-[#0B2239]">
                {clinicTarget.joinCode || '—'}
              </span>
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 space-y-1.5 leading-relaxed">
            <p className="font-semibold">
              Cette suppression effacera définitivement toutes les données isolées de cet
              établissement :
            </p>
            <p>
              Patients, dossiers médicaux, consultations, ordonnances, laboratoire, pharmacie,
              hospitalisations, devis, factures, sessions et reçus de caisse FCFA, passages
              guérite, journaux d’audit et rattachements du personnel.
            </p>
            {isActiveClinic && (
              <p className="font-medium text-red-950 pt-1">
                {remainingCount > 0
                  ? 'Vous serez automatiquement basculé vers votre autre établissement après la suppression.'
                  : 'Ceci est votre dernier établissement actif : vous reviendrez ensuite à l’écran d’accueil pour créer ou rejoindre un établissement.'}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="confirm-delete-clinic-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Pour confirmer, saisissez exactement le nom de l’établissement :{' '}
              <span className="font-bold text-[#0B2239]">{clinicTarget.name}</span>
            </label>
            <input
              id="confirm-delete-clinic-name"
              type="text"
              autoComplete="off"
              disabled={submitting}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={clinicTarget.name}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600 disabled:bg-slate-50"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer disabled:opacity-60"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={!isNameConfirmed || submitting}
              className="min-h-[42px] px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              <span>
                {submitting ? 'Suppression en cours…' : 'Supprimer définitivement'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
