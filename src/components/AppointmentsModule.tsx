import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CalendarClock, Plus, Search, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatDateFr } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  Appointment,
  AppointmentStatus,
  AppointmentVisitType,
  Doctor,
  Patient,
} from '../types/clinic';

interface AppointmentsModuleProps {
  appointments: Appointment[];
  patients: Patient[];
  doctors: Doctor[];
  loading: boolean;
}

type StatusFilter = 'tous' | AppointmentStatus;

export function AppointmentsModule({
  appointments,
  patients,
  doctors,
  loading,
}: AppointmentsModuleProps) {
  const { firebaseUser, userAccount, clinicId, effectiveRole } = useAuth();
  const canEdit =
    effectiveRole === 'admin' ||
    effectiveRole === 'accueil' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier';

  const todayIso = new Date().toISOString().slice(0, 10);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('tous');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [appointmentDate, setAppointmentDate] = useState(todayIso);
  const [appointmentTime, setAppointmentTime] = useState('09:00');
  const [visitType, setVisitType] = useState<AppointmentVisitType>('consultation');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments.filter((a) => {
      if (statusFilter !== 'tous' && a.status !== statusFilter) return false;
      if (dateFilter && a.appointmentDate !== dateFilter) return false;
      if (!q) return true;
      return (
        a.patientName.toLowerCase().includes(q) ||
        a.patientCode.toLowerCase().includes(q) ||
        a.doctorName.toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q)
      );
    });
  }, [appointments, statusFilter, dateFilter, search]);

  const counts = useMemo(() => {
    const todayCount = appointments.filter(
      (a) => a.appointmentDate === todayIso && a.status !== 'annule',
    ).length;
    const inRoomCount = appointments.filter((a) => a.status === 'en_salle').length;
    const confirmedCount = appointments.filter((a) => a.status === 'confirme').length;
    return { todayCount, inRoomCount, confirmedCount };
  }, [appointments, todayIso]);

  const openCreateModal = () => {
    setFormError(null);
    setPatientId(patients[0]?.id ?? '');
    setDoctorId(patients[0]?.primaryDoctorId || doctors[0]?.id || '');
    setAppointmentDate(todayIso);
    setAppointmentTime('09:00');
    setVisitType('consultation');
    setReason('');
    setNotes('');
    setShowCreateModal(true);
  };

  const handlePatientChange = (nextId: string) => {
    setPatientId(nextId);
    const pat = patients.find((p) => p.id === nextId);
    if (pat?.primaryDoctorId) {
      setDoctorId(pat.primaryDoctorId);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canEdit) return;
    const pat = patients.find((p) => p.id === patientId);
    const docItem = doctors.find((d) => d.id === doctorId);
    if (!pat || !docItem) {
      setFormError('Sélectionnez un patient et un médecin valides.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate) || !/^\d{2}:\d{2}$/.test(appointmentTime)) {
      setFormError('Date ou heure invalide.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      const ref = await addDoc(collection(db, 'clinics', clinicId, 'appointments'), {
        patientId: pat.id,
        patientCode: clampString(pat.patientCode, 32),
        patientName: clampString(pat.fullName, 160),
        doctorId: docItem.id,
        doctorName: clampString(docItem.fullName, 120),
        appointmentDate,
        appointmentTime,
        visitType,
        reason: clampString(reason, 200),
        status: 'planifie' as AppointmentStatus,
        notes: clampString(notes, 300),
        createdByUid: firebaseUser.uid,
        createdByName: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'rendez_vous',
        entityId: ref.id,
        entityLabel: `${pat.fullName} · ${appointmentDate} ${appointmentTime}`,
        details: `Rendez-vous ${APPOINTMENT_TYPE_LABELS[visitType]} avec ${docItem.fullName}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });

      setShowCreateModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/appointments`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (appt: Appointment, nextStatus: AppointmentStatus) => {
    if (!firebaseUser || !clinicId || !canEdit || appt.status === nextStatus) return;
    setUpdatingId(appt.id);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    try {
      await updateDoc(doc(db, 'clinics', clinicId, 'appointments', appt.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'rendez_vous',
        entityId: appt.id,
        entityLabel: `${appt.patientName} · ${appt.appointmentDate} ${appt.appointmentTime}`,
        details: `Statut rendez-vous mis à jour : ${APPOINTMENT_STATUS_LABELS[nextStatus]}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/appointments/${appt.id}`,
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Rendez-vous &amp; File d’attente
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Planification des consultations, contrôles et suivi d’arrivée en salle d’attente.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={patients.length === 0 || doctors.length === 0}
            onClick={openCreateModal}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Planifier un rendez-vous</span>
          </button>
        )}
      </div>

      {/* Compteurs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Aujourd’hui ({formatDateFr(todayIso)})</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
            {counts.todayCount}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">En salle d’attente</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-800">
            {counts.inRoomCount}
          </p>
        </div>
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Confirmés à venir</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-sky-800">
            {counts.confirmedCount}
          </p>
        </div>
      </div>

      {/* Filtres */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher patient, code, médecin ou motif…"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Filtrer par date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Toutes dates
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full overflow-x-auto">
            {(
              [
                { id: 'tous', label: 'Tous' },
                { id: 'planifie', label: 'Planifiés' },
                { id: 'confirme', label: 'Confirmés' },
                { id: 'en_salle', label: 'En salle' },
                { id: 'termine', label: 'Terminés' },
              ] as Array<{ id: StatusFilter; label: string }>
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
      </div>

      {/* Tableau des rendez-vous */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <CalendarClock className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              Aucun rendez-vous trouvé pour ces critères.
            </p>
            {canEdit && patients.length > 0 && doctors.length > 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Planifier le premier rendez-vous
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Cartes Mobiles */}
            <div className="md:hidden divide-y divide-slate-100">
              {filtered.map((a) => (
                <div key={a.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0B2239] truncate">{a.patientName}</p>
                      <p className="font-mono text-xs text-slate-500">{a.patientCode}</p>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums text-xs">
                      <p className="font-semibold text-[#0B2239]">
                        {formatDateFr(a.appointmentDate)}
                      </p>
                      <p className="font-semibold text-teal-800">{a.appointmentTime}</p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <p>
                      <span className="text-slate-500">Médecin :</span>{' '}
                      <span className="font-medium text-slate-800">{a.doctorName}</span>
                    </p>
                    <p>
                      <span className="text-slate-500">Type :</span>{' '}
                      <span className="font-medium text-slate-800">
                        {APPOINTMENT_TYPE_LABELS[a.visitType]}
                      </span>
                      {a.reason ? ` — ${a.reason}` : ''}
                    </p>
                  </div>

                  {canEdit ? (
                    <select
                      aria-label={`Statut du rendez-vous de ${a.patientName}`}
                      disabled={updatingId === a.id}
                      value={a.status}
                      onChange={(e) =>
                        void handleStatusChange(a, e.target.value as AppointmentStatus)
                      }
                      className="w-full min-h-[44px] px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
                    >
                      {(Object.keys(APPOINTMENT_STATUS_LABELS) as AppointmentStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {APPOINTMENT_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs font-semibold text-teal-800">
                      {APPOINTMENT_STATUS_LABELS[a.status]}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {/* Tableau Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F9FCFC] border-b border-[#DDE7EA] text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Date &amp; Heure</th>
                    <th className="py-3 px-4 font-semibold">Patient</th>
                    <th className="py-3 px-4 font-semibold">Médecin</th>
                    <th className="py-3 px-4 font-semibold">Type &amp; Motif</th>
                    <th className="py-3 px-4 font-semibold">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-[#0B2239]">
                        <span className="font-semibold">{formatDateFr(a.appointmentDate)}</span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span className="text-teal-800 font-semibold">{a.appointmentTime}</span>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0B2239]">{a.patientName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{a.patientCode}</p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{a.doctorName}</td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-800">
                          {APPOINTMENT_TYPE_LABELS[a.visitType]}
                        </p>
                        {a.reason && <p className="text-slate-500 truncate max-w-xs">{a.reason}</p>}
                      </td>
                      <td className="py-3 px-4">
                        {canEdit ? (
                          <select
                            aria-label={`Statut du rendez-vous de ${a.patientName}`}
                            disabled={updatingId === a.id}
                            value={a.status}
                            onChange={(e) =>
                              void handleStatusChange(a, e.target.value as AppointmentStatus)
                            }
                            className="min-h-[36px] px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg bg-white"
                          >
                            {(Object.keys(APPOINTMENT_STATUS_LABELS) as AppointmentStatus[]).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {APPOINTMENT_STATUS_LABELS[st]}
                                </option>
                              ),
                            )}
                          </select>
                        ) : (
                          <span className="font-medium text-slate-700">
                            {APPOINTMENT_STATUS_LABELS[a.status]}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modal de création */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Planifier un rendez-vous"
        >
          <div className="bg-white border border-[#DDE7EA] rounded-t-2xl sm:rounded-xl max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[#0B2239]">Nouveau rendez-vous</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreate(e)} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Patient *</label>
                <select
                  required
                  value={patientId}
                  onChange={(e) => handlePatientChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.patientCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Médecin *</label>
                <select
                  required
                  value={doctorId}
                  onChange={(e) => setDoctorId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName} — {d.specialty}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={appointmentDate}
                    onChange={(e) => setAppointmentDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Heure *</label>
                  <input
                    type="time"
                    required
                    value={appointmentTime}
                    onChange={(e) => setAppointmentTime(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type *</label>
                  <select
                    value={visitType}
                    onChange={(e) => setVisitType(e.target.value as AppointmentVisitType)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(APPOINTMENT_TYPE_LABELS) as AppointmentVisitType[]).map((t) => (
                      <option key={t} value={t}>
                        {APPOINTMENT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motif</label>
                <input
                  type="text"
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ex. : Contrôle tensionnel, fièvre, prélèvement sanguin…"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes accueil
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Consignes éventuelles (à jeun, carnet de santé…)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Enregistrement…' : 'Enregistrer le rendez-vous'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
