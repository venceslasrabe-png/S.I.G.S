import React, { useEffect, useState } from 'react';
import { Building2, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { processClinicLogoFile } from '../lib/clinicLogo';
import { CONGO_CITIES } from '../types/clinic';
import { ClinicLogoMark } from './MedicalBrand';

interface CreateClinicModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (clinicName: string) => void;
}

function formatCreateClinicError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      if (parsed.error.includes('permission-denied') || parsed.error.includes('PERMISSION_DENIED')) {
        return 'Action refusée par les règles de sécurité Firestore. Vérifiez que vous êtes connecté avec le compte autorisé.';
      }
      return parsed.error;
    }
  } catch {
    // Message standard non JSON
  }
  return raw || 'Impossible de créer l’établissement.';
}

export function CreateClinicModal({ open, onClose, onCreated }: CreateClinicModalProps) {
  const { canCreateClinic, createClinic } = useAuth();

  const [clinicName, setClinicName] = useState('');
  const [clinicCity, setClinicCity] = useState<string>(CONGO_CITIES[0]);
  const [clinicEmail, setClinicEmail] = useState('');
  const [clinicPhone, setClinicPhone] = useState('');
  const [clinicLocation, setClinicLocation] = useState('');
  const [clinicBusinessReg, setClinicBusinessReg] = useState('');
  const [clinicLogoDataUrl, setClinicLogoDataUrl] = useState('');
  const [processingLogo, setProcessingLogo] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setClinicName('');
      setClinicCity(CONGO_CITIES[0]);
      setClinicEmail('');
      setClinicPhone('');
      setClinicLocation('');
      setClinicBusinessReg('');
      setClinicLogoDataUrl('');
      setProcessingLogo(false);
      setSubmitting(false);
      setErrorMsg(null);
    }
  }, [open]);

  if (!open || !canCreateClinic) {
    return null;
  }

  const handleLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setProcessingLogo(true);
    try {
      const dataUrl = await processClinicLogoFile(file);
      setClinicLogoDataUrl(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible d’importer ce logo.');
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedName = clinicName.trim();
    if (trimmedName.length < 2) {
      setErrorMsg('Saisissez le nom de votre établissement (2 caractères minimum).');
      return;
    }
    setSubmitting(true);
    try {
      await createClinic({
        name: trimmedName,
        city: clinicCity,
        email: clinicEmail,
        phone: clinicPhone,
        location: clinicLocation,
        businessRegNumber: clinicBusinessReg,
        logoDataUrl: clinicLogoDataUrl,
      });
      onCreated?.(trimmedName);
      onClose();
    } catch (err) {
      setErrorMsg(formatCreateClinicError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-clinic-modal-title"
    >
      <div className="bg-white border border-[#DDE7EA] rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-3 bg-[#F9FCFC]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="create-clinic-modal-title"
                className="text-base font-bold text-[#0B2239] truncate"
              >
                Créer un établissement
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Nouvel espace isolé S.I.G.S · République du Congo · FCFA
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
          className="p-6 space-y-4 overflow-y-auto"
        >
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nom de l’établissement de santé *
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              placeholder="Ex. : Centre de Santé Talangaï"
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ville (République du Congo) *
              </label>
              <select
                value={clinicCity}
                onChange={(e) => setClinicCity(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {CONGO_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Pays &amp; Monnaie
              </label>
              <input
                type="text"
                disabled
                value="République du Congo · FCFA"
                className="w-full min-h-[44px] px-3 py-2 text-xs border border-slate-200 bg-slate-50 text-slate-600 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Adresse mail
              </label>
              <input
                type="email"
                maxLength={160}
                value={clinicEmail}
                onChange={(e) => setClinicEmail(e.target.value)}
                placeholder="contact@centre-sante.cg"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="tel"
                maxLength={40}
                value={clinicPhone}
                onChange={(e) => setClinicPhone(e.target.value)}
                placeholder="+242 06 600 00 00"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Localisation / Adresse complète
            </label>
            <input
              type="text"
              maxLength={200}
              value={clinicLocation}
              onChange={(e) => setClinicLocation(e.target.value)}
              placeholder="Ex. : Avenue de l’OUA, Quartier Bacongo, Brazzaville"
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Numéro de registre d’entreprise (RCCM / NIU)
            </label>
            <input
              type="text"
              maxLength={80}
              value={clinicBusinessReg}
              onChange={(e) => setClinicBusinessReg(e.target.value)}
              placeholder="Ex. : RCCM CG-BZV-01-2025-B12-00412"
              className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div className="p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ClinicLogoMark
                logoDataUrl={clinicLogoDataUrl}
                clinicName={clinicName || 'Établissement'}
                className="w-12 h-12"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0B2239]">
                  Logo de l’établissement (optionnel)
                </p>
                <p className="text-[11px] text-slate-500">
                  PNG, JPG, WebP ou SVG · modifiable à tout moment
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                <span>
                  {processingLogo
                    ? 'Traitement…'
                    : clinicLogoDataUrl
                      ? 'Changer'
                      : 'Importer'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => void handleLogoSelect(e)}
                  className="sr-only"
                />
              </label>
              {clinicLogoDataUrl && (
                <button
                  type="button"
                  onClick={() => setClinicLogoDataUrl('')}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Retirer</span>
                </button>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            La création ouvre immédiatement le nouvel espace isolé avec un code d’accès unique
            pour votre équipe et vous y rattache en tant qu’administrateur.
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting || processingLogo}
              className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {submitting ? 'Création de l’espace isolé…' : 'Créer l’établissement'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
