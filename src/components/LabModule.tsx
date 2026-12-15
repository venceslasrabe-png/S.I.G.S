import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Download, Edit3, FlaskConical, Plus, Printer, Search, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatDateFr, formatFcfa } from '../lib/formatters';
import { buildPdfClinicMeta } from '../lib/pdfExport';
import { useAuth } from '../contexts/AuthContext';
import {
  Doctor,
  LAB_CATEGORY_LABELS,
  LAB_INTERPRETATION_LABELS,
  LAB_STATUS_LABELS,
  LabExam,
  LabExamCategory,
  LabExamStatus,
  LabInterpretation,
  Patient,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';

interface LabModuleProps {
  labExams: LabExam[];
  patients: Patient[];
  doctors: Doctor[];
  loading: boolean;
}

const LAB_EXAM_PRESETS: Array<{
  name: string;
  category: LabExamCategory;
  sampleType: string;
  priceFcfa: number;
  refRange: string;
}> = [
  {
    name: 'Goutte épaisse + TDR Paludisme',
    category: 'parasitologie',
    sampleType: 'Sang capillaire',
    priceFcfa: 5000,
    refRange: 'Négatif (0 parasite/µL)',
  },
  {
    name: 'Numération Formule Sanguine (NFS)',
    category: 'hematologie',
    sampleType: 'Sang veineux (tube EDTA)',
    priceFcfa: 8500,
    refRange: 'Hb H: 13–17 g/dL · F: 12–16 g/dL · GB: 4 000–10 000/mm³',
  },
  {
    name: 'Glycémie à jeun',
    category: 'biochimie',
    sampleType: 'Sang veineux (tube fluoré)',
    priceFcfa: 4000,
    refRange: '0,70 – 1,10 g/L',
  },
  {
    name: 'Sérologie Widal & Typhoïde',
    category: 'biologie',
    sampleType: 'Sérum (tube sec)',
    priceFcfa: 7500,
    refRange: 'Négatif (< 1/80)',
  },
  {
    name: 'Échographie abdominale / pelvienne',
    category: 'imagerie',
    sampleType: 'Imagerie ultrasonore',
    priceFcfa: 18000,
    refRange: 'Compte-rendu échographique',
  },
];

export function LabModule({ labExams, patients, doctors, loading }: LabModuleProps) {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole } = useAuth();
  const canManage =
    effectiveRole === 'admin' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier' ||
    effectiveRole === 'laborantin';
  const clinicMeta = useMemo(() => buildPdfClinicMeta(clinic), [clinic]);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'tous' | LabExamStatus>('tous');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingExam, setEditingExam] = useState<LabExam | null>(null);
  const [printPayload, setPrintPayload] = useState<PrintableDocumentPayload | null>(null);

  // Formulaire création
  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [category, setCategory] = useState<LabExamCategory>('parasitologie');
  const [examName, setExamName] = useState('');
  const [sampleType, setSampleType] = useState('');
  const [priceFcfa, setPriceFcfa] = useState(5000);
  const [requestedDate, setRequestedDate] = useState(todayIso);
  const [referenceRange, setReferenceRange] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Formulaire saisie résultats
  const [editStatus, setEditStatus] = useState<LabExamStatus>('resultat_disponible');
  const [editResultSummary, setEditResultSummary] = useState('');
  const [editReferenceRange, setEditReferenceRange] = useState('');
  const [editInterpretation, setEditInterpretation] = useState<LabInterpretation>('normal');
  const [editCompletedDate, setEditCompletedDate] = useState(todayIso);
  const [editPerformedBy, setEditPerformedBy] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return labExams.filter((ex) => {
      if (statusFilter !== 'tous' && ex.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ex.examCode.toLowerCase().includes(q) ||
        ex.patientName.toLowerCase().includes(q) ||
        ex.patientCode.toLowerCase().includes(q) ||
        ex.examName.toLowerCase().includes(q)
      );
    });
  }, [labExams, statusFilter, search]);

  const counts = useMemo(() => {
    const pending = labExams.filter(
      (e) => e.status === 'demande' || e.status === 'preleve' || e.status === 'en_cours',
    ).length;
    const ready = labExams.filter(
      (e) => e.status === 'resultat_disponible' || e.status === 'valide',
    ).length;
    const critical = labExams.filter((e) => e.interpretation === 'critique').length;
    return { pending, ready, critical };
  }, [labExams]);

  const openCreateModal = () => {
    const preset = LAB_EXAM_PRESETS[0];
    setFormError(null);
    setPatientId(patients[0]?.id ?? '');
    setDoctorId(patients[0]?.primaryDoctorId || doctors[0]?.id || '');
    setCategory(preset.category);
    setExamName(preset.name);
    setSampleType(preset.sampleType);
    setPriceFcfa(preset.priceFcfa);
    setReferenceRange(preset.refRange);
    setRequestedDate(todayIso);
    setShowCreateModal(true);
  };

  const openResultModal = (exam: LabExam) => {
    setFormError(null);
    setEditingExam(exam);
    setEditStatus(exam.status === 'demande' ? 'resultat_disponible' : exam.status);
    setEditResultSummary(exam.resultSummary);
    setEditReferenceRange(exam.referenceRange);
    setEditInterpretation(
      exam.interpretation === 'en_attente' ? 'normal' : exam.interpretation,
    );
    setEditCompletedDate(exam.completedDate || todayIso);
    setEditPerformedBy(
      exam.performedByName ||
        userAccount?.displayName ||
        firebaseUser?.displayName ||
        'Laboratoire',
    );
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManage) return;
    const pat = patients.find((p) => p.id === patientId);
    const docItem = doctors.find((d) => d.id === doctorId);
    if (!pat || !docItem) {
      setFormError('Sélectionnez un patient et un médecin prescripteur.');
      return;
    }
    const cleanName = clampString(examName, 140);
    if (cleanName.length < 2) {
      setFormError('Indiquez le nom de l’examen.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const examCode = `LAB-${new Date().getFullYear()}-${String(labExams.length + 1).padStart(3, '0')}`;
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      const ref = await addDoc(collection(db, 'clinics', clinicId, 'labExams'), {
        examCode,
        patientId: pat.id,
        patientCode: clampString(pat.patientCode, 32),
        patientName: clampString(pat.fullName, 160),
        doctorId: docItem.id,
        doctorName: clampString(docItem.fullName, 120),
        category,
        examName: cleanName,
        sampleType: clampString(sampleType, 60),
        priceFcfa: Math.max(0, Math.min(5_000_000, Math.round(Number(priceFcfa) || 0))),
        requestedDate,
        status: 'demande' as LabExamStatus,
        resultSummary: '',
        referenceRange: clampString(referenceRange, 300),
        interpretation: 'en_attente' as LabInterpretation,
        completedDate: '',
        performedByName: '',
        recordedByUid: firebaseUser.uid,
        recordedByName: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'laboratoire',
        entityId: ref.id,
        entityLabel: `${examCode} · ${pat.fullName}`,
        details: `Demande d’examen : ${cleanName}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });

      setShowCreateModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/labExams`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveResults = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManage || !editingExam) return;
    setSubmitting(true);
    setFormError(null);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      await updateDoc(doc(db, 'clinics', clinicId, 'labExams', editingExam.id), {
        status: editStatus,
        resultSummary: clampString(editResultSummary, 1500),
        referenceRange: clampString(editReferenceRange, 300),
        interpretation: editInterpretation,
        completedDate: clampString(editCompletedDate, 20),
        performedByName: clampString(editPerformedBy, 100),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'laboratoire',
        entityId: editingExam.id,
        entityLabel: `${editingExam.examCode} · ${editingExam.patientName}`,
        details: `Mise à jour résultats (${LAB_STATUS_LABELS[editStatus]} · ${LAB_INTERPRETATION_LABELS[editInterpretation]}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });

      setEditingExam(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/labExams/${editingExam.id}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = (mode: 'preview' | 'pdf', exam: LabExam) => {
    const patient = patients.find((p) => p.id === exam.patientId);
    const payload: PrintableDocumentPayload = { type: 'laboratoire', exam, patient };
    if (mode === 'preview') {
      setPrintPayload(payload);
    } else {
      triggerDirectPdfDownload(payload, clinicMeta);
      if (firebaseUser && clinicId && effectiveRole !== 'aucun') {
        void recordAuditLog({
          clinicId,
          action: 'consultation',
          entityType: 'laboratoire',
          entityId: exam.id,
          entityLabel: `${exam.examCode} · ${exam.patientName}`,
          details: 'Téléchargement PDF du bulletin de laboratoire.',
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
            Laboratoire &amp; Examens
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Demandes d’analyses biologiques ou d’imagerie, saisie des résultats et bulletins PDF.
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
            <span>Prescrire un examen</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">En attente de résultat</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
            {counts.pending}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Bulletins disponibles / validés</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-800">
            {counts.ready}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Résultats critiques signalés</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              counts.critical > 0 ? 'text-red-700' : 'text-[#0B2239]'
            }`}
          >
            {counts.critical}
          </p>
        </div>
      </div>

      {/* Recherche & Filtres */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher code LAB, patient ou examen…"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'tous', label: 'Tous' },
              { id: 'demande', label: 'Demandés' },
              { id: 'en_cours', label: 'En cours' },
              { id: 'resultat_disponible', label: 'Saisis' },
              { id: 'valide', label: 'Validés' },
            ] as Array<{ id: 'tous' | LabExamStatus; label: string }>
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

      {/* Liste des examens */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-[#DDE7EA] rounded-xl p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-[#DDE7EA] rounded-xl p-10 text-center space-y-3">
            <FlaskConical className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              Aucun examen de laboratoire enregistré.
            </p>
          </div>
        ) : (
          filtered.map((ex) => (
            <div
              key={ex.id}
              className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#0B2239]">{ex.examCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateFr(ex.requestedDate)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{LAB_CATEGORY_LABELS[ex.category]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatFcfa(ex.priceFcfa)}</span>
                </div>
                <p className="text-sm font-bold text-[#0B2239]">{ex.examName}</p>
                <p className="text-xs text-slate-600">
                  Patient : <strong className="text-slate-900">{ex.patientName}</strong> (
                  {ex.patientCode}) · Prescrit par {ex.doctorName}
                </p>
                <p className="text-xs text-slate-500">
                  Statut :{' '}
                  <strong className="text-teal-800">{LAB_STATUS_LABELS[ex.status]}</strong> ·
                  Interprétation :{' '}
                  <strong
                    className={
                      ex.interpretation === 'critique'
                        ? 'text-red-700'
                        : ex.interpretation === 'anormal'
                          ? 'text-amber-700'
                          : 'text-slate-800'
                    }
                  >
                    {LAB_INTERPRETATION_LABELS[ex.interpretation]}
                  </strong>
                </p>
                {ex.resultSummary && (
                  <p className="text-xs text-slate-700 bg-[#F9FCFC] border border-[#DDE7EA] rounded-lg px-3 py-2 mt-2">
                    {ex.resultSummary}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openResultModal(ex)}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 border border-[#DDE7EA] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-teal-700" />
                    <span>Saisir résultats</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExport('preview', ex)}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('pdf', ex)}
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

      {/* Modal prescription examen */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Prescrire un examen de laboratoire"
        >
          <div className="bg-white border border-[#DDE7EA] rounded-t-2xl sm:rounded-xl max-w-lg w-full overflow-hidden shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[#0B2239]">Nouvelle demande d’examen</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateExam(e)} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Modèle rapide (Congo)
                </label>
                <select
                  onChange={(e) => {
                    const preset = LAB_EXAM_PRESETS[Number(e.target.value)];
                    if (preset) {
                      setExamName(preset.name);
                      setCategory(preset.category);
                      setSampleType(preset.sampleType);
                      setPriceFcfa(preset.priceFcfa);
                      setReferenceRange(preset.refRange);
                    }
                  }}
                  className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-[#F9FCFC]"
                >
                  {LAB_EXAM_PRESETS.map((p, idx) => (
                    <option key={p.name} value={idx}>
                      {p.name} — {formatFcfa(p.priceFcfa)}
                    </option>
                  ))}
                </select>
              </div>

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
                    Prescripteur *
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

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Intitulé de l’examen *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={examName}
                  onChange={(e) => setExamName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catégorie
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as LabExamCategory)}
                    className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(LAB_CATEGORY_LABELS) as LabExamCategory[]).map((c) => (
                      <option key={c} value={c}>
                        {LAB_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prélèvement
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={sampleType}
                    onChange={(e) => setSampleType(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tarif (FCFA)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000000}
                    value={priceFcfa}
                    onChange={(e) => setPriceFcfa(Number(e.target.value))}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={requestedDate}
                    onChange={(e) => setRequestedDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Valeurs de référence
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={referenceRange}
                    onChange={(e) => setReferenceRange(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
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
                  {submitting ? 'Enregistrement…' : 'Enregistrer la demande'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal saisie résultats */}
      {editingExam && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Saisir les résultats d'examen"
        >
          <div className="bg-white border border-[#DDE7EA] rounded-t-2xl sm:rounded-xl max-w-lg w-full overflow-hidden shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#0B2239]">
                  Résultats · {editingExam.examCode}
                </h2>
                <p className="text-xs text-slate-500">
                  {editingExam.patientName} — {editingExam.examName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingExam(null)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveResults(e)} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as LabExamStatus)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(LAB_STATUS_LABELS) as LabExamStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {LAB_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Interprétation
                  </label>
                  <select
                    value={editInterpretation}
                    onChange={(e) => setEditInterpretation(e.target.value as LabInterpretation)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(LAB_INTERPRETATION_LABELS) as LabInterpretation[]).map((i) => (
                      <option key={i} value={i}>
                        {LAB_INTERPRETATION_LABELS[i]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Résultats détaillés
                </label>
                <textarea
                  rows={4}
                  maxLength={1500}
                  value={editResultSummary}
                  onChange={(e) => setEditResultSummary(e.target.value)}
                  placeholder="Saisissez les valeurs mesurées, observations et conclusions…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Valeurs de référence
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={editReferenceRange}
                  onChange={(e) => setEditReferenceRange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date résultat
                  </label>
                  <input
                    type="date"
                    value={editCompletedDate}
                    onChange={(e) => setEditCompletedDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Technicien / Biologiste
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={editPerformedBy}
                    onChange={(e) => setEditPerformedBy(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingExam(null)}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Validation…' : 'Enregistrer les résultats'}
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
