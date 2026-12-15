import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Activity,
  AlertCircle,
  ArrowDownUp,
  ClipboardCheck,
  ClipboardPlus,
  Download,
  FileHeart,
  Lock,
  LogOut,
  Pencil,
  Pill,
  Plus,
  Printer,
  Search,
  Stethoscope,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import {
  clampString,
  computeAge,
  formatDateFr,
  formatDurationMinutes,
  formatFcfa,
  formatTimestampDateTime,
  formatTimestampTime,
} from '../lib/formatters';
import { ParcoursCategory, buildPatientParcours } from '../lib/patientParcours';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  AuditEntityType,
  BloodGroup,
  Devis,
  Doctor,
  Facture,
  GateEntry,
  MedicalConsultation,
  MedicalOperation,
  MedicalOperationStage,
  MedicalOperationStatus,
  OPERATION_STAGE_LABELS,
  OPERATION_STATUS_LABELS,
  Ordonnance,
  PAYMENT_STATUS_LABELS,
  Patient,
  PatientMedical,
  VitalSigns,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';
import { buildPdfClinicMeta } from '../lib/pdfExport';

type MedicalSubView =
  | 'parcours_soins'
  | 'synthese'
  | 'consultations'
  | 'ordonnances'
  | 'facturation';

type TimelineFilter = 'tous' | ParcoursCategory;

interface MedicalRecordModuleProps {
  patients: Patient[];
  doctors: Doctor[];
  consultationsList: MedicalConsultation[];
  operationsList: MedicalOperation[];
  gateEntriesList: GateEntry[];
  ordonnancesList: Ordonnance[];
  devisList: Devis[];
  facturesList: Facture[];
  loading: boolean;
}

const BLOOD_GROUPS: BloodGroup[] = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const SERVICE_UNITS = [
  'Accueil / Orientation',
  'Triage / Soins infirmiers',
  'Médecine générale',
  'Pédiatrie',
  'Maternité / Gynécologie',
  'Laboratoire & Explorations',
  'Salle de soins / Pansements',
  'Hospitalisation / Observation',
  'Pharmacie interne',
  'Administration / Sortie',
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowTimeHm(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function MedicalRecordModule({
  patients,
  doctors,
  consultationsList,
  operationsList,
  gateEntriesList,
  ordonnancesList,
  devisList,
  facturesList,
  loading,
}: MedicalRecordModuleProps) {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole } = useAuth();

  const canWriteMedical =
    effectiveRole === 'admin' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier';

  const canAccessMedical =
    canWriteMedical || effectiveRole === 'directeur_general';

  const [search, setSearch] = useState('');
  const [doctorFilter, setDoctorFilter] = useState<string>('tous');
  const [onlyMyPatients, setOnlyMyPatients] = useState(false);

  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [subView, setSubView] = useState<MedicalSubView>('parcours_soins');
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('tous');
  const [timelineAscending, setTimelineAscending] = useState(true);

  const [medicalRecord, setMedicalRecord] = useState<PatientMedical | null>(null);
  const [loadingMedical, setLoadingMedical] = useState(false);

  // Édition synthèse clinique
  const [editingSynthese, setEditingSynthese] = useState(false);
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [currentDiagnosis, setCurrentDiagnosis] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [lastConsultationDate, setLastConsultationDate] = useState(todayIso);
  const [savingSynthese, setSavingSynthese] = useState(false);

  // Modale consultation clinique structurée
  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [editingConsult, setEditingConsult] = useState<MedicalConsultation | null>(null);
  const [consultDoctorId, setConsultDoctorId] = useState('');
  const [consultDate, setConsultDate] = useState(todayIso);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [temperatureC, setTemperatureC] = useState('37.0');
  const [bloodPressure, setBloodPressure] = useState('120/80');
  const [heartRateBpm, setHeartRateBpm] = useState('76');
  const [weightKg, setWeightKg] = useState('70');
  const [heightCm, setHeightCm] = useState('172');
  const [spo2Percent, setSpo2Percent] = useState('98');
  const [clinicalExam, setClinicalExam] = useState('');
  const [consultDiagnosis, setConsultDiagnosis] = useState('');
  const [examsRequested, setExamsRequested] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [nextAppointmentDate, setNextAppointmentDate] = useState('');
  const [consultError, setConsultError] = useState<string | null>(null);
  const [savingConsult, setSavingConsult] = useState(false);

  // Modale Opération / Acte clinique (de l'entrée à la sortie)
  const [opModalOpen, setOpModalOpen] = useState(false);
  const [editingOp, setEditingOp] = useState<MedicalOperation | null>(null);
  const [opStage, setOpStage] = useState<MedicalOperationStage>('soins');
  const [opTitle, setOpTitle] = useState('');
  const [opDate, setOpDate] = useState(todayIso);
  const [opTime, setOpTime] = useState(nowTimeHm);
  const [opServiceUnit, setOpServiceUnit] = useState(SERVICE_UNITS[1]);
  const [opPerformerName, setOpPerformerName] = useState('');
  const [opPerformerRole, setOpPerformerRole] = useState<'admin' | 'medecin' | 'infirmier'>('medecin');
  const [opStatus, setOpStatus] = useState<MedicalOperationStatus>('termine');
  const [opDetails, setOpDetails] = useState('');
  const [opOutcome, setOpOutcome] = useState('');
  const [opError, setOpError] = useState<string | null>(null);
  const [savingOp, setSavingOp] = useState(false);

  const [printablePayload, setPrintablePayload] = useState<PrintableDocumentPayload | null>(null);

  const doctorsMap = useMemo(() => {
    const m = new Map<string, Doctor>();
    for (const d of doctors) m.set(d.id, d);
    return m;
  }, [doctors]);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (onlyMyPatients && userAccount?.linkedDoctorId) {
        if (p.primaryDoctorId !== userAccount.linkedDoctorId) return false;
      } else if (doctorFilter !== 'tous' && p.primaryDoctorId !== doctorFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.patientCode.toLowerCase().includes(q) ||
        p.primaryDoctorName.toLowerCase().includes(q) ||
        p.allergies.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [patients, search, doctorFilter, onlyMyPatients, userAccount]);

  useEffect(() => {
    if (!selectedPatientId && filteredPatients.length > 0) {
      setSelectedPatientId(filteredPatients[0].id);
    } else if (
      selectedPatientId &&
      patients.length > 0 &&
      !patients.some((p) => p.id === selectedPatientId)
    ) {
      setSelectedPatientId(filteredPatients[0]?.id ?? '');
    }
  }, [selectedPatientId, filteredPatients, patients]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId],
  );

  const actorName = clampString(
    userAccount?.displayName || firebaseUser?.displayName || 'Praticien',
    100,
  );

  const clinicMeta = useMemo(
    () => buildPdfClinicMeta(clinic, userAccount?.clinicName || 'Centre de Santé'),
    [clinic, userAccount],
  );

  useEffect(() => {
    if (!canAccessMedical || !clinicId || !selectedPatient) {
      setMedicalRecord(null);
      return;
    }

    let cancelled = false;
    setLoadingMedical(true);
    setEditingSynthese(false);
    const path = `clinics/${clinicId}/patientMedical/${selectedPatient.id}`;

    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'clinics', clinicId, 'patientMedical', selectedPatient.id));
        if (cancelled) return;
        if (snap.exists()) {
          const d = snap.data();
          const rec: PatientMedical = {
            id: snap.id,
            patientId: d.patientId,
            bloodGroup: (d.bloodGroup ?? '') as BloodGroup,
            chronicConditions: d.chronicConditions ?? '',
            currentDiagnosis: d.currentDiagnosis ?? '',
            clinicalNotes: d.clinicalNotes ?? '',
            lastConsultationDate: d.lastConsultationDate ?? '',
            updatedByUid: d.updatedByUid,
            updatedByName: d.updatedByName,
            createdAt: d.createdAt ?? null,
            updatedAt: d.updatedAt ?? null,
          };
          setMedicalRecord(rec);
          setBloodGroup(rec.bloodGroup);
          setChronicConditions(rec.chronicConditions);
          setCurrentDiagnosis(rec.currentDiagnosis);
          setClinicalNotes(rec.clinicalNotes);
          setLastConsultationDate(rec.lastConsultationDate || todayIso());
        } else {
          setMedicalRecord(null);
          setBloodGroup('');
          setChronicConditions('');
          setCurrentDiagnosis('');
          setClinicalNotes('');
          setLastConsultationDate(todayIso());
        }
      } catch (error) {
        if (!cancelled) {
          handleFirestoreError(error, OperationType.GET, path);
        }
      } finally {
        if (!cancelled) setLoadingMedical(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canAccessMedical, clinicId, selectedPatient]);

  const handleSelectPatient = (patient: Patient) => {
    setSelectedPatientId(patient.id);
    if (firebaseUser && clinicId && canAccessMedical) {
      void recordAuditLog({
        clinicId,
        action: 'consultation',
        entityType: 'dossier_medical',
        entityId: patient.id,
        entityLabel: `${patient.fullName} (${patient.patientCode})`,
        details: 'Consultation du dossier médical complet (parcours entrée à sortie).',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });
    }
  };

  const patientConsultations = useMemo(
    () =>
      selectedPatient
        ? consultationsList
            .filter((c) => c.patientId === selectedPatient.id)
            .sort((a, b) => b.consultationDate.localeCompare(a.consultationDate))
        : [],
    [consultationsList, selectedPatient],
  );

  const patientOperations = useMemo(
    () =>
      selectedPatient
        ? operationsList
            .filter((op) => op.patientId === selectedPatient.id)
            .sort((a, b) =>
              `${a.operationDate}T${a.operationTime}`.localeCompare(
                `${b.operationDate}T${b.operationTime}`,
              ),
            )
        : [],
    [operationsList, selectedPatient],
  );

  const patientOrdonnances = useMemo(
    () =>
      selectedPatient
        ? ordonnancesList
            .filter((o) => o.patientId === selectedPatient.id)
            .sort((a, b) => b.prescribedDate.localeCompare(a.prescribedDate))
        : [],
    [ordonnancesList, selectedPatient],
  );

  const patientDevis = useMemo(
    () => (selectedPatient ? devisList.filter((d) => d.patientId === selectedPatient.id) : []),
    [devisList, selectedPatient],
  );

  const patientFactures = useMemo(
    () => (selectedPatient ? facturesList.filter((f) => f.patientId === selectedPatient.id) : []),
    [facturesList, selectedPatient],
  );

  const parcours = useMemo(() => {
    if (!selectedPatient) {
      return {
        events: [],
        matchedGateEntries: [],
        latestGateEntry: null,
        latestDischargeOp: null,
      };
    }
    return buildPatientParcours({
      patient: selectedPatient,
      gateEntries: gateEntriesList,
      operations: patientOperations,
      consultations: patientConsultations,
      ordonnances: patientOrdonnances,
      devis: patientDevis,
      factures: patientFactures,
    });
  }, [
    selectedPatient,
    gateEntriesList,
    patientOperations,
    patientConsultations,
    patientOrdonnances,
    patientDevis,
    patientFactures,
  ]);

  const displayedParcoursEvents = useMemo(() => {
    const filtered =
      timelineFilter === 'tous'
        ? parcours.events
        : parcours.events.filter((ev) => ev.category === timelineFilter);
    return timelineAscending ? filtered : [...filtered].reverse();
  }, [parcours.events, timelineFilter, timelineAscending]);

  const latestVitals = patientConsultations[0]?.vitals ?? null;
  const primaryDoctor = selectedPatient
    ? doctorsMap.get(selectedPatient.primaryDoctorId)
    : undefined;

  const buildFullMedicalPayload = (): PrintableDocumentPayload | null => {
    if (!selectedPatient) return null;
    return {
      type: 'medical',
      patient: selectedPatient,
      medical: medicalRecord,
      doctor: primaryDoctor,
      actorName,
      consultations: patientConsultations,
      operations: patientOperations,
      gateEntries: parcours.matchedGateEntries,
      ordonnances: patientOrdonnances,
      devis: patientDevis,
      factures: patientFactures,
    };
  };

  const logExportAudit = (actionType: 'pdf' | 'print', payload: PrintableDocumentPayload) => {
    if (!firebaseUser || !clinicId || !canAccessMedical) return;
    let entityType: AuditEntityType = 'dossier_medical';
    let entityId = '';
    let entityLabel = '';
    let docTitle = '';

    if (payload.type === 'medical') {
      entityType = 'dossier_medical';
      entityId = payload.patient.id;
      entityLabel = `${payload.patient.fullName} (${payload.patient.patientCode})`;
      docTitle = 'Dossier médical complet (entrée à sortie)';
    } else if (payload.type === 'ordonnance') {
      entityType = 'ordonnance';
      entityId = payload.ordonnance.id;
      entityLabel = `${payload.ordonnance.prescriptionNumber} · ${payload.ordonnance.patientName}`;
      docTitle = 'Ordonnance médicale';
    } else if (payload.type === 'consultation') {
      entityType = 'consultation_medicale';
      entityId = payload.consultation.id;
      entityLabel = `${payload.consultation.patientName} (${payload.consultation.patientCode})`;
      docTitle = `Compte-rendu consultation (${formatDateFr(payload.consultation.consultationDate)})`;
    } else {
      return;
    }

    void recordAuditLog({
      clinicId,
      action: 'consultation',
      entityType,
      entityId,
      entityLabel,
      details:
        actionType === 'pdf'
          ? `Téléchargement PDF : ${docTitle}.`
          : `Impression : ${docTitle}.`,
      actorUid: firebaseUser.uid,
      actorName,
      actorRole: effectiveRole as ActiveRole,
    });
  };

  const handleSaveSynthese = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteMedical || !selectedPatient) return;

    setSavingSynthese(true);
    const medRef = doc(db, 'clinics', clinicId, 'patientMedical', selectedPatient.id);
    const cleanChronic = clampString(chronicConditions, 500);
    const cleanDiag = clampString(currentDiagnosis, 1000);
    const cleanNotes = clampString(clinicalNotes, 2000);
    const cleanDate = clampString(lastConsultationDate, 20);

    try {
      if (medicalRecord) {
        await updateDoc(medRef, {
          bloodGroup,
          chronicConditions: cleanChronic,
          currentDiagnosis: cleanDiag,
          clinicalNotes: cleanNotes,
          lastConsultationDate: cleanDate,
          updatedByUid: firebaseUser.uid,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(medRef, {
          patientId: selectedPatient.id,
          bloodGroup,
          chronicConditions: cleanChronic,
          currentDiagnosis: cleanDiag,
          clinicalNotes: cleanNotes,
          lastConsultationDate: cleanDate,
          updatedByUid: firebaseUser.uid,
          updatedByName: actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await recordAuditLog({
        clinicId,
        action: medicalRecord ? 'modification' : 'creation',
        entityType: 'dossier_medical',
        entityId: selectedPatient.id,
        entityLabel: `${selectedPatient.fullName} (${selectedPatient.patientCode})`,
        details: 'Mise à jour de la synthèse médicale complète (antécédents, groupe sanguin, diagnostic).',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      setMedicalRecord({
        id: selectedPatient.id,
        patientId: selectedPatient.id,
        bloodGroup,
        chronicConditions: cleanChronic,
        currentDiagnosis: cleanDiag,
        clinicalNotes: cleanNotes,
        lastConsultationDate: cleanDate,
        updatedByUid: firebaseUser.uid,
        updatedByName: actorName,
        createdAt: medicalRecord?.createdAt ?? null,
        updatedAt: null,
      });
      setEditingSynthese(false);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `clinics/${clinicId}/patientMedical/${selectedPatient.id}`,
      );
    } finally {
      setSavingSynthese(false);
    }
  };

  const openCreateConsultation = () => {
    if (!selectedPatient) return;
    const defaultDoc =
      (userAccount?.linkedDoctorId && doctorsMap.get(userAccount.linkedDoctorId)) ||
      doctorsMap.get(selectedPatient.primaryDoctorId) ||
      doctors[0];
    setEditingConsult(null);
    setConsultDoctorId(defaultDoc?.id ?? '');
    setConsultDate(todayIso());
    setChiefComplaint('');
    setTemperatureC('37.0');
    setBloodPressure('120/80');
    setHeartRateBpm('76');
    setWeightKg('70');
    setHeightCm('170');
    setSpo2Percent('98');
    setClinicalExam('');
    setConsultDiagnosis('');
    setExamsRequested('');
    setTreatmentPlan('');
    setNextAppointmentDate('');
    setConsultError(null);
    setConsultModalOpen(true);
  };

  const openEditConsultation = (c: MedicalConsultation) => {
    setEditingConsult(c);
    setConsultDoctorId(c.doctorId);
    setConsultDate(c.consultationDate);
    setChiefComplaint(c.chiefComplaint);
    setTemperatureC(String(c.vitals.temperatureC));
    setBloodPressure(c.vitals.bloodPressure);
    setHeartRateBpm(String(c.vitals.heartRateBpm));
    setWeightKg(String(c.vitals.weightKg));
    setHeightCm(String(c.vitals.heightCm));
    setSpo2Percent(String(c.vitals.spo2Percent));
    setClinicalExam(c.clinicalExam);
    setConsultDiagnosis(c.diagnosis);
    setExamsRequested(c.examsRequested);
    setTreatmentPlan(c.treatmentPlan);
    setNextAppointmentDate(c.nextAppointmentDate);
    setConsultError(null);
    setConsultModalOpen(true);
  };

  const handleSaveConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteMedical || !selectedPatient) return;

    const selectedDoc = doctorsMap.get(consultDoctorId);
    if (!selectedDoc) {
      setConsultError('Sélectionnez le médecin responsable de la consultation.');
      return;
    }
    const cleanComplaint = clampString(chiefComplaint, 300);
    if (cleanComplaint.length < 2) {
      setConsultError('Indiquez le motif de la consultation.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(consultDate)) {
      setConsultError('Format de date invalide (AAAA-MM-JJ).');
      return;
    }

    const vitals: VitalSigns = {
      temperatureC: Math.max(25, Math.min(45, Number(temperatureC) || 37)),
      bloodPressure: clampString(bloodPressure, 20) || '120/80',
      heartRateBpm: Math.max(0, Math.min(300, Math.round(Number(heartRateBpm) || 0))),
      weightKg: Math.max(0, Math.min(500, Number(weightKg) || 0)),
      heightCm: Math.max(0, Math.min(260, Math.round(Number(heightCm) || 0))),
      spo2Percent: Math.max(0, Math.min(100, Math.round(Number(spo2Percent) || 98))),
    };

    const cleanExam = clampString(clinicalExam, 1500);
    const cleanDiag = clampString(consultDiagnosis, 1000);
    const cleanExams = clampString(examsRequested, 1000);
    const cleanPlan = clampString(treatmentPlan, 1500);
    const cleanNext = clampString(nextAppointmentDate, 20);

    setSavingConsult(true);
    setConsultError(null);

    try {
      if (editingConsult) {
        await updateDoc(
          doc(db, 'clinics', clinicId, 'medicalConsultations', editingConsult.id),
          {
            doctorId: selectedDoc.id,
            doctorName: clampString(selectedDoc.fullName, 120),
            consultationDate: consultDate,
            chiefComplaint: cleanComplaint,
            vitals,
            clinicalExam: cleanExam,
            diagnosis: cleanDiag,
            examsRequested: cleanExams,
            treatmentPlan: cleanPlan,
            nextAppointmentDate: cleanNext,
            updatedAt: serverTimestamp(),
          },
        );

        await recordAuditLog({
          clinicId,
          action: 'modification',
          entityType: 'consultation_medicale',
          entityId: editingConsult.id,
          entityLabel: `${selectedPatient.fullName} · ${formatDateFr(consultDate)}`,
          details: `Modification consultation (${cleanComplaint}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      } else {
        const ref = await addDoc(
          collection(db, 'clinics', clinicId, 'medicalConsultations'),
          {
            patientId: selectedPatient.id,
            patientCode: selectedPatient.patientCode,
            patientName: selectedPatient.fullName,
            doctorId: selectedDoc.id,
            doctorName: clampString(selectedDoc.fullName, 120),
            consultationDate: consultDate,
            chiefComplaint: cleanComplaint,
            vitals,
            clinicalExam: cleanExam,
            diagnosis: cleanDiag,
            examsRequested: cleanExams,
            treatmentPlan: cleanPlan,
            nextAppointmentDate: cleanNext,
            recordedByUid: firebaseUser.uid,
            recordedByName: actorName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        );

        if (cleanDiag) {
          const medRef = doc(db, 'clinics', clinicId, 'patientMedical', selectedPatient.id);
          if (medicalRecord) {
            await updateDoc(medRef, {
              currentDiagnosis: cleanDiag,
              lastConsultationDate: consultDate,
              updatedByUid: firebaseUser.uid,
              updatedByName: actorName,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(medRef, {
              patientId: selectedPatient.id,
              bloodGroup: '',
              chronicConditions: '',
              currentDiagnosis: cleanDiag,
              clinicalNotes: cleanPlan,
              lastConsultationDate: consultDate,
              updatedByUid: firebaseUser.uid,
              updatedByName: actorName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setCurrentDiagnosis(cleanDiag);
          setLastConsultationDate(consultDate);
          setMedicalRecord((prev) =>
            prev
              ? {
                  ...prev,
                  currentDiagnosis: cleanDiag,
                  lastConsultationDate: consultDate,
                  updatedByName: actorName,
                }
              : {
                  id: selectedPatient.id,
                  patientId: selectedPatient.id,
                  bloodGroup: '',
                  chronicConditions: '',
                  currentDiagnosis: cleanDiag,
                  clinicalNotes: cleanPlan,
                  lastConsultationDate: consultDate,
                  updatedByUid: firebaseUser.uid,
                  updatedByName: actorName,
                  createdAt: null,
                  updatedAt: null,
                },
          );
        }

        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'consultation_medicale',
          entityId: ref.id,
          entityLabel: `${selectedPatient.fullName} · ${formatDateFr(consultDate)}`,
          details: `Nouvelle consultation enregistrée (${cleanComplaint} · ${selectedDoc.fullName}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      }

      setConsultModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingConsult ? OperationType.UPDATE : OperationType.CREATE,
        `clinics/${clinicId}/medicalConsultations`,
      );
    } finally {
      setSavingConsult(false);
    }
  };

  const openCreateOperation = (presetStage: MedicalOperationStage = 'soins') => {
    if (!selectedPatient) return;
    const roleForOp: 'admin' | 'medecin' | 'infirmier' =
      effectiveRole === 'infirmier' || effectiveRole === 'admin' ? effectiveRole : 'medecin';

    setEditingOp(null);
    setOpStage(presetStage);
    setOpTitle(
      presetStage === 'sortie'
        ? 'Sortie médicale autorisée'
        : presetStage === 'entree'
          ? 'Admission & Ouverture de prise en charge'
          : '',
    );
    setOpDate(todayIso());
    setOpTime(nowTimeHm());
    setOpServiceUnit(
      presetStage === 'sortie'
        ? 'Administration / Sortie'
        : presetStage === 'entree'
          ? 'Accueil / Orientation'
          : SERVICE_UNITS[1],
    );
    setOpPerformerName(actorName);
    setOpPerformerRole(roleForOp);
    setOpStatus('termine');
    setOpDetails('');
    setOpOutcome(presetStage === 'sortie' ? 'État clinique stable — retour domicile' : '');
    setOpError(null);
    setOpModalOpen(true);
  };

  const openEditOperation = (op: MedicalOperation) => {
    setEditingOp(op);
    setOpStage(op.stage);
    setOpTitle(op.title);
    setOpDate(op.operationDate);
    setOpTime(op.operationTime);
    setOpServiceUnit(op.serviceUnit || SERVICE_UNITS[1]);
    setOpPerformerName(op.performerName);
    setOpPerformerRole(op.performerRole);
    setOpStatus(op.status);
    setOpDetails(op.details);
    setOpOutcome(op.outcome);
    setOpError(null);
    setOpModalOpen(true);
  };

  const handleSaveOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteMedical || !selectedPatient) return;

    const cleanTitle = clampString(opTitle, 160);
    if (cleanTitle.length < 2) {
      setOpError('Indiquez l’intitulé de l’opération ou du soin (2 caractères minimum).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(opDate)) {
      setOpError('Date invalide (format AAAA-MM-JJ).');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(opTime)) {
      setOpError('Heure invalide (format HH:MM).');
      return;
    }
    const cleanPerformer = clampString(opPerformerName, 120) || actorName;
    if (cleanPerformer.length < 2) {
      setOpError('Indiquez le nom de l’intervenant.');
      return;
    }

    const cleanUnit = clampString(opServiceUnit, 80);
    const cleanDetails = clampString(opDetails, 1500);
    const cleanOutcome = clampString(opOutcome, 300);

    setSavingOp(true);
    setOpError(null);

    try {
      if (editingOp) {
        await updateDoc(doc(db, 'clinics', clinicId, 'medicalOperations', editingOp.id), {
          stage: opStage,
          title: cleanTitle,
          operationDate: opDate,
          operationTime: opTime,
          serviceUnit: cleanUnit,
          performerName: cleanPerformer,
          performerRole: opPerformerRole,
          details: cleanDetails,
          outcome: cleanOutcome,
          status: opStatus,
          updatedAt: serverTimestamp(),
        });

        await recordAuditLog({
          clinicId,
          action: 'modification',
          entityType: 'operation_medicale',
          entityId: editingOp.id,
          entityLabel: `${selectedPatient.fullName} · ${cleanTitle}`,
          details: `Modification étape ${OPERATION_STAGE_LABELS[opStage]} (${OPERATION_STATUS_LABELS[opStatus]}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      } else {
        const ref = await addDoc(collection(db, 'clinics', clinicId, 'medicalOperations'), {
          patientId: selectedPatient.id,
          patientCode: selectedPatient.patientCode,
          patientName: selectedPatient.fullName,
          stage: opStage,
          title: cleanTitle,
          operationDate: opDate,
          operationTime: opTime,
          serviceUnit: cleanUnit,
          performerName: cleanPerformer,
          performerRole: opPerformerRole,
          details: cleanDetails,
          outcome: cleanOutcome,
          status: opStatus,
          recordedByUid: firebaseUser.uid,
          recordedByName: actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'operation_medicale',
          entityId: ref.id,
          entityLabel: `${selectedPatient.fullName} · ${cleanTitle}`,
          details: `Opération clinique ajoutée (${OPERATION_STAGE_LABELS[opStage]} · ${opDate} ${opTime}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      }

      setOpModalOpen(false);
      setSubView('parcours_soins');
    } catch (error) {
      handleFirestoreError(
        error,
        editingOp ? OperationType.UPDATE : OperationType.CREATE,
        `clinics/${clinicId}/medicalOperations`,
      );
    } finally {
      setSavingOp(false);
    }
  };

  if (!canAccessMedical) {
    return (
      <div className="bg-white border border-[#DDE7EA] rounded-xl p-10 text-center space-y-2">
        <Lock className="w-6 h-6 text-slate-400 mx-auto" />
        <p className="text-sm font-semibold text-[#0B2239]">
          Accès médical strictement restreint
        </p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Les dossiers médicaux complets sont réservés exclusivement aux médecins, infirmiers et à
          l’administrateur de l’établissement.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Dossier médical complet par patient
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Suivi intégral depuis l’entrée à la guérite jusqu’à la sortie : actes, soins,
            constantes, consultations, ordonnances et facturation.
          </p>
        </div>

        {selectedPatient && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canWriteMedical && (
              <>
                <button
                  type="button"
                  onClick={() => openCreateOperation('soins')}
                  className="min-h-[42px] px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Opération / Soin</span>
                </button>
                <button
                  type="button"
                  disabled={doctors.length === 0}
                  onClick={openCreateConsultation}
                  className="min-h-[42px] px-3.5 py-2 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ClipboardPlus className="w-4 h-4" />
                  <span>Consultation</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateOperation('sortie')}
                  className="min-h-[42px] px-3.5 py-2 bg-white border border-teal-300 text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sortie médicale</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const payload = buildFullMedicalPayload();
                if (payload) setPrintablePayload(payload);
              }}
              className="min-h-[42px] px-3.5 py-2 bg-white border border-[#DDE7EA] hover:bg-slate-50 text-[#0B2239] text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimer</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const payload = buildFullMedicalPayload();
                if (!payload) return;
                triggerDirectPdfDownload(payload, clinicMeta);
                logExportAudit('pdf', payload);
              }}
              className="min-h-[42px] px-3.5 py-2 bg-[#0B2239] hover:bg-[#133252] text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>PDF complet</span>
            </button>
          </div>
        )}
      </div>

      {/* Grille 2 colonnes : Sélecteur patient à gauche + Dossier complet à droite */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[#DDE7EA] space-y-2.5 bg-[#F9FCFC]">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un patient…"
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm bg-white border border-[#DDE7EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filtrer par médecin"
                value={doctorFilter}
                onChange={(e) => {
                  setOnlyMyPatients(false);
                  setDoctorFilter(e.target.value);
                }}
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-white border border-[#DDE7EA] rounded-lg text-slate-700"
              >
                <option value="tous">Tous les patients ({patients.length})</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>

              {userAccount?.linkedDoctorId && (
                <button
                  type="button"
                  onClick={() => setOnlyMyPatients((prev) => !prev)}
                  className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                    onlyMyPatients
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-[#DDE7EA] hover:bg-slate-50'
                  }`}
                >
                  Mes suivis
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="p-4 space-y-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredPatients.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Aucun patient correspondant.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[320px] lg:max-h-[680px] overflow-y-auto">
              {filteredPatients.map((p) => {
                const active = p.id === selectedPatientId;
                const age = computeAge(p.dateOfBirth);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPatient(p)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-50/70 text-[#0B2239]'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm truncate ${
                          active ? 'font-bold text-teal-900' : 'font-semibold text-[#0B2239]'
                        }`}
                      >
                        {p.fullName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {p.patientCode}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {age !== null ? `${age} ans` : formatDateFr(p.dateOfBirth)} · {p.gender} ·{' '}
                      {p.primaryDoctorName}
                    </p>
                    {p.allergies.length > 0 && (
                      <p className="mt-0.5 text-[11px] font-medium text-red-700 truncate">
                        Allergie : {p.allergies.join(', ')}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Espace Dossier Médical Complet */}
        <section className="lg:col-span-8 xl:col-span-9 space-y-5 min-w-0">
          {!selectedPatient ? (
            <div className="bg-white border border-[#DDE7EA] rounded-xl p-12 text-center space-y-2">
              <FileHeart className="w-7 h-7 text-teal-700 mx-auto" />
              <p className="text-sm font-semibold text-[#0B2239]">
                Sélectionnez un patient
              </p>
              <p className="text-xs text-slate-500">
                Choisissez un patient dans la liste pour afficher toutes les opérations de son
                parcours, de l’entrée à la sortie.
              </p>
            </div>
          ) : (
            <>
              {/* En-tête identité clinique + Constantes + Résumé Entrée/Sortie */}
              <div className="bg-white border border-[#DDE7EA] rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-teal-700 font-semibold">
                      {selectedPatient.patientCode} ·{' '}
                      {selectedPatient.insuranceProvider || 'Sans assurance'} (
                      {selectedPatient.coverageRate} %)
                    </p>
                    <h2 className="text-xl font-bold text-[#0B2239] mt-0.5">
                      {selectedPatient.fullName}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      {formatDateFr(selectedPatient.dateOfBirth)}
                      {computeAge(selectedPatient.dateOfBirth) !== null
                        ? ` (${computeAge(selectedPatient.dateOfBirth)} ans)`
                        : ''}
                      {' · '}Sexe {selectedPatient.gender}
                      {selectedPatient.phone ? ` · ${selectedPatient.phone}` : ''}
                      {' · '}Médecin traitant :{' '}
                      <strong className="text-teal-800">
                        {selectedPatient.primaryDoctorName}
                      </strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 border border-[#DDE7EA] rounded-lg px-3.5 py-2 bg-[#F9FCFC]">
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Groupe sanguin</p>
                      <p className="font-mono text-base font-bold text-red-800">
                        {medicalRecord?.bloodGroup || '—'}
                      </p>
                    </div>
                  </div>
                </div>

                {selectedPatient.allergies.length > 0 && (
                  <div className="border border-red-200 bg-red-50/70 rounded-lg px-4 py-2.5 flex items-center gap-2.5 text-xs text-red-900">
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>
                      <strong>Allergies déclarées :</strong> {selectedPatient.allergies.join(', ')}
                    </span>
                  </div>
                )}

                {/* Bandeau 4 constantes vitales récentes */}
                <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#DDE7EA] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#DDE7EA] bg-[#F9FCFC]">
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Température</p>
                    <p className="mt-0.5 font-mono tabular-nums text-sm font-bold text-[#0B2239]">
                      {latestVitals ? `${latestVitals.temperatureC} °C` : '—'}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Tension artérielle</p>
                    <p className="mt-0.5 font-mono tabular-nums text-sm font-bold text-[#0B2239]">
                      {latestVitals?.bloodPressure ? `${latestVitals.bloodPressure} mmHg` : '—'}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Fréquence / SpO2</p>
                    <p className="mt-0.5 font-mono tabular-nums text-sm font-bold text-[#0B2239]">
                      {latestVitals
                        ? `${latestVitals.heartRateBpm} bpm · ${latestVitals.spo2Percent} %`
                        : '—'}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Poids / Taille</p>
                    <p className="mt-0.5 font-mono tabular-nums text-sm font-bold text-[#0B2239]">
                      {latestVitals
                        ? `${latestVitals.weightKg} kg · ${latestVitals.heightCm} cm`
                        : '—'}
                    </p>
                  </div>
                </div>

                {/* Bandeau Synthèse Entrée → Opérations → Sortie */}
                <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#DDE7EA] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#DDE7EA] bg-white text-xs">
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Dernière entrée (Guérite)</p>
                    <p className="mt-0.5 font-semibold text-[#0B2239] font-mono tabular-nums">
                      {parcours.latestGateEntry
                        ? formatTimestampDateTime(parcours.latestGateEntry.entryAt)
                        : 'Aucun passage guérite lié'}
                    </p>
                    {parcours.latestGateEntry && (
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {parcours.latestGateEntry.destination}
                        {parcours.latestGateEntry.badgeNumber
                          ? ` · Badge ${parcours.latestGateEntry.badgeNumber}`
                          : ''}
                      </p>
                    )}
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Opérations tracées</p>
                    <p className="mt-0.5 font-semibold text-teal-800 font-mono tabular-nums">
                      {parcours.events.length} événement(s) au parcours
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                      {patientOperations.length} acte(s) · {patientConsultations.length} consult. ·{' '}
                      {patientOrdonnances.length} ordo. · {patientFactures.length} fact.
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500">Statut &amp; Sortie</p>
                    {parcours.latestGateEntry?.status === 'sorti' ? (
                      <>
                        <p className="mt-0.5 font-semibold text-slate-900 font-mono tabular-nums">
                          Sorti à {formatTimestampTime(parcours.latestGateEntry.exitAt)}
                        </p>
                        <p className="text-[11px] text-emerald-700 font-medium mt-0.5 font-mono tabular-nums">
                          Durée : {formatDurationMinutes(parcours.latestGateEntry.durationMinutes)}
                        </p>
                      </>
                    ) : parcours.latestDischargeOp ? (
                      <>
                        <p className="mt-0.5 font-semibold text-emerald-700 font-mono tabular-nums">
                          Sortie médicale · {formatDateFr(parcours.latestDischargeOp.operationDate)}{' '}
                          {parcours.latestDischargeOp.operationTime}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {parcours.latestDischargeOp.outcome || parcours.latestDischargeOp.title}
                        </p>
                      </>
                    ) : parcours.latestGateEntry?.status === 'present' ? (
                      <>
                        <p className="mt-0.5 font-semibold text-emerald-700">
                          Présent dans l’établissement
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          En cours de prise en charge
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-0.5 font-semibold text-slate-700">Suivi ambulatoire</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Aucune sortie enregistrée
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {/* Sous-onglets du dossier médical */}
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
                  {(
                    [
                      {
                        key: 'parcours_soins',
                        label: `Parcours Entrée → Sortie (${parcours.events.length})`,
                      },
                      { key: 'synthese', label: 'Synthèse & Antécédents' },
                      {
                        key: 'consultations',
                        label: `Consultations (${patientConsultations.length})`,
                      },
                      {
                        key: 'ordonnances',
                        label: `Ordonnances (${patientOrdonnances.length})`,
                      },
                      { key: 'facturation', label: 'Couverture & Facturation' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setSubView(tab.key)}
                      className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                        subView === tab.key
                          ? 'bg-white text-[#0B2239] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 1. Parcours complet Entrée -> Sortie */}
              {subView === 'parcours_soins' && (
                <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#DDE7EA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0B2239] flex items-center gap-2">
                        <ClipboardCheck className="w-4 h-4 text-teal-700" />
                        <span>Chronologie des opérations de l’entrée jusqu’à la sortie</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Passages guérite, triage, consultations, examens, soins infirmiers,
                        ordonnances, facturation et décision de sortie.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setTimelineAscending((prev) => !prev)}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowDownUp className="w-3.5 h-3.5" />
                        <span>
                          {timelineAscending ? 'Entrée → Sortie' : 'Plus récents d’abord'}
                        </span>
                      </button>
                      {canWriteMedical && (
                        <button
                          type="button"
                          onClick={() => openCreateOperation('soins')}
                          className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Ajouter une opération</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filtres par catégorie d'opération */}
                  <div className="px-5 py-2.5 border-b border-[#DDE7EA] bg-[#F9FCFC] flex items-center gap-1.5 overflow-x-auto">
                    {(
                      [
                        { key: 'tous', label: 'Tout le parcours' },
                        { key: 'entree_sortie', label: 'Entrée & Sortie' },
                        { key: 'operation', label: 'Actes & Soins' },
                        { key: 'consultation', label: 'Consultations' },
                        { key: 'ordonnance', label: 'Ordonnances' },
                        { key: 'facturation', label: 'Devis & Factures' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setTimelineFilter(f.key)}
                        className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                          timelineFilter === f.key
                            ? 'bg-[#0B2239] text-white'
                            : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {displayedParcoursEvents.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <p className="text-sm font-medium text-slate-900">
                        Aucune opération enregistrée dans ce filtre
                      </p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Enregistrez l’accueil, les prises de constantes, les examens, les soins
                        infirmiers ou la décision de sortie pour constituer l’historique complet.
                      </p>
                      {canWriteMedical && (
                        <button
                          type="button"
                          onClick={() => openCreateOperation('entree')}
                          className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Consigner une première opération</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {displayedParcoursEvents.map((ev) => {
                        const statusColorClass =
                          ev.statusTone === 'emerald'
                            ? 'text-emerald-700'
                            : ev.statusTone === 'sky'
                              ? 'text-sky-700'
                              : ev.statusTone === 'teal'
                                ? 'text-teal-700'
                                : ev.statusTone === 'amber'
                                  ? 'text-amber-700'
                                  : ev.statusTone === 'red'
                                    ? 'text-red-700'
                                    : 'text-slate-600';

                        return (
                          <div
                            key={ev.id}
                            className="p-4 sm:px-5 flex flex-col md:flex-row md:items-start gap-3 md:gap-5 hover:bg-slate-50/60 transition-colors"
                          >
                            {/* Horodatage gauche */}
                            <div className="md:w-36 shrink-0 font-mono tabular-nums">
                              <p className="text-xs font-semibold text-[#0B2239]">{ev.dateLabel}</p>
                              <p className="text-xs text-slate-500">{ev.timeLabel}</p>
                            </div>

                            {/* Corps opération */}
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-semibold text-teal-800">{ev.stageLabel}</span>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-slate-500">{ev.actorLabel}</span>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className={`font-semibold ${statusColorClass}`}>
                                  {ev.statusText}
                                </span>
                              </div>

                              <p className="text-sm font-bold text-[#0B2239]">{ev.title}</p>

                              {ev.details && (
                                <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                                  {ev.details}
                                </p>
                              )}

                              {ev.outcomeOrAmount && (
                                <p className="text-xs font-medium text-slate-900 font-mono tabular-nums">
                                  {ev.outcomeOrAmount}
                                </p>
                              )}
                            </div>

                            {/* Actions éventuelles */}
                            <div className="shrink-0 flex items-center gap-1.5">
                              {canWriteMedical && ev.sourceOperation && (
                                <button
                                  type="button"
                                  onClick={() => openEditOperation(ev.sourceOperation!)}
                                  className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Modifier</span>
                                </button>
                              )}
                              {ev.sourceOrdonnance && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPrintablePayload({
                                      type: 'ordonnance',
                                      ordonnance: ev.sourceOrdonnance!,
                                      patient: selectedPatient,
                                    })
                                  }
                                  className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Printer className="w-3 h-3" />
                                  <span>Ordonnance</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 2. Synthèse & Antécédents */}
              {subView === 'synthese' && (
                <div className="bg-white border border-[#DDE7EA] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[#0B2239] flex items-center gap-2">
                      <Stethoscope className="w-4 h-4 text-teal-700" />
                      <span>Synthèse clinique &amp; pathologies</span>
                    </h3>

                    {canWriteMedical && !loadingMedical && !editingSynthese && (
                      <button
                        type="button"
                        onClick={() => setEditingSynthese(true)}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{medicalRecord ? 'Modifier la synthèse' : 'Initialiser le volet'}</span>
                      </button>
                    )}
                  </div>

                  {loadingMedical ? (
                    <div className="h-32 bg-slate-100 rounded-lg animate-pulse" />
                  ) : editingSynthese ? (
                    <form onSubmit={(e) => void handleSaveSynthese(e)} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Groupe sanguin
                          </label>
                          <select
                            value={bloodGroup}
                            onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                            className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                          >
                            {BLOOD_GROUPS.map((bg) => (
                              <option key={bg || 'none'} value={bg}>
                                {bg || 'Non renseigné'}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Dernière consultation
                          </label>
                          <input
                            type="date"
                            value={lastConsultationDate}
                            onChange={(e) => setLastConsultationDate(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Antécédents médicaux, chirurgicaux &amp; pathologies chroniques
                        </label>
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={chronicConditions}
                          onChange={(e) => setChronicConditions(e.target.value)}
                          placeholder="HTA, diabète, asthme, antécédents familiaux ou chirurgicaux…"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Diagnostic principal actuel
                        </label>
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={currentDiagnosis}
                          onChange={(e) => setCurrentDiagnosis(e.target.value)}
                          placeholder="Diagnostic clinique principal en cours…"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Notes cliniques de fond &amp; conduite à tenir
                        </label>
                        <textarea
                          rows={3}
                          maxLength={2000}
                          value={clinicalNotes}
                          onChange={(e) => setClinicalNotes(e.target.value)}
                          placeholder="Suivi recommandé, précautions, orientations spécialisées…"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div className="flex justify-end gap-3">
                        <button
                          type="button"
                          onClick={() => setEditingSynthese(false)}
                          className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={savingSynthese}
                          className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                        >
                          {savingSynthese ? 'Enregistrement…' : 'Enregistrer la synthèse'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-4 text-sm">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
                          <p className="text-xs text-slate-500">
                            Antécédents &amp; pathologies chroniques
                          </p>
                          <p className="mt-1 text-slate-900 whitespace-pre-wrap">
                            {medicalRecord?.chronicConditions ||
                              'Aucun antécédent chronique renseigné.'}
                          </p>
                        </div>
                        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
                          <p className="text-xs text-slate-500">Diagnostic principal actuel</p>
                          <p className="mt-1 font-semibold text-[#0B2239] whitespace-pre-wrap">
                            {medicalRecord?.currentDiagnosis || 'Aucun diagnostic saisi à ce jour.'}
                          </p>
                        </div>
                      </div>

                      <div className="border border-[#DDE7EA] rounded-lg p-4 bg-white">
                        <p className="text-xs text-slate-500">
                          Notes cliniques &amp; conduite à tenir
                        </p>
                        <p className="mt-1 text-slate-800 whitespace-pre-wrap">
                          {medicalRecord?.clinicalNotes || 'Aucune note clinique enregistrée.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-1">
                        <span>
                          Dernière consultation synthétisée :{' '}
                          {medicalRecord?.lastConsultationDate
                            ? formatDateFr(medicalRecord.lastConsultationDate)
                            : 'Non renseignée'}
                        </span>
                        <span>
                          Dernière mise à jour : {medicalRecord?.updatedByName || 'Non renseignée'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Consultations & Constantes */}
              {subView === 'consultations' && (
                <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[#0B2239] flex items-center gap-2">
                      <Activity className="w-4 h-4 text-sky-700" />
                      <span>Historique des consultations &amp; constantes</span>
                    </h3>
                    {canWriteMedical && (
                      <button
                        type="button"
                        disabled={doctors.length === 0}
                        onClick={openCreateConsultation}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ClipboardPlus className="w-3.5 h-3.5" />
                        <span>Ajouter</span>
                      </button>
                    )}
                  </div>

                  {patientConsultations.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <p className="text-sm font-medium text-slate-900">
                        Aucune consultation structurée enregistrée pour ce patient
                      </p>
                      <p className="text-xs text-slate-500">
                        Consignez les constantes vitales, l’examen clinique, les examens demandés
                        et la conduite à tenir.
                      </p>
                      {canWriteMedical && (
                        <button
                          type="button"
                          disabled={doctors.length === 0}
                          onClick={openCreateConsultation}
                          className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
                        >
                          <ClipboardPlus className="w-4 h-4" />
                          <span>Enregistrer une première consultation</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {patientConsultations.map((c) => (
                        <div key={c.id} className="p-5 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-mono text-sky-700 font-semibold">
                                {formatDateFr(c.consultationDate)} · {c.doctorName}
                              </p>
                              <h4 className="text-sm font-bold text-[#0B2239] mt-0.5">
                                {c.chiefComplaint}
                              </h4>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setPrintablePayload({
                                    type: 'consultation',
                                    consultation: c,
                                    patient: selectedPatient,
                                  })
                                }
                                className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-[#0B2239] bg-white hover:bg-slate-50 border border-[#DDE7EA] rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Imprimer</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const payload: PrintableDocumentPayload = {
                                    type: 'consultation',
                                    consultation: c,
                                    patient: selectedPatient,
                                  };
                                  triggerDirectPdfDownload(payload, clinicMeta);
                                  logExportAudit('pdf', payload);
                                }}
                                className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                              {canWriteMedical && (
                                <button
                                  type="button"
                                  onClick={() => openEditConsultation(c)}
                                  className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Modifier</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-slate-700 bg-[#F9FCFC] border border-[#DDE7EA] rounded-lg px-3.5 py-2">
                            <span>Temp : {c.vitals.temperatureC} °C</span>
                            <span>TA : {c.vitals.bloodPressure || '—'}</span>
                            <span>FC : {c.vitals.heartRateBpm} bpm</span>
                            <span>Poids : {c.vitals.weightKg} kg</span>
                            <span>Taille : {c.vitals.heightCm} cm</span>
                            <span>SpO2 : {c.vitals.spo2Percent} %</span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            {c.clinicalExam && (
                              <div>
                                <p className="font-semibold text-slate-500">Examen clinique</p>
                                <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
                                  {c.clinicalExam}
                                </p>
                              </div>
                            )}
                            {c.diagnosis && (
                              <div>
                                <p className="font-semibold text-slate-500">Diagnostic retenu</p>
                                <p className="mt-0.5 font-semibold text-[#0B2239] whitespace-pre-wrap">
                                  {c.diagnosis}
                                </p>
                              </div>
                            )}
                            {c.examsRequested && (
                              <div>
                                <p className="font-semibold text-slate-500">
                                  Examens demandés / Résultats
                                </p>
                                <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
                                  {c.examsRequested}
                                </p>
                              </div>
                            )}
                            {c.treatmentPlan && (
                              <div>
                                <p className="font-semibold text-slate-500">
                                  Traitement &amp; Conduite à tenir
                                </p>
                                <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
                                  {c.treatmentPlan}
                                </p>
                              </div>
                            )}
                          </div>

                          <p className="text-[11px] text-slate-500">
                            Saisi par {c.recordedByName}
                            {c.nextAppointmentDate
                              ? ` · Prochain contrôle : ${formatDateFr(c.nextAppointmentDate)}`
                              : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 4. Ordonnances */}
              {subView === 'ordonnances' && (
                <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#DDE7EA] flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0B2239] flex items-center gap-2">
                      <Pill className="w-4 h-4 text-teal-700" />
                      <span>Ordonnances médicales du patient</span>
                    </h3>
                  </div>

                  {patientOrdonnances.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500">
                      Aucune ordonnance enregistrée pour ce patient. Vous pouvez en créer une depuis
                      l’onglet Documents.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {patientOrdonnances.map((ord) => (
                        <div key={ord.id} className="p-5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-[#0B2239]">
                                <span className="font-mono">{ord.prescriptionNumber}</span> ·{' '}
                                {formatDateFr(ord.prescribedDate)}
                              </p>
                              <p className="text-xs text-teal-800 font-medium">
                                {ord.doctorName} ({ord.doctorRegNumber})
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setPrintablePayload({
                                    type: 'ordonnance',
                                    ordonnance: ord,
                                    patient: selectedPatient,
                                  })
                                }
                                className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Imprimer</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const p: PrintableDocumentPayload = {
                                    type: 'ordonnance',
                                    ordonnance: ord,
                                    patient: selectedPatient,
                                  };
                                  triggerDirectPdfDownload(p, clinicMeta);
                                  logExportAudit('pdf', p);
                                }}
                                className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PDF</span>
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            {ord.medications.map((m, i) => (
                              <div
                                key={i}
                                className="border border-[#DDE7EA] rounded-lg p-3 bg-[#F9FCFC]"
                              >
                                <p className="font-bold text-[#0B2239]">
                                  {m.drugName} · <span className="text-teal-800">{m.dosage}</span>
                                </p>
                                <p className="text-slate-600 mt-0.5">
                                  {m.frequency} · {m.duration}
                                </p>
                                {m.instructions && (
                                  <p className="text-slate-500 mt-0.5">{m.instructions}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 5. Couverture & Facturation */}
              {subView === 'facturation' && (
                <div className="bg-white border border-[#DDE7EA] rounded-xl p-5 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
                      <p className="text-xs text-slate-500">Assurance &amp; Couverture</p>
                      <p className="mt-1 font-semibold text-[#0B2239]">
                        {selectedPatient.insuranceProvider || 'Aucune'} ·{' '}
                        <span className="font-mono tabular-nums text-teal-700">
                          {selectedPatient.coverageRate} %
                        </span>
                      </p>
                      {selectedPatient.insurancePolicyNumber && (
                        <p className="text-xs font-mono text-slate-500 mt-0.5">
                          Police : {selectedPatient.insurancePolicyNumber}
                        </p>
                      )}
                    </div>
                    <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
                      <p className="text-xs text-slate-500">Contact d’urgence &amp; Adresse</p>
                      <p className="mt-1 font-semibold text-[#0B2239]">
                        {selectedPatient.emergencyContactName || 'Non renseigné'}{' '}
                        {selectedPatient.emergencyContactPhone}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {selectedPatient.address || 'Adresse non renseignée'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Factures associées ({patientFactures.length})
                    </h4>
                    {patientFactures.length === 0 ? (
                      <p className="text-xs text-slate-500">Aucune facture associée.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-[#DDE7EA] rounded-lg">
                        {patientFactures.map((fac) => (
                          <div
                            key={fac.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <span className="font-mono font-semibold text-[#0B2239]">
                                {fac.invoiceNumber}
                              </span>{' '}
                              · {formatDateFr(fac.issuedDate)} ·{' '}
                              <span className="font-medium text-emerald-700">
                                {PAYMENT_STATUS_LABELS[fac.paymentStatus]}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-[#0B2239]">
                              {formatFcfa(fac.subtotalFcfa)} (patient :{' '}
                              {formatFcfa(fac.patientShareFcfa)})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Modale Création / Modification Opération Clinique (Entrée → Sortie) */}
      {opModalOpen && selectedPatient && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div className="min-w-0">
                <p className="text-xs font-mono text-teal-700">{selectedPatient.patientCode}</p>
                <h2 className="text-base font-bold text-[#0B2239] truncate">
                  {editingOp
                    ? `Modifier opération · ${selectedPatient.fullName}`
                    : `Enregistrer une opération · ${selectedPatient.fullName}`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveOperation(e)} className="p-5 space-y-4">
              {opError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {opError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Étape du parcours *
                  </label>
                  <select
                    value={opStage}
                    onChange={(e) => setOpStage(e.target.value as MedicalOperationStage)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(OPERATION_STAGE_LABELS) as MedicalOperationStage[]).map((k) => (
                      <option key={k} value={k}>
                        {OPERATION_STAGE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut *</label>
                  <select
                    value={opStatus}
                    onChange={(e) => setOpStatus(e.target.value as MedicalOperationStatus)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(OPERATION_STATUS_LABELS) as MedicalOperationStatus[]).map((k) => (
                      <option key={k} value={k}>
                        {OPERATION_STATUS_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Intitulé de l’acte, soin ou décision *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={opTitle}
                  onChange={(e) => setOpTitle(e.target.value)}
                  placeholder="Ex. : Prélèvement sanguin, Pose de perfusion, Pansement stérile, Sortie autorisée…"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={opDate}
                    onChange={(e) => setOpDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Heure *</label>
                  <input
                    type="time"
                    required
                    value={opTime}
                    onChange={(e) => setOpTime(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Service / Unité
                  </label>
                  <select
                    value={opServiceUnit}
                    onChange={(e) => setOpServiceUnit(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SERVICE_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Intervenant responsable *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={opPerformerName}
                    onChange={(e) => setOpPerformerName(e.target.value)}
                    placeholder="Nom du médecin ou infirmier"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fonction *
                  </label>
                  <select
                    value={opPerformerRole}
                    onChange={(e) =>
                      setOpPerformerRole(e.target.value as 'admin' | 'medecin' | 'infirmier')
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="medecin">Médecin</option>
                    <option value="infirmier">Infirmier</option>
                    <option value="admin">Administrateur</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Détails cliniques, produits ou gestes effectués
                </label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={opDetails}
                  onChange={(e) => setOpDetails(e.target.value)}
                  placeholder="Solutés, posologie administrée, paramètres observés, matériel utilisé…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Résultat / Observation ou consigne de sortie
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={opOutcome}
                  onChange={(e) => setOpOutcome(e.target.value)}
                  placeholder="Ex. : Goutte épaisse négative · Patient stable · Retour domicile"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setOpModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingOp}
                  className="min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingOp ? 'Enregistrement…' : 'Enregistrer dans le parcours'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Création / Modification Consultation Médicale */}
      {consultModalOpen && selectedPatient && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div className="min-w-0">
                <p className="text-xs font-mono text-teal-700">{selectedPatient.patientCode}</p>
                <h2 className="text-base font-bold text-[#0B2239] truncate">
                  {editingConsult
                    ? `Modifier consultation · ${selectedPatient.fullName}`
                    : `Nouvelle consultation · ${selectedPatient.fullName}`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConsultModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveConsultation(e)} className="p-5 space-y-4">
              {consultError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {consultError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Médecin consultant *
                  </label>
                  <select
                    required
                    value={consultDoctorId}
                    onChange={(e) => setConsultDoctorId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="" disabled>
                      Médecin…
                    </option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName} — {d.specialty}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date de consultation *
                  </label>
                  <input
                    type="date"
                    required
                    value={consultDate}
                    onChange={(e) => setConsultDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motif de consultation *
                </label>
                <input
                  type="text"
                  required
                  maxLength={300}
                  value={chiefComplaint}
                  onChange={(e) => setChiefComplaint(e.target.value)}
                  placeholder="Ex. : Fièvre persistante, contrôle tensionnel, douleur abdominale…"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="border border-[#DDE7EA] rounded-lg p-3.5 bg-[#F9FCFC] space-y-3">
                <p className="text-xs font-semibold text-[#0B2239]">Constantes vitales</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Température (°C)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={25}
                      max={45}
                      value={temperatureC}
                      onChange={(e) => setTemperatureC(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-slate-300 rounded-md bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Tension (mmHg)
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={bloodPressure}
                      onChange={(e) => setBloodPressure(e.target.value)}
                      placeholder="120/80"
                      className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-slate-300 rounded-md bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Pouls (bpm)</label>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={heartRateBpm}
                      onChange={(e) => setHeartRateBpm(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-slate-300 rounded-md bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Poids (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={500}
                      value={weightKg}
                      onChange={(e) => setWeightKg(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-slate-300 rounded-md bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Taille (cm)</label>
                    <input
                      type="number"
                      min={0}
                      max={260}
                      value={heightCm}
                      onChange={(e) => setHeightCm(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-slate-300 rounded-md bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">SpO2 (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={spo2Percent}
                      onChange={(e) => setSpo2Percent(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-slate-300 rounded-md bg-white font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Examen clinique / physique
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={clinicalExam}
                    onChange={(e) => setClinicalExam(e.target.value)}
                    placeholder="Auscultation, palpation, observations…"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Diagnostic retenu
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={consultDiagnosis}
                    onChange={(e) => setConsultDiagnosis(e.target.value)}
                    placeholder="Hypothèse ou diagnostic confirmé…"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Examens demandés / Résultats labo
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={examsRequested}
                    onChange={(e) => setExamsRequested(e.target.value)}
                    placeholder="GE/Goutte épaisse, NFS, glycémie, radiographie…"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Traitement &amp; Conduite à tenir
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1500}
                    value={treatmentPlan}
                    onChange={(e) => setTreatmentPlan(e.target.value)}
                    placeholder="Protocole de soins, surveillance, consignes…"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="sm:w-1/2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Prochain rendez-vous (optionnel)
                </label>
                <input
                  type="date"
                  value={nextAppointmentDate}
                  onChange={(e) => setNextAppointmentDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setConsultModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingConsult}
                  className="min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingConsult ? 'Enregistrement…' : 'Enregistrer la consultation'}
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
        onAfterExport={(actionType, payload) => logExportAudit(actionType, payload)}
      />
    </div>
  );
}
