import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Search } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatTimestampDateTime } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import { AuditAction, AuditLog, ROLE_LABELS } from '../types/clinic';

type ActionFilter = 'tous' | AuditAction;

const ACTION_LABELS: Record<AuditAction, string> = {
  creation: 'Création',
  modification: 'Modification',
  consultation: 'Consultation',
};

const ENTITY_LABELS: Record<AuditLog['entityType'], string> = {
  patient: 'Dossier patient',
  dossier_medical: 'Dossier médical',
  consultation_medicale: 'Consultation médicale',
  operation_medicale: 'Opération clinique',
  medecin: 'Médecin',
  guerite: 'Guérite',
  utilisateur: 'Rôle utilisateur',
  parametre: 'Paramètres',
  devis: 'Devis',
  facture: 'Facture',
  ordonnance: 'Ordonnance',
  rendez_vous: 'Rendez-vous',
  laboratoire: 'Laboratoire & Examens',
  pharmacie: 'Pharmacie & Stock',
  hospitalisation: 'Hospitalisation & Lits',
  caisse: 'Caisse & Encaissements',
};

export function AuditLogModule() {
  const { firebaseUser, clinicId, effectiveRole } = useAuth();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ActionFilter>('tous');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!firebaseUser || !clinicId || (effectiveRole !== 'admin' && effectiveRole !== 'directeur_general')) return;
    const path = `clinics/${clinicId}/auditLogs`;
    const q = query(
      collection(db, 'clinics', clinicId, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: AuditLog[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            action: data.action,
            entityType: data.entityType,
            entityId: data.entityId,
            entityLabel: data.entityLabel,
            details: data.details,
            actorUid: data.actorUid,
            actorName: data.actorName,
            actorRole: data.actorRole,
            createdAt: data.createdAt ?? null,
          };
        });
        setLogs(list);
        setLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [firebaseUser, clinicId, effectiveRole]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (filter !== 'tous' && l.action !== filter) return false;
      if (!q) return true;
      return (
        l.entityLabel.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        ROLE_LABELS[l.actorRole].toLowerCase().includes(q)
      );
    });
  }, [logs, filter, search]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
          Journal d’audit des dossiers
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Historique immuable en lecture seule des créations, modifications et consultations de
          dossiers pour votre établissement.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
          {(
            [
              { key: 'tous', label: 'Tous' },
              { key: 'creation', label: 'Créations' },
              { key: 'modification', label: 'Modifications' },
              { key: 'consultation', label: 'Consultations' },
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
            placeholder="Filtrer acteur, patient, action…"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE7EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>
      </div>

      <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">Aucune trace correspondante</p>
            <p className="mt-1 text-xs text-slate-500">
              Les actions sur les dossiers apparaîtront ici en temps réel.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Horodatage</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Objet</th>
                    <th className="py-3 px-4">Détails</th>
                    <th className="py-3 px-4">Auteur</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {formatTimestampDateTime(log.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            log.action === 'creation'
                              ? 'text-emerald-700'
                              : log.action === 'modification'
                                ? 'text-amber-700'
                                : 'text-teal-700'
                          }
                        >
                          {ACTION_LABELS[log.action]}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{log.entityLabel}</div>
                        <div className="text-xs text-slate-500">
                          {ENTITY_LABELS[log.entityType]}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-md">
                        {log.details}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-slate-900">{log.actorName}</div>
                        <div className="text-xs text-slate-500">{ROLE_LABELS[log.actorRole]}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {filteredLogs.map((log) => (
                <div key={log.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        log.action === 'creation'
                          ? 'text-emerald-700'
                          : log.action === 'modification'
                            ? 'text-amber-700'
                            : 'text-teal-700'
                      }`}
                    >
                      {ACTION_LABELS[log.action]} · {ENTITY_LABELS[log.entityType]}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {formatTimestampDateTime(log.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{log.entityLabel}</p>
                  <p className="text-xs text-slate-600">{log.details}</p>
                  <p className="text-xs text-slate-500">
                    Par {log.actorName} · {ROLE_LABELS[log.actorRole]}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
