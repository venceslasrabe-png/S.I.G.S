import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Download, LogIn, LogOut, Plus, Printer, Search, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import {
  clampString,
  formatDurationMinutes,
  formatTimestampTime,
  getElapsedMinutes,
} from '../lib/formatters';
import { buildPdfClinicMeta } from '../lib/pdfExport';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  GateEntry,
  VISITOR_TYPE_LABELS,
  VisitorType,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';

type GateFilter = 'present' | 'sorti' | 'tous';

const DESTINATIONS = [
  'Accueil principal',
  'Caisse & Facturation',
  'Salle d’attente générale',
  'Salle d’attente Pédiatrie',
  'Pharmacie / Magasin',
  'Administration',
];

export function GateModule() {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole } = useAuth();
  const [entries, setEntries] = useState<GateEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<GateFilter>('present');
  const [search, setSearch] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [exitingId, setExitingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [printablePayload, setPrintablePayload] = useState<PrintableDocumentPayload | null>(null);

  // Formulaire nouvelle entrée
  const [visitorName, setVisitorName] = useState('');
  const [visitorType, setVisitorType] = useState<VisitorType>('patient');
  const [phone, setPhone] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [destination, setDestination] = useState(DESTINATIONS[0]);
  const [badgeNumber, setBadgeNumber] = useState('');
  const [notes, setNotes] = useState('');

  const canWriteGate = effectiveRole === 'admin' || effectiveRole === 'guerite';

  const clinicMeta = useMemo(
    () => buildPdfClinicMeta(clinic, userAccount?.clinicName || 'Centre de Santé'),
    [clinic, userAccount?.clinicName],
  );

  const logGateExportAudit = (actionType: 'pdf' | 'print', entry: GateEntry) => {
    if (!firebaseUser || !clinicId) return;
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Agent guérite',
      100,
    );
    void recordAuditLog({
      clinicId,
      action: 'consultation',
      entityType: 'guerite',
      entityId: entry.id,
      entityLabel: entry.visitorName,
      details:
        actionType === 'pdf'
          ? 'Téléchargement PDF : Billet de passage guérite.'
          : 'Impression : Billet de passage guérite.',
      actorUid: firebaseUser.uid,
      actorName,
      actorRole: effectiveRole as ActiveRole,
    });
  };

  // Rafraîchit uniquement l'affichage des durées en direct chaque 30s (aucun appel Firestore)
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!firebaseUser || !clinicId) return;
    const path = `clinics/${clinicId}/gateEntries`;
    const q = query(
      collection(db, 'clinics', clinicId, 'gateEntries'),
      orderBy('entryAt', 'desc'),
      limit(120),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: GateEntry[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            visitorName: data.visitorName,
            visitorType: data.visitorType,
            phone: data.phone ?? '',
            idNumber: data.idNumber ?? '',
            destination: data.destination,
            badgeNumber: data.badgeNumber ?? '',
            status: data.status,
            entryAt: data.entryAt ?? null,
            exitAt: data.exitAt ?? null,
            durationMinutes: data.durationMinutes ?? null,
            recordedByUid: data.recordedByUid,
            recordedByName: data.recordedByName,
            exitByUid: data.exitByUid ?? null,
            notes: data.notes ?? '',
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
          };
        });
        setEntries(list);
        setLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [firebaseUser, clinicId]);

  const stats = useMemo(() => {
    const presentList = entries.filter((e) => e.status === 'present');
    const exitedList = entries.filter((e) => e.status === 'sorti');
    const durations = exitedList
      .map((e) => e.durationMinutes)
      .filter((d): d is number => typeof d === 'number' && Number.isFinite(d));
    const avgDuration =
      durations.length > 0
        ? Math.round(durations.reduce((sum, v) => sum + v, 0) / durations.length)
        : null;
    return {
      presentCount: presentList.length,
      exitedCount: exitedList.length,
      totalCount: entries.length,
      avgDuration,
    };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter !== 'tous' && e.status !== filter) return false;
      if (!q) return true;
      return (
        e.visitorName.toLowerCase().includes(q) ||
        e.destination.toLowerCase().includes(q) ||
        e.badgeNumber.toLowerCase().includes(q) ||
        e.idNumber.toLowerCase().includes(q)
      );
    });
  }, [entries, filter, search]);

  const resetForm = () => {
    setVisitorName('');
    setVisitorType('patient');
    setPhone('');
    setIdNumber('');
    setDestination(DESTINATIONS[0]);
    setBadgeNumber('');
    setNotes('');
    setFormError(null);
  };

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteGate) return;
    const cleanName = clampString(visitorName, 100);
    if (cleanName.length < 2) {
      setFormError('Le nom complet doit contenir au moins 2 caractères.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Agent guérite',
      100,
    );

    try {
      const ref = await addDoc(collection(db, 'clinics', clinicId, 'gateEntries'), {
        visitorName: cleanName,
        visitorType,
        phone: clampString(phone, 30),
        idNumber: clampString(idNumber, 40),
        destination: clampString(destination, 80) || 'Accueil principal',
        badgeNumber: clampString(badgeNumber, 20),
        status: 'present',
        entryAt: serverTimestamp(),
        exitAt: null,
        durationMinutes: null,
        recordedByUid: firebaseUser.uid,
        recordedByName: actorName,
        exitByUid: null,
        notes: clampString(notes, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'guerite',
        entityId: ref.id,
        entityLabel: cleanName,
        details: `Entrée enregistrée à la guérite (${VISITOR_TYPE_LABELS[visitorType]} · ${destination}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      resetForm();
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/gateEntries`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async (entry: GateEntry) => {
    if (!firebaseUser || !clinicId || !canWriteGate) return;
    if (entry.status !== 'present') return;

    setExitingId(entry.id);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Agent guérite',
      100,
    );
    const computedDuration = getElapsedMinutes(entry.entryAt, Date.now());

    try {
      await updateDoc(doc(db, 'clinics', clinicId, 'gateEntries', entry.id), {
        status: 'sorti',
        exitAt: serverTimestamp(),
        durationMinutes: computedDuration,
        exitByUid: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'guerite',
        entityId: entry.id,
        entityLabel: entry.visitorName,
        details: `Sortie enregistrée à la guérite (durée : ${formatDurationMinutes(computedDuration)}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/gateEntries/${entry.id}`,
      );
    } finally {
      setExitingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Contrôle de la guérite
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Entrées, sorties, durée de présence et personnes actuellement dans l’enceinte.
            Aucun accès aux dossiers médicaux depuis ce poste.
          </p>
        </div>

        {canWriteGate && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Enregistrer une entrée</span>
          </button>
        )}
      </div>

      {/* Bandeau KPI avec codes couleur de flux hospitalier */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DDE7EA] overflow-hidden">
        <div className="p-4 sm:p-5 border-t-2 border-t-emerald-600">
          <p className="text-xs font-medium text-slate-500">Personnes présentes</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums font-mono">
            {stats.presentCount}
          </p>
        </div>
        <div className="p-4 sm:p-5 border-l border-[#DDE7EA] lg:border-l-0 border-t-2 border-t-sky-600">
          <p className="text-xs font-medium text-slate-500">Sorties enregistrées</p>
          <p className="mt-1 text-2xl font-bold text-sky-800 tabular-nums font-mono">
            {stats.exitedCount}
          </p>
        </div>
        <div className="p-4 sm:p-5 border-t-2 border-t-[#0B2239]">
          <p className="text-xs font-medium text-slate-500">Total passages</p>
          <p className="mt-1 text-2xl font-bold text-[#0B2239] tabular-nums font-mono">
            {stats.totalCount}
          </p>
        </div>
        <div className="p-4 sm:p-5 border-l border-[#DDE7EA] lg:border-l-0 border-t-2 border-t-teal-700">
          <p className="text-xs font-medium text-slate-500">Durée moyenne</p>
          <p className="mt-1 text-2xl font-bold text-teal-800 tabular-nums font-mono">
            {formatDurationMinutes(stats.avgDuration)}
          </p>
        </div>
      </div>

      {/* Barre de filtrage et recherche */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          {(
            [
              { key: 'present', label: `Présents (${stats.presentCount})` },
              { key: 'sorti', label: `Sortis (${stats.exitedCount})` },
              { key: 'tous', label: `Tous (${stats.totalCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.key
                  ? 'bg-white text-[#0B2239] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher nom, badge, service…"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE7EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>
      </div>

      {/* Liste / Tableau */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">Aucun passage correspondant</p>
            <p className="mt-1 text-xs text-slate-500">
              {filter === 'present'
                ? 'Aucune personne n’est actuellement enregistrée comme présente.'
                : 'Modifiez vos filtres ou enregistrez une nouvelle entrée.'}
            </p>
          </div>
        ) : (
          <>
            {/* Vue Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Visiteur</th>
                    <th className="py-3 px-4">Destination</th>
                    <th className="py-3 px-4">Badge / Pièce</th>
                    <th className="py-3 px-4">Entrée</th>
                    <th className="py-3 px-4">Sortie</th>
                    <th className="py-3 px-4 text-right">Durée</th>
                    <th className="py-3 px-4 text-right">Statut / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredEntries.map((entry) => {
                    const liveMinutes =
                      entry.status === 'present'
                        ? getElapsedMinutes(entry.entryAt, nowMs)
                        : entry.durationMinutes;

                    return (
                      <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{entry.visitorName}</div>
                          <div className="text-xs text-slate-500">
                            {VISITOR_TYPE_LABELS[entry.visitorType]}
                            {entry.phone ? ` · ${entry.phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{entry.destination}</td>
                        <td className="py-3 px-4 text-xs text-slate-600 font-mono tabular-nums">
                          {entry.badgeNumber || '—'}
                          {entry.idNumber ? ` · ${entry.idNumber}` : ''}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          {formatTimestampTime(entry.entryAt)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                          {entry.status === 'sorti' ? formatTimestampTime(entry.exitAt) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatDurationMinutes(liveMinutes)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintablePayload({ type: 'guerite', entry })}
                              title="Aperçu / Imprimer billet guérite"
                              className="px-2.5 py-1.5 text-xs font-medium text-[#0B2239] bg-white hover:bg-slate-50 border border-[#DDE7EA] rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Billet</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const payload: PrintableDocumentPayload = { type: 'guerite', entry };
                                triggerDirectPdfDownload(payload, clinicMeta);
                                logGateExportAudit('pdf', entry);
                              }}
                              title="Télécharger billet guérite en PDF"
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                            {entry.status === 'present' ? (
                              canWriteGate ? (
                                <button
                                  type="button"
                                  onClick={() => void handleCheckOut(entry)}
                                  disabled={exitingId === entry.id}
                                  className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  <LogOut className="w-3.5 h-3.5" />
                                  <span>
                                    {exitingId === entry.id ? 'Sortie…' : 'Enregistrer sortie'}
                                  </span>
                                </button>
                              ) : (
                                <span className="text-xs font-medium text-emerald-700 pl-1">
                                  Présent
                                </span>
                              )
                            ) : (
                              <span className="text-xs text-slate-500 pl-1">Sorti</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Vue Mobile */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredEntries.map((entry) => {
                const liveMinutes =
                  entry.status === 'present'
                    ? getElapsedMinutes(entry.entryAt, nowMs)
                    : entry.durationMinutes;

                return (
                  <div key={entry.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{entry.visitorName}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {VISITOR_TYPE_LABELS[entry.visitorType]} · {entry.destination}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          entry.status === 'present' ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {entry.status === 'present' ? 'Présent' : 'Sorti'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-600 font-mono tabular-nums">
                      <span>
                        Entrée {formatTimestampTime(entry.entryAt)}
                        {entry.status === 'sorti'
                          ? ` → ${formatTimestampTime(entry.exitAt)}`
                          : ''}
                      </span>
                      <span className="font-semibold text-slate-900">
                        Durée : {formatDurationMinutes(liveMinutes)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPrintablePayload({ type: 'guerite', entry })}
                        className="flex-1 min-h-[40px] px-3 py-2 text-xs font-medium text-[#0B2239] bg-white hover:bg-slate-50 border border-[#DDE7EA] rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimer billet</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const payload: PrintableDocumentPayload = { type: 'guerite', entry };
                          triggerDirectPdfDownload(payload, clinicMeta);
                          logGateExportAudit('pdf', entry);
                        }}
                        className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>

                    {entry.status === 'present' && canWriteGate && (
                      <button
                        type="button"
                        onClick={() => void handleCheckOut(entry)}
                        disabled={exitingId === entry.id}
                        className="w-full min-h-[44px] px-4 py-2 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>
                          {exitingId === entry.id ? 'Validation…' : 'Enregistrer la sortie'}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modale d'entrée à la guérite */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white">
              <div className="flex items-center gap-2.5">
                <LogIn className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Nouvelle entrée à la guérite
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateEntry(e)} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                  placeholder="Ex. : Chancel Mabiala"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catégorie *
                  </label>
                  <select
                    value={visitorType}
                    onChange={(e) => setVisitorType(e.target.value as VisitorType)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  >
                    {Object.entries(VISITOR_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Orientation / Service *
                  </label>
                  <select
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  >
                    {DESTINATIONS.map((dest) => (
                      <option key={dest} value={dest}>
                        {dest}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Téléphone
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+242 06…"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    N° Pièce ID
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    placeholder="CNI / Passeport"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    N° Badge guérite
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={badgeNumber}
                    onChange={(e) => setBadgeNumber(e.target.value)}
                    placeholder="G-018"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observations non médicales
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex. : Véhicule garé, livraison matériel…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Enregistrement…' : 'Valider l’entrée'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <PrintableDocumentModal
        payload={printablePayload}
        clinicMeta={clinicMeta}
        onClose={() => setPrintablePayload(null)}
        onAfterExport={(actionType, p) => {
          if (p.type === 'guerite') {
            logGateExportAudit(actionType, p.entry);
          }
        }}
      />
    </div>
  );
}
