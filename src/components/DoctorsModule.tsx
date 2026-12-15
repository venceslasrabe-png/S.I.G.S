import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { ChevronRight, Plus, Stethoscope, Users, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatFcfa } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  AVAILABILITY_LABELS,
  Doctor,
  DoctorAvailability,
  Patient,
} from '../types/clinic';

interface DoctorsModuleProps {
  doctors: Doctor[];
  patients: Patient[];
  loading: boolean;
  onSelectPatient: (patient: Patient) => void;
}

export function DoctorsModule({
  doctors,
  patients,
  loading,
  onSelectPatient,
}: DoctorsModuleProps) {
  const { firebaseUser, userAccount, clinicId, effectiveRole } = useAuth();
  const [selectedDoctorId, setSelectedDoctorId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState<Doctor | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [consultationFeeFcfa, setConsultationFeeFcfa] = useState('10000');
  const [availability, setAvailability] = useState<DoctorAvailability>('disponible');

  const isAdmin = effectiveRole === 'admin';

  const patientsByDoctor = useMemo(() => {
    const map = new Map<string, Patient[]>();
    for (const p of patients) {
      const list = map.get(p.primaryDoctorId) ?? [];
      list.push(p);
      map.set(p.primaryDoctorId, list);
    }
    return map;
  }, [patients]);

  const activeDoctor = useMemo(() => {
    if (selectedDoctorId) {
      return doctors.find((d) => d.id === selectedDoctorId) ?? doctors[0] ?? null;
    }
    if (userAccount?.linkedDoctorId) {
      return doctors.find((d) => d.id === userAccount.linkedDoctorId) ?? doctors[0] ?? null;
    }
    return doctors[0] ?? null;
  }, [doctors, selectedDoctorId, userAccount]);

  const activeDoctorPatients = useMemo(() => {
    if (!activeDoctor) return [];
    return patientsByDoctor.get(activeDoctor.id) ?? [];
  }, [activeDoctor, patientsByDoctor]);

  const openCreateModal = () => {
    setEditingDoctor(null);
    setFullName('');
    setSpecialty('Médecine générale');
    setRegistrationNumber('');
    setPhone('');
    setConsultationFeeFcfa('10000');
    setAvailability('disponible');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (doctor: Doctor) => {
    setEditingDoctor(doctor);
    setFullName(doctor.fullName);
    setSpecialty(doctor.specialty);
    setRegistrationNumber(doctor.registrationNumber);
    setPhone(doctor.phone);
    setConsultationFeeFcfa(String(doctor.consultationFeeFcfa));
    setAvailability(doctor.availability);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !isAdmin) return;

    const cleanName = clampString(fullName, 100);
    const cleanSpecialty = clampString(specialty, 80);
    const cleanReg = clampString(registrationNumber, 40);
    const fee = Math.max(0, Math.min(2000000, Number(consultationFeeFcfa) || 0));

    if (cleanName.length < 2 || cleanSpecialty.length < 2 || cleanReg.length < 2) {
      setFormError('Veuillez renseigner le nom, la spécialité et le numéro d’ordre.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );

    try {
      if (editingDoctor) {
        await updateDoc(doc(db, 'clinics', clinicId, 'doctors', editingDoctor.id), {
          fullName: cleanName,
          specialty: cleanSpecialty,
          registrationNumber: cleanReg,
          phone: clampString(phone, 30),
          consultationFeeFcfa: fee,
          availability,
          updatedAt: serverTimestamp(),
        });
        await recordAuditLog({
          clinicId,
          action: 'modification',
          entityType: 'medecin',
          entityId: editingDoctor.id,
          entityLabel: cleanName,
          details: `Mise à jour fiche médecin (${cleanSpecialty} · ${formatFcfa(fee)}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      } else {
        const ref = await addDoc(collection(db, 'clinics', clinicId, 'doctors'), {
          fullName: cleanName,
          specialty: cleanSpecialty,
          registrationNumber: cleanReg,
          phone: clampString(phone, 30),
          consultationFeeFcfa: fee,
          availability,
          linkedUserId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'medecin',
          entityId: ref.id,
          entityLabel: cleanName,
          details: `Ajout médecin traitant (${cleanSpecialty} · ${formatFcfa(fee)}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      }
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingDoctor ? OperationType.UPDATE : OperationType.CREATE,
        editingDoctor
          ? `clinics/${clinicId}/doctors/${editingDoctor.id}`
          : `clinics/${clinicId}/doctors`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleOwnAvailability = async (doctor: Doctor, next: DoctorAvailability) => {
    if (!firebaseUser || !clinicId || effectiveRole === 'aucun') return;
    const canEditAvailability =
      isAdmin || (effectiveRole === 'medecin' && doctor.linkedUserId === firebaseUser.uid);
    if (!canEditAvailability) return;

    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Médecin',
      100,
    );

    try {
      await updateDoc(doc(db, 'clinics', clinicId, 'doctors', doctor.id), {
        availability: next,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'medecin',
        entityId: doctor.id,
        entityLabel: doctor.fullName,
        details: `Disponibilité modifiée : ${AVAILABILITY_LABELS[next]}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/doctors/${doctor.id}`,
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Médecins traitants &amp; file active
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Chaque médecin suit plusieurs patients assignés. Sélectionnez un praticien pour
            consulter ses patients suivis et ses tarifs en FCFA.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un médecin</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-64 bg-white border border-[#DDE7EA] rounded-xl animate-pulse" />
          <div className="lg:col-span-7 h-64 bg-white border border-[#DDE7EA] rounded-xl animate-pulse" />
        </div>
      ) : doctors.length === 0 ? (
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-[#0B2239]">Aucun médecin enregistré</p>
          <p className="mt-1 text-xs text-slate-500">
            L’administrateur peut ajouter des médecins ou charger les données fictives depuis
            l’onglet Utilisateurs &amp; Rôles.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Liste des médecins */}
          <div className="lg:col-span-5 bg-white border border-[#DDE7EA] rounded-xl divide-y divide-slate-100 overflow-hidden">
            <div className="px-4 py-3 bg-[#F3F7F8] border-b border-[#DDE7EA] flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0B2239]">
                Praticiens ({doctors.length})
              </span>
              <span className="text-xs text-slate-500">Patients suivis</span>
            </div>

            {doctors.map((doctor) => {
              const followed = patientsByDoctor.get(doctor.id) ?? [];
              const isSelected = activeDoctor?.id === doctor.id;
              return (
                <button
                  key={doctor.id}
                  type="button"
                  onClick={() => setSelectedDoctorId(doctor.id)}
                  className={`w-full text-left p-4 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[#0B2239] truncate">
                      {doctor.fullName}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 truncate">
                      {doctor.specialty} ·{' '}
                      <span className="font-mono tabular-nums text-amber-800 font-medium">
                        {formatFcfa(doctor.consultationFeeFcfa)}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      <span
                        className={
                          doctor.availability === 'disponible'
                            ? 'text-emerald-700 font-semibold'
                            : doctor.availability === 'en_consultation'
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-500'
                        }
                      >
                        {AVAILABILITY_LABELS[doctor.availability]}
                      </span>
                      {' · '}
                      <span className="font-mono">{doctor.registrationNumber}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-bold text-teal-800">
                      {followed.length}
                    </span>
                    <ChevronRight
                      className={`w-4 h-4 ${
                        isSelected ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Détail du médecin sélectionné et ses patients suivis */}
          {activeDoctor && (
            <div className="lg:col-span-7 bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
              <div className="p-5 border-b border-[#DDE7EA] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-teal-800 font-semibold">
                    <Stethoscope className="w-4 h-4" />
                    <span>{activeDoctor.specialty}</span>
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-[#0B2239]">
                    {activeDoctor.fullName}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Ordre : <span className="font-mono">{activeDoctor.registrationNumber}</span>
                    {activeDoctor.phone ? ` · Tél : ${activeDoctor.phone}` : ''}
                    {' · '}Tarif consultation :{' '}
                    <span className="font-mono tabular-nums font-semibold text-amber-800">
                      {formatFcfa(activeDoctor.consultationFeeFcfa)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(isAdmin ||
                    (effectiveRole === 'medecin' &&
                      activeDoctor.linkedUserId === firebaseUser?.uid)) && (
                    <select
                      aria-label="Disponibilité du médecin"
                      value={activeDoctor.availability}
                      onChange={(e) =>
                        void handleToggleOwnAvailability(
                          activeDoctor,
                          e.target.value as DoctorAvailability,
                        )
                      }
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 cursor-pointer"
                    >
                      {Object.entries(AVAILABILITY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => openEditModal(activeDoctor)}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      Modifier fiche
                    </button>
                  )}
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  Patients suivis par ce médecin ({activeDoctorPatients.length})
                </span>
                <span className="text-xs text-slate-500">Cliquez pour ouvrir le dossier</span>
              </div>

              {activeDoctorPatients.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Aucun patient n’est encore rattaché à {activeDoctor.fullName}.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {activeDoctorPatients.map((patient) => (
                    <button
                      key={patient.id}
                      type="button"
                      onClick={() => onSelectPatient(patient)}
                      className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {patient.fullName}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 truncate">
                          <span className="font-mono">{patient.patientCode}</span>
                          {' · '}
                          {patient.insuranceProvider || 'Sans assurance'} (
                          <span className="font-mono tabular-nums">{patient.coverageRate} %</span>)
                          {patient.allergies.length > 0 && (
                            <span className="text-red-700">
                              {' · '}Allergies : {patient.allergies.join(', ')}
                            </span>
                          )}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modale création / modification médecin */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {editingDoctor ? 'Modifier la fiche médecin' : 'Nouveau médecin traitant'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveDoctor(e)} className="p-5 space-y-4">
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
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Serge Moukouyou"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Spécialité *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    placeholder="Médecine générale"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    N° Ordre des médecins *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="ONMC-CG-2026"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Téléphone professionnel
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+242 06…"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tarif consultation (FCFA) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2000000}
                    step={500}
                    required
                    value={consultationFeeFcfa}
                    onChange={(e) => setConsultationFeeFcfa(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                </div>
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
                  {submitting ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
