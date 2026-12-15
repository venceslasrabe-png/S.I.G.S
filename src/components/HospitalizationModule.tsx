import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { BedDouble, Download, Edit3, Plus, Printer, Search, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatDateFr, formatFcfa } from '../lib/formatters';
import { buildPdfClinicMeta } from '../lib/pdfExport';
import { useAuth } from '../contexts/AuthContext';
import {
  Doctor,
  HOSPITALIZATION_STATUS_LABELS,
  HOSPITAL_WARDS,
  Hospitalization,
  HospitalizationStatus,
  Patient,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';

interface HospitalizationModuleProps {
  hospitalizations: Hospitalization[];
  patients: Patient[];
  doctors: Doctor[];
  loading: boolean;
}

export function HospitalizationModule({
  hospitalizations,
  patients,
  doctors,
  loading,
}: HospitalizationModuleProps) {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole } = useAuth();
  const canManage =
    effectiveRole === 'admin' || effectiveRole === 'medecin' || effectiveRole === 'infirmier';
  const clinicMeta = useMemo(() => buildPdfClinicMeta(clinic), [clinic]);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'tous' | HospitalizationStatus>('tous');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingStay, setEditingStay] = useState<Hospitalization | null>(null);
  const [printPayload, setPrintPayload] = useState<PrintableDocumentPayload | null>(null);

  // Création
  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [ward, setWard] = useState<string>(HOSPITAL_WARDS[0]);
  const [roomNumber, setRoomNumber] = useState('CH-01');
  const [bedNumber, setBedNumber] = useState('Lit 1');
  const [dailyRateFcfa, setDailyRateFcfa] = useState(25000);
  const [admissionDate, setAdmissionDate] = useState(todayIso);
  const [expectedDischargeDate, setExpectedDischargeDate] = useState('');
  const [admissionReason, setAdmissionReason] = useState('');
  const [status, setStatus] = useState<HospitalizationStatus>('hospitalise');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Mise à jour / Sortie
  const [editStatus, setEditStatus] = useState<HospitalizationStatus>('sorti');
  const [editDischargeDate, setEditDischargeDate] = useState(todayIso);
  const [editDischargeSummary, setEditDischargeSummary] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hospitalizations.filter((h) => {
      if (statusFilter !== 'tous' && h.status !== statusFilter) return false;
      if (!q) return true;
      return (
        h.stayCode.toLowerCase().includes(q) ||
        h.patientName.toLowerCase().includes(q) ||
        h.ward.toLowerCase().includes(q) ||
        h.roomNumber.toLowerCase().includes(q)
      );
    });
  }, [hospitalizations, statusFilter, search]);

  const counts = useMemo(() => {
    const active = hospitalizations.filter((h) => h.status === 'hospitalise').length;
    const observation = hospitalizations.filter((h) => h.status === 'observation').length;
    const discharged = hospitalizations.filter((h) => h.status === 'sorti').length;
    return { active, observation, discharged };
  }, [hospitalizations]);

  const openCreateModal = () => {
    setFormError(null);
    setPatientId(patients[0]?.id ?? '');
    setDoctorId(patients[0]?.primaryDoctorId || doctors[0]?.id || '');
    setWard(HOSPITAL_WARDS[0]);
    setRoomNumber('CH-01');
    setBedNumber('Lit 1');
    setDailyRateFcfa(25000);
    setAdmissionDate(todayIso);
    setExpectedDischargeDate('');
    setAdmissionReason('');
    setStatus('hospitalise');
    setShowCreateModal(true);
  };

  const openEditModal = (stay: Hospitalization) => {
    setFormError(null);
    setEditingStay(stay);
    setEditStatus(stay.status);
    setEditDischargeDate(stay.dischargeDate || todayIso);
    setEditDischargeSummary(stay.dischargeSummary);
  };

  const handleCreateStay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManage) return;
    const pat = patients.find((p) => p.id === patientId);
    const docItem = doctors.find((d) => d.id === doctorId);
    if (!pat || !docItem) {
      setFormError('Sélectionnez un patient et un médecin responsable.');
      return;
    }
    const cleanReason = clampString(admissionReason, 400);
    if (cleanReason.length < 2) {
      setFormError('Indiquez le motif d’hospitalisation.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const stayCode = `HOSP-${new Date().getFullYear()}-${String(hospitalizations.length + 1).padStart(3, '0')}`;
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      const ref = await addDoc(collection(db, 'clinics', clinicId, 'hospitalizations'), {
        stayCode,
        patientId: pat.id,
        patientCode: clampString(pat.patientCode, 32),
        patientName: clampString(pat.fullName, 160),
        doctorId: docItem.id,
        doctorName: clampString(docItem.fullName, 120),
        ward: clampString(ward, 80),
        roomNumber: clampString(roomNumber || 'CH-01', 20),
        bedNumber: clampString(bedNumber || 'Lit 1', 20),
        dailyRateFcfa: Math.max(0, Math.min(2_000_000, Math.round(Number(dailyRateFcfa) || 0))),
        admissionDate,
        expectedDischargeDate: clampString(expectedDischargeDate, 20),
        dischargeDate: '',
        admissionReason: cleanReason,
        dischargeSummary: '',
        status,
        recordedByUid: firebaseUser.uid,
        recordedByName: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'hospitalisation',
        entityId: ref.id,
        entityLabel: `${stayCode} · ${pat.fullName}`,
        details: `Admission en ${ward} (${roomNumber}, ${bedNumber}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });

      setShowCreateModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/hospitalizations`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManage || !editingStay) return;
    setSubmitting(true);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      await updateDoc(doc(db, 'clinics', clinicId, 'hospitalizations', editingStay.id), {
        status: editStatus,
        dischargeDate:
          editStatus === 'sorti' || editStatus === 'transfere'
            ? clampString(editDischargeDate || todayIso, 20)
            : '',
        dischargeSummary: clampString(editDischargeSummary, 800),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'hospitalisation',
        entityId: editingStay.id,
        entityLabel: `${editingStay.stayCode} · ${editingStay.patientName}`,
        details: `Séjour mis à jour : ${HOSPITALIZATION_STATUS_LABELS[editStatus]}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });

      setEditingStay(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/hospitalizations/${editingStay.id}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = (mode: 'preview' | 'pdf', stay: Hospitalization) => {
    const patient = patients.find((p) => p.id === stay.patientId);
    const payload: PrintableDocumentPayload = { type: 'hospitalisation', stay, patient };
    if (mode === 'preview') {
      setPrintPayload(payload);
    } else {
      triggerDirectPdfDownload(payload, clinicMeta);
      if (firebaseUser && clinicId && effectiveRole !== 'aucun') {
        void recordAuditLog({
          clinicId,
          action: 'consultation',
          entityType: 'hospitalisation',
          entityId: stay.id,
          entityLabel: `${stay.stayCode} · ${stay.patientName}`,
          details: 'Téléchargement PDF du billet d’hospitalisation.',
          actorUid: firebaseUser.uid,
          actorName: clampString(
            userAccount?.displayName || firebaseUser.displayName || 'Personnel',
            100,
          ),
          actorRole: effectiveRole,
        });
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Hospitalisation &amp; Lits
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Affectation des chambres et lits, suivi des séjours en observation et billets de sortie.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            disabled={patients.length === 0 || doctors.length === 0}
            onClick={openCreateModal}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Admettre en lit</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Lits occupés (Hospitalisés)</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
            {counts.active}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">En mise en observation</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-cyan-800">
            {counts.observation}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Sorties validées</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-800">
            {counts.discharged}
          </p>
        </div>
      </div>

      <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher séjour, patient, unité ou chambre…"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'tous', label: 'Tous' },
              { id: 'hospitalise', label: 'Hospitalisés' },
              { id: 'observation', label: 'Observation' },
              { id: 'sorti', label: 'Sortis' },
              { id: 'transfere', label: 'Transférés' },
            ] as Array<{ id: 'tous' | HospitalizationStatus; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-[#0B2239] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-[#DDE7EA] rounded-xl p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-[#DDE7EA] rounded-xl p-10 text-center space-y-3">
            <BedDouble className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              Aucun séjour d’hospitalisation enregistré.
            </p>
          </div>
        ) : (
          filtered.map((h) => (
            <div
              key={h.id}
              className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#0B2239]">{h.stayCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{h.ward}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-cyan-800">
                    Ch. {h.roomNumber} / {h.bedNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatFcfa(h.dailyRateFcfa)}/j</span>
                </div>
                <p className="text-sm font-bold text-[#0B2239]">
                  {h.patientName}{' '}
                  <span className="font-mono text-xs font-normal text-slate-500">
                    ({h.patientCode})
                  </span>
                </p>
                <p className="text-xs text-slate-600">
                  Entrée le {formatDateFr(h.admissionDate)} · Responsable : {h.doctorName} ·
                  Statut :{' '}
                  <strong className="text-teal-800">
                    {HOSPITALIZATION_STATUS_LABELS[h.status]}
                  </strong>
                  {h.dischargeDate ? ` · Sortie le ${formatDateFr(h.dischargeDate)}` : ''}
                </p>
                <p className="text-xs text-slate-700 bg-[#F9FCFC] border border-[#DDE7EA] rounded-lg px-3 py-2 mt-2">
                  {h.admissionReason}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openEditModal(h)}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 border border-[#DDE7EA] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-teal-700" />
                    <span>Suivi / Sortie</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExport('preview', h)}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('pdf', h)}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal admission */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Admettre un patient en hospitalisation"
        >
          <div className="bg-white border border-[#DDE7EA] rounded-t-2xl sm:rounded-xl max-w-lg w-full shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[#0B2239]">Admission en hospitalisation</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateStay(e)} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Patient *</label>
                  <select
                    required
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Médecin responsable *
                  </label>
                  <select
                    required
                    value={doctorId}
                    onChange={(e) => setDoctorId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unité *</label>
                  <select
                    value={ward}
                    onChange={(e) => setWard(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {HOSPITAL_WARDS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Chambre *</label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lit *</label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={bedNumber}
                    onChange={(e) => setBedNumber(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Statut initial
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as HospitalizationStatus)}
                    className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="hospitalise">Hospitalisé</option>
                    <option value="observation">Mise en observation</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date d’entrée *
                  </label>
                  <input
                    type="date"
                    required
                    value={admissionDate}
                    onChange={(e) => setAdmissionDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tarif/jour (FCFA)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2000000}
                    value={dailyRateFcfa}
                    onChange={(e) => setDailyRateFcfa(Number(e.target.value))}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motif d’hospitalisation *
                </label>
                <textarea
                  required
                  rows={3}
                  minLength={2}
                  maxLength={400}
                  value={admissionReason}
                  onChange={(e) => setAdmissionReason(e.target.value)}
                  placeholder="Diagnostic d’admission, surveillance requise…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Admission…' : 'Confirmer l’admission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal suivi / sortie */}
      {editingStay && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Mettre à jour le séjour"
        >
          <div className="bg-white border border-[#DDE7EA] rounded-t-2xl sm:rounded-xl max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#0B2239]">
                  Suivi séjour · {editingStay.stayCode}
                </h2>
                <p className="text-xs text-slate-500">
                  {editingStay.patientName} — {editingStay.ward} ({editingStay.roomNumber})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStay(null)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleUpdateStay(e)} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as HospitalizationStatus)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(HOSPITALIZATION_STATUS_LABELS) as HospitalizationStatus[]).map(
                      (s) => (
                        <option key={s} value={s}>
                          {HOSPITALIZATION_STATUS_LABELS[s]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                {(editStatus === 'sorti' || editStatus === 'transfere') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Date de sortie
                    </label>
                    <input
                      type="date"
                      value={editDischargeDate}
                      onChange={(e) => setEditDischargeDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Résumé clinique &amp; Décision de sortie
                </label>
                <textarea
                  rows={4}
                  maxLength={800}
                  value={editDischargeSummary}
                  onChange={(e) => setEditDischargeSummary(e.target.value)}
                  placeholder="Évolution, traitement de sortie, consignes de suivi…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStay(null)}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Enregistrement…' : 'Enregistrer le suivi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PrintableDocumentModal
        payload={printPayload}
        clinicMeta={clinicMeta}
        onClose={() => setPrintPayload(null)}
      />
    </div>
  );
}
