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
  AlertCircle,
  Banknote,
  Download,
  FileText,
  Lock,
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
  formatFcfa,
} from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  AuditEntityType,
  BloodGroup,
  DEVIS_STATUS_LABELS,
  Devis,
  Doctor,
  Facture,
  GateEntry,
  Gender,
  MedicalConsultation,
  MedicalOperation,
  Ordonnance,
  PAYMENT_STATUS_LABELS,
  Patient,
  PatientMedical,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';
import { buildPdfClinicMeta } from '../lib/pdfExport';

interface PatientsModuleProps {
  patients: Patient[];
  doctors: Doctor[];
  devisList: Devis[];
  facturesList: Facture[];
  ordonnancesList: Ordonnance[];
  consultationsList?: MedicalConsultation[];
  operationsList?: MedicalOperation[];
  gateEntriesList?: GateEntry[];
  loading: boolean;
  externalSelectedPatient: Patient | null;
  onClearExternalSelected: () => void;
}

const BLOOD_GROUPS: BloodGroup[] = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function PatientsModule({
  patients,
  doctors,
  devisList,
  facturesList,
  ordonnancesList,
  consultationsList = [],
  operationsList = [],
  gateEntriesList = [],
  loading,
  externalSelectedPatient,
  onClearExternalSelected,
}: PatientsModuleProps) {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole } = useAuth();
  const [printablePayload, setPrintablePayload] = useState<PrintableDocumentPayload | null>(null);
  const [search, setSearch] = useState('');
  const [doctorFilter, setDoctorFilter] = useState<string>('tous');
  const [onlyMyPatients, setOnlyMyPatients] = useState(false);

  // Dossier ouvert (consultation)
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [medicalRecord, setMedicalRecord] = useState<PatientMedical | null>(null);
  const [loadingMedical, setLoadingMedical] = useState(false);
  const [editingMedical, setEditingMedical] = useState(false);

  // Champs édition médicale
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [currentDiagnosis, setCurrentDiagnosis] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [lastConsultationDate, setLastConsultationDate] = useState('');
  const [savingMedical, setSavingMedical] = useState(false);

  // Modale création / modification administrative
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [submittingAdmin, setSubmittingAdmin] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('1990-01-01');
  const [gender, setGender] = useState<Gender>('M');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [insuranceProvider, setInsuranceProvider] = useState('');
  const [insurancePolicyNumber, setInsurancePolicyNumber] = useState('');
  const [coverageRate, setCoverageRate] = useState('0');
  const [allergiesText, setAllergiesText] = useState('');
  const [primaryDoctorId, setPrimaryDoctorId] = useState('');
  const [inlineDoctorName, setInlineDoctorName] = useState('Dr. Serge Moukouyou');
  const [inlineDoctorSpecialty, setInlineDoctorSpecialty] = useState('Médecine générale');
  const [inlineDoctorReg, setInlineDoctorReg] = useState('ONMC-CG-001');
  const [inlineDoctorFee, setInlineDoctorFee] = useState('10000');

  const canWriteAdminPatient =
    effectiveRole === 'admin' ||
    effectiveRole === 'accueil' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier';

  const canWriteMedical =
    effectiveRole === 'admin' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier';

  const canAccessMedical =
    canWriteMedical || effectiveRole === 'directeur_general';

  const isCashier = effectiveRole === 'caissier';

  const doctorsMap = useMemo(() => {
    const m = new Map<string, Doctor>();
    for (const d of doctors) m.set(d.id, d);
    return m;
  }, [doctors]);

  // Synchronise un patient sélectionné depuis l'onglet Médecins
  useEffect(() => {
    if (externalSelectedPatient) {
      void handleOpenPatient(externalSelectedPatient);
      onClearExternalSelected();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalSelectedPatient]);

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
        p.insuranceProvider.toLowerCase().includes(q) ||
        p.primaryDoctorName.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q)
      );
    });
  }, [patients, search, doctorFilter, onlyMyPatients, userAccount]);

  const handleOpenPatient = async (patient: Patient) => {
    setSelectedPatient(patient);
    setMedicalRecord(null);
    setEditingMedical(false);

    if (firebaseUser && clinicId && effectiveRole !== 'aucun') {
      const actorName = clampString(
        userAccount?.displayName || firebaseUser.displayName || 'Utilisateur',
        100,
      );
      void recordAuditLog({
        clinicId,
        action: 'consultation',
        entityType: canAccessMedical ? 'dossier_medical' : 'patient',
        entityId: patient.id,
        entityLabel: `${patient.fullName} (${patient.patientCode})`,
        details: canAccessMedical
          ? 'Consultation du dossier patient et du volet médical confidentiel.'
          : isCashier
            ? 'Consultation couverture assurance et calcul FCFA (sans accès diagnostic).'
            : 'Consultation de la fiche administrative du patient.',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });
    }

    // Ne requête JAMAIS patientMedical pour caissier/accueil (règles Firestore l'interdisent aussi)
    if (!canAccessMedical || !clinicId) return;

    setLoadingMedical(true);
    const path = `clinics/${clinicId}/patientMedical/${patient.id}`;
    try {
      const snap = await getDoc(doc(db, 'clinics', clinicId, 'patientMedical', patient.id));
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
        setLastConsultationDate(rec.lastConsultationDate);
      } else {
        setMedicalRecord(null);
        setBloodGroup('');
        setChronicConditions('');
        setCurrentDiagnosis('');
        setClinicalNotes('');
        setLastConsultationDate(new Date().toISOString().slice(0, 10));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    } finally {
      setLoadingMedical(false);
    }
  };

  const openCreatePatient = () => {
    setEditingPatient(null);
    setFirstName('');
    setLastName('');
    setDateOfBirth('1990-01-01');
    setGender('M');
    setPhone('');
    setAddress('');
    setEmergencyContactName('');
    setEmergencyContactPhone('');
    setInsuranceProvider('');
    setInsurancePolicyNumber('');
    setCoverageRate('0');
    setAllergiesText('');
    setPrimaryDoctorId(doctors[0]?.id ?? '');
    setFormError(null);
    setAdminModalOpen(true);
  };

  const openEditPatient = (p: Patient) => {
    setEditingPatient(p);
    setFirstName(p.firstName);
    setLastName(p.lastName);
    setDateOfBirth(p.dateOfBirth);
    setGender(p.gender);
    setPhone(p.phone);
    setAddress(p.address);
    setEmergencyContactName(p.emergencyContactName);
    setEmergencyContactPhone(p.emergencyContactPhone);
    setInsuranceProvider(p.insuranceProvider);
    setInsurancePolicyNumber(p.insurancePolicyNumber);
    setCoverageRate(String(p.coverageRate));
    setAllergiesText(p.allergies.join(', '));
    setPrimaryDoctorId(p.primaryDoctorId);
    setFormError(null);
    setAdminModalOpen(true);
  };

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteAdminPatient) return;

    const fName = clampString(firstName, 80);
    const lName = clampString(lastName, 80);
    const full = clampString(`${fName} ${lName}`, 160);
    let selectedDoc = doctorsMap.get(primaryDoctorId);

    if (!fName || !lName) {
      setFormError('Le prénom et le nom du patient sont obligatoires.');
      return;
    }

    if (!selectedDoc && doctors.length === 0 && effectiveRole === 'admin') {
      const docName = clampString(inlineDoctorName, 100);
      const docSpec = clampString(inlineDoctorSpecialty, 80);
      const docReg = clampString(inlineDoctorReg, 40);
      const docFee = Math.max(0, Math.min(2000000, Number(inlineDoctorFee) || 0));
      if (docName.length < 2 || docSpec.length < 2 || docReg.length < 2) {
        setFormError('Renseignez les informations du premier médecin traitant.');
        return;
      }
      setSubmittingAdmin(true);
      setFormError(null);
      try {
        const actorNameDoc = clampString(
          userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
          100,
        );
        const docRef = await addDoc(collection(db, 'clinics', clinicId, 'doctors'), {
          fullName: docName,
          specialty: docSpec,
          registrationNumber: docReg,
          phone: '',
          consultationFeeFcfa: docFee,
          availability: 'disponible',
          linkedUserId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'medecin',
          entityId: docRef.id,
          entityLabel: docName,
          details: `Création médecin traitant (${docSpec} · ${formatFcfa(docFee)}).`,
          actorUid: firebaseUser.uid,
          actorName: actorNameDoc,
          actorRole: 'admin',
        });
        selectedDoc = {
          id: docRef.id,
          fullName: docName,
          specialty: docSpec,
          registrationNumber: docReg,
          phone: '',
          consultationFeeFcfa: docFee,
          availability: 'disponible',
          linkedUserId: '',
          createdAt: null,
          updatedAt: null,
        };
      } catch (error) {
        setSubmittingAdmin(false);
        handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/doctors`);
      }
    }

    if (!selectedDoc) {
      setFormError('Veuillez sélectionner un médecin traitant.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      setFormError('Format de date de naissance invalide (AAAA-MM-JJ).');
      return;
    }

    const parsedAllergies = allergiesText
      .split(',')
      .map((s) => clampString(s, 80))
      .filter(Boolean)
      .slice(0, 15);

    const parsedCoverage = Math.max(0, Math.min(100, Math.round(Number(coverageRate) || 0)));
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Personnel',
      100,
    );

    setSubmittingAdmin(true);
    setFormError(null);

    try {
      if (editingPatient) {
        const updatedPayload = {
          firstName: fName,
          lastName: lName,
          fullName: full,
          dateOfBirth,
          gender,
          phone: clampString(phone, 30),
          address: clampString(address, 200),
          emergencyContactName: clampString(emergencyContactName, 100),
          emergencyContactPhone: clampString(emergencyContactPhone, 30),
          insuranceProvider: clampString(insuranceProvider, 100) || 'Aucune',
          insurancePolicyNumber: clampString(insurancePolicyNumber, 60),
          coverageRate: parsedCoverage,
          allergies: parsedAllergies,
          primaryDoctorId: selectedDoc.id,
          primaryDoctorName: clampString(selectedDoc.fullName, 120),
          updatedAt: serverTimestamp(),
        };

        await updateDoc(doc(db, 'clinics', clinicId, 'patients', editingPatient.id), updatedPayload);

        await recordAuditLog({
          clinicId,
          action: 'modification',
          entityType: 'patient',
          entityId: editingPatient.id,
          entityLabel: `${full} (${editingPatient.patientCode})`,
          details: `Mise à jour administrative (assurance : ${updatedPayload.insuranceProvider} ${parsedCoverage} %, médecin : ${selectedDoc.fullName}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });

        if (selectedPatient?.id === editingPatient.id) {
          setSelectedPatient({
            ...editingPatient,
            ...updatedPayload,
            updatedAt: editingPatient.updatedAt,
          });
        }
      } else {
        const nextNum = String(patients.length + 1).padStart(3, '0');
        const suffix = String(Date.now()).slice(-3);
        const code = `PAT-2026-${nextNum}${suffix}`.slice(0, 32);

        const newPayload = {
          patientCode: code,
          firstName: fName,
          lastName: lName,
          fullName: full,
          dateOfBirth,
          gender,
          phone: clampString(phone, 30),
          address: clampString(address, 200),
          emergencyContactName: clampString(emergencyContactName, 100),
          emergencyContactPhone: clampString(emergencyContactPhone, 30),
          insuranceProvider: clampString(insuranceProvider, 100) || 'Aucune',
          insurancePolicyNumber: clampString(insurancePolicyNumber, 60),
          coverageRate: parsedCoverage,
          allergies: parsedAllergies,
          primaryDoctorId: selectedDoc.id,
          primaryDoctorName: clampString(selectedDoc.fullName, 120),
          createdByUid: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        const ref = await addDoc(collection(db, 'clinics', clinicId, 'patients'), newPayload);

        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'patient',
          entityId: ref.id,
          entityLabel: `${full} (${code})`,
          details: `Création du dossier patient (assurance : ${newPayload.insuranceProvider} ${parsedCoverage} %, médecin : ${selectedDoc.fullName}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      }

      setAdminModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingPatient ? OperationType.UPDATE : OperationType.CREATE,
        editingPatient
          ? `clinics/${clinicId}/patients/${editingPatient.id}`
          : `clinics/${clinicId}/patients`,
      );
    } finally {
      setSubmittingAdmin(false);
    }
  };

  const handleSaveMedical = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteMedical || !selectedPatient) {
      return;
    }

    setSavingMedical(true);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Praticien',
      100,
    );
    const medRef = doc(db, 'clinics', clinicId, 'patientMedical', selectedPatient.id);

    try {
      if (medicalRecord) {
        await updateDoc(medRef, {
          bloodGroup,
          chronicConditions: clampString(chronicConditions, 500),
          currentDiagnosis: clampString(currentDiagnosis, 1000),
          clinicalNotes: clampString(clinicalNotes, 2000),
          lastConsultationDate: clampString(lastConsultationDate, 20),
          updatedByUid: firebaseUser.uid,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(medRef, {
          patientId: selectedPatient.id,
          bloodGroup,
          chronicConditions: clampString(chronicConditions, 500),
          currentDiagnosis: clampString(currentDiagnosis, 1000),
          clinicalNotes: clampString(clinicalNotes, 2000),
          lastConsultationDate: clampString(lastConsultationDate, 20),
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
        details: 'Mise à jour du diagnostic, groupe sanguin et notes cliniques.',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      setMedicalRecord({
        id: selectedPatient.id,
        patientId: selectedPatient.id,
        bloodGroup,
        chronicConditions: clampString(chronicConditions, 500),
        currentDiagnosis: clampString(currentDiagnosis, 1000),
        clinicalNotes: clampString(clinicalNotes, 2000),
        lastConsultationDate: clampString(lastConsultationDate, 20),
        updatedByUid: firebaseUser.uid,
        updatedByName: actorName,
        createdAt: medicalRecord?.createdAt ?? null,
        updatedAt: null,
      });
      setEditingMedical(false);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `clinics/${clinicId}/patientMedical/${selectedPatient.id}`,
      );
    } finally {
      setSavingMedical(false);
    }
  };

  // Calcul FCFA pour le patient sélectionné
  const selectedDoctor = selectedPatient
    ? doctorsMap.get(selectedPatient.primaryDoctorId)
    : undefined;
  const feeFcfa = selectedDoctor?.consultationFeeFcfa ?? 0;
  const coveredFcfa = selectedPatient
    ? Math.round((feeFcfa * selectedPatient.coverageRate) / 100)
    : 0;
  const patientDueFcfa = Math.max(0, feeFcfa - coveredFcfa);

  const clinicMeta = useMemo(
    () => buildPdfClinicMeta(clinic, userAccount?.clinicName || 'Centre de Santé'),
    [clinic, userAccount],
  );

  const actorDisplayName = clampString(
    userAccount?.displayName || firebaseUser?.displayName || 'Utilisateur',
    100,
  );

  const patientDevis = useMemo(
    () => (selectedPatient ? devisList.filter((d) => d.patientId === selectedPatient.id) : []),
    [devisList, selectedPatient],
  );
  const patientFactures = useMemo(
    () => (selectedPatient ? facturesList.filter((f) => f.patientId === selectedPatient.id) : []),
    [facturesList, selectedPatient],
  );
  const patientOrdonnances = useMemo(
    () =>
      selectedPatient && canAccessMedical
        ? ordonnancesList.filter((o) => o.patientId === selectedPatient.id)
        : [],
    [ordonnancesList, selectedPatient, canAccessMedical],
  );

  const logExportAudit = (
    actionType: 'pdf' | 'print',
    payload: PrintableDocumentPayload,
  ) => {
    if (!firebaseUser || !clinicId || effectiveRole === 'aucun') return;
    let entityType: AuditEntityType = 'patient';
    let entityId = '';
    let entityLabel = '';
    let docTitle = '';

    switch (payload.type) {
      case 'patient':
        entityType = 'patient';
        entityId = payload.patient.id;
        entityLabel = `${payload.patient.fullName} (${payload.patient.patientCode})`;
        docTitle = 'Dossier patient administratif';
        break;
      case 'medical':
        entityType = 'dossier_medical';
        entityId = payload.patient.id;
        entityLabel = `${payload.patient.fullName} (${payload.patient.patientCode})`;
        docTitle = 'Dossier médical confidentiel';
        break;
      case 'devis':
        entityType = 'devis';
        entityId = payload.devis.id;
        entityLabel = `${payload.devis.quoteNumber} · ${payload.devis.patientName}`;
        docTitle = 'Devis médical';
        break;
      case 'facture':
        entityType = 'facture';
        entityId = payload.facture.id;
        entityLabel = `${payload.facture.invoiceNumber} · ${payload.facture.patientName}`;
        docTitle = 'Facture';
        break;
      case 'ordonnance':
        entityType = 'ordonnance';
        entityId = payload.ordonnance.id;
        entityLabel = `${payload.ordonnance.prescriptionNumber} · ${payload.ordonnance.patientName}`;
        docTitle = 'Ordonnance médicale';
        break;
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
      actorName: actorDisplayName,
      actorRole: effectiveRole as ActiveRole,
    });
  };

  const handleQuickPdfPatient = (patient: Patient) => {
    const payload: PrintableDocumentPayload = {
      type: 'patient',
      patient,
      doctor: doctorsMap.get(patient.primaryDoctorId),
      actorName: actorDisplayName,
    };
    triggerDirectPdfDownload(payload, clinicMeta);
    logExportAudit('pdf', payload);
  };

  const handleQuickPrintPatient = (patient: Patient) => {
    setPrintablePayload({
      type: 'patient',
      patient,
      doctor: doctorsMap.get(patient.primaryDoctorId),
      actorName: actorDisplayName,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Dossiers patients
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isCashier
              ? 'Vue facturation & couverture assurance (FCFA). Les diagnostics médicaux sont strictement masqués.'
              : effectiveRole === 'accueil'
                ? 'Enregistrement identité, assurance, taux de couverture, allergies et médecin traitant.'
                : 'Identité, assurance, couverture, allergies, médecin traitant et volet clinique.'}
          </p>
        </div>

        {canWriteAdminPatient && (
          <button
            type="button"
            onClick={openCreatePatient}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau patient</span>
          </button>
        )}
      </div>

      {/* Filtres */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer par médecin traitant"
            value={doctorFilter}
            onChange={(e) => {
              setOnlyMyPatients(false);
              setDoctorFilter(e.target.value);
            }}
            className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="tous">Tous les médecins ({patients.length})</option>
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
              className={`min-h-[42px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                onlyMyPatients
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Mes patients suivis
            </button>
          )}
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nom, code PAT, assurance, médecin…"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>
      </div>

      {/* Liste / Tableau */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredPatients.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div>
              <p className="text-sm font-medium text-slate-900">Aucun dossier patient trouvé</p>
              <p className="mt-1 text-xs text-slate-500">
                {patients.length === 0
                  ? 'Créez un premier dossier patient pour démarrer le suivi.'
                  : 'Ajustez votre recherche ou créez un nouveau dossier patient.'}
              </p>
            </div>
            {canWriteAdminPatient && (
              <button
                type="button"
                onClick={openCreatePatient}
                className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Nouveau patient</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Patient</th>
                    <th className="py-3 px-4">Assurance</th>
                    <th className="py-3 px-4 text-right">Couverture</th>
                    <th className="py-3 px-4">Allergies</th>
                    <th className="py-3 px-4">Médecin traitant</th>
                    {isCashier && <th className="py-3 px-4 text-right">Reste à payer</th>}
                    <th className="py-3 px-4 text-right">Dossier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredPatients.map((p) => {
                    const age = computeAge(p.dateOfBirth);
                    const docInfo = doctorsMap.get(p.primaryDoctorId);
                    const fee = docInfo?.consultationFeeFcfa ?? 0;
                    const due = Math.max(0, fee - Math.round((fee * p.coverageRate) / 100));

                    return (
                      <tr
                        key={p.id}
                        onClick={() => void handleOpenPatient(p)}
                        className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{p.fullName}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{p.patientCode}</span>
                            {age !== null ? ` · ${age} ans` : ''}
                            {` · ${p.gender}`}
                            {p.phone ? ` · ${p.phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <div>{p.insuranceProvider || 'Aucune'}</div>
                          {p.insurancePolicyNumber && (
                            <div className="text-xs text-slate-500 font-mono">
                              {p.insurancePolicyNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {p.coverageRate} %
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {p.allergies.length > 0 ? (
                            <span className="text-red-700 font-medium">
                              {p.allergies.join(', ')}
                            </span>
                          ) : (
                            <span className="text-slate-400">Aucune</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{p.primaryDoctorName}</td>
                        {isCashier && (
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-teal-800">
                            {formatFcfa(due)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleQuickPrintPatient(p);
                              }}
                              title="Imprimer le dossier patient"
                              aria-label={`Imprimer le dossier de ${p.fullName}`}
                              className="min-h-[34px] min-w-[34px] px-2 py-1 text-xs font-medium text-slate-600 hover:text-[#0B2239] hover:bg-slate-100 rounded-md inline-flex items-center justify-center cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleQuickPdfPatient(p);
                              }}
                              title="Télécharger PDF du dossier patient"
                              aria-label={`Télécharger PDF de ${p.fullName}`}
                              className="min-h-[34px] min-w-[34px] px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-md inline-flex items-center justify-center cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-xs font-medium text-teal-700 hover:underline pl-1">
                              Consulter
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredPatients.map((p) => {
                const age = computeAge(p.dateOfBirth);
                return (
                  <div
                    key={p.id}
                    onClick={() => void handleOpenPatient(p)}
                    className="w-full text-left p-4 hover:bg-slate-50 transition-colors space-y-2 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">{p.fullName}</span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-teal-700 shrink-0">
                        {p.coverageRate} %
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{p.patientCode}</span>
                      {age !== null ? ` · ${age} ans` : ''}
                      {` · ${p.insuranceProvider || 'Sans assurance'}`}
                    </p>
                    <p className="text-xs text-slate-600">
                      Suivi : {p.primaryDoctorName}
                      {p.allergies.length > 0 && (
                        <span className="text-red-700 font-medium">
                          {' · '}Allergies : {p.allergies.join(', ')}
                        </span>
                      )}
                    </p>
                    <div className="pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickPrintPatient(p);
                        }}
                        className="min-h-[36px] px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimer</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickPdfPatient(p);
                        }}
                        className="min-h-[36px] px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Tiroir / Modale Détail Patient */}
      {selectedPatient && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div className="min-w-0">
                <p className="text-xs font-mono text-slate-500">{selectedPatient.patientCode}</p>
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  {selectedPatient.fullName}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleQuickPrintPatient(selectedPatient)}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickPdfPatient(selectedPatient)}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                {canWriteAdminPatient && (
                  <button
                    type="button"
                    onClick={() => openEditPatient(selectedPatient)}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Modifier fiche
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedPatient(null)}
                  aria-label="Fermer le dossier"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-6">
              {/* Identité & Assurance — Bleu Admissions */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-blue-800 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  Identité, couverture &amp; médecin traitant
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
                  <div>
                    <p className="text-xs text-slate-500">Naissance / Âge</p>
                    <p className="font-medium text-[#0B2239]">
                      {formatDateFr(selectedPatient.dateOfBirth)}
                      {computeAge(selectedPatient.dateOfBirth) !== null
                        ? ` (${computeAge(selectedPatient.dateOfBirth)} ans)`
                        : ''}
                      {' · '}
                      {selectedPatient.gender}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Téléphone &amp; Adresse</p>
                    <p className="font-medium text-[#0B2239]">
                      {selectedPatient.phone || '—'}
                    </p>
                    {selectedPatient.address && (
                      <p className="text-xs text-slate-600">{selectedPatient.address}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Assurance &amp; Couverture</p>
                    <p className="font-medium text-[#0B2239]">
                      {selectedPatient.insuranceProvider || 'Aucune'}{' '}
                      <span className="font-mono tabular-nums text-teal-700 font-semibold">
                        ({selectedPatient.coverageRate} %)
                      </span>
                    </p>
                    {selectedPatient.insurancePolicyNumber && (
                      <p className="text-xs font-mono text-slate-500">
                        Police : {selectedPatient.insurancePolicyNumber}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Médecin traitant</p>
                    <p className="font-medium text-teal-800">
                      {selectedPatient.primaryDoctorName}
                    </p>
                    {selectedPatient.emergencyContactName && (
                      <p className="text-xs text-slate-500">
                        Urgence : {selectedPatient.emergencyContactName}{' '}
                        {selectedPatient.emergencyContactPhone}
                      </p>
                    )}
                  </div>
                </div>

                {/* Allergies — Rouge Alerte Clinique */}
                <div
                  className={`border rounded-lg p-4 flex items-start gap-3 ${
                    selectedPatient.allergies.length > 0
                      ? 'bg-red-50/70 border-red-200'
                      : 'bg-white border-[#DDE7EA]'
                  }`}
                >
                  <AlertCircle
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      selectedPatient.allergies.length > 0 ? 'text-red-700' : 'text-slate-400'
                    }`}
                  />
                  <div>
                    <p className="text-xs font-semibold text-slate-700">Allergies déclarées</p>
                    <p
                      className={`mt-0.5 text-sm ${
                        selectedPatient.allergies.length > 0
                          ? 'text-red-800 font-semibold'
                          : 'text-slate-500'
                      }`}
                    >
                      {selectedPatient.allergies.length > 0
                        ? selectedPatient.allergies.join(', ')
                        : 'Aucune allergie connue'}
                    </p>
                  </div>
                </div>
              </section>

              {/* Calculateur FCFA — Ambre Officine / Caisse */}
              {selectedDoctor && (
                <section className="space-y-3">
                  <h3 className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                    <Banknote className="w-3.5 h-3.5" />
                    Estimation consultation ({selectedDoctor.fullName})
                  </h3>
                  <div className="border border-amber-200/80 bg-amber-50/30 rounded-lg grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-amber-200/70 text-sm">
                    <div className="p-3.5">
                      <p className="text-xs text-slate-500">Tarif de base</p>
                      <p className="mt-1 font-mono tabular-nums font-semibold text-[#0B2239]">
                        {formatFcfa(feeFcfa)}
                      </p>
                    </div>
                    <div className="p-3.5">
                      <p className="text-xs text-slate-500">
                        Part assurance ({selectedPatient.coverageRate} %)
                      </p>
                      <p className="mt-1 font-mono tabular-nums font-semibold text-emerald-700">
                        {formatFcfa(coveredFcfa)}
                      </p>
                    </div>
                    <div className="p-3.5">
                      <p className="text-xs text-slate-500">Reste à payer</p>
                      <p className="mt-1 font-mono tabular-nums font-bold text-amber-800">
                        {formatFcfa(patientDueFcfa)}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {/* Volet Médical Confidentiel — Teal & Indigo Médical */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-teal-800 flex items-center gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5" />
                    Volet médical &amp; diagnostics
                  </h3>

                  {canAccessMedical && !loadingMedical && !editingMedical && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPrintablePayload({
                            type: 'medical',
                            patient: selectedPatient,
                            medical: medicalRecord,
                            doctor: selectedDoctor,
                            consultations: consultationsList.filter(
                              (c) => c.patientId === selectedPatient.id,
                            ),
                            operations: operationsList.filter(
                              (op) => op.patientId === selectedPatient.id,
                            ),
                            gateEntries: gateEntriesList,
                            ordonnances: ordonnancesList.filter(
                              (o) => o.patientId === selectedPatient.id,
                            ),
                            devis: devisList.filter((d) => d.patientId === selectedPatient.id),
                            factures: facturesList.filter(
                              (f) => f.patientId === selectedPatient.id,
                            ),
                            actorName: actorDisplayName,
                          })
                        }
                        className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimer médical</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const medPayload: PrintableDocumentPayload = {
                            type: 'medical',
                            patient: selectedPatient,
                            medical: medicalRecord,
                            doctor: selectedDoctor,
                            consultations: consultationsList.filter(
                              (c) => c.patientId === selectedPatient.id,
                            ),
                            operations: operationsList.filter(
                              (op) => op.patientId === selectedPatient.id,
                            ),
                            gateEntries: gateEntriesList,
                            ordonnances: ordonnancesList.filter(
                              (o) => o.patientId === selectedPatient.id,
                            ),
                            devis: devisList.filter((d) => d.patientId === selectedPatient.id),
                            factures: facturesList.filter(
                              (f) => f.patientId === selectedPatient.id,
                            ),
                            actorName: actorDisplayName,
                          };
                          triggerDirectPdfDownload(medPayload, clinicMeta);
                          logExportAudit('pdf', medPayload);
                        }}
                        className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF médical</span>
                      </button>
                      {canWriteMedical && (
                        <button
                          type="button"
                          onClick={() => setEditingMedical(true)}
                          className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                        >
                          {medicalRecord ? 'Mettre à jour' : 'Saisir le dossier médical'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {!canAccessMedical ? (
                  <div className="border border-slate-200 bg-slate-50 rounded-lg p-4 flex items-start gap-3">
                    <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    <div className="text-xs text-slate-600 leading-relaxed">
                      <p className="font-semibold text-slate-800">
                        Accès restreint par les règles Firestore
                      </p>
                      <p className="mt-1">
                        Les diagnostics, antécédents et notes cliniques sont strictement réservés aux
                        médecins, infirmiers et à l’administrateur. Le poste{' '}
                        {isCashier ? 'Caissier' : 'Accueil'} ne peut pas consulter ces données.
                      </p>
                    </div>
                  </div>
                ) : loadingMedical ? (
                  <div className="h-28 bg-slate-100 rounded-lg animate-pulse" />
                ) : editingMedical ? (
                  <form
                    onSubmit={(e) => void handleSaveMedical(e)}
                    className="border border-slate-200 rounded-lg p-4 space-y-4"
                  >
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
                        Antécédents / Pathologies chroniques
                      </label>
                      <input
                        type="text"
                        maxLength={500}
                        value={chronicConditions}
                        onChange={(e) => setChronicConditions(e.target.value)}
                        placeholder="Ex. : HTA contrôlée, asthme léger…"
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Diagnostic actuel
                      </label>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={currentDiagnosis}
                        onChange={(e) => setCurrentDiagnosis(e.target.value)}
                        placeholder="Diagnostic clinique principal…"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Notes cliniques &amp; conduite à tenir
                      </label>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={clinicalNotes}
                        onChange={(e) => setClinicalNotes(e.target.value)}
                        placeholder="Observations, prescriptions, prochain rendez-vous…"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div className="flex justify-end gap-3">
                      <button
                        type="button"
                        onClick={() => setEditingMedical(false)}
                        className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Annuler
                      </button>
                      <button
                        type="submit"
                        disabled={savingMedical}
                        className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                      >
                        {savingMedical ? 'Enregistrement…' : 'Enregistrer volet médical'}
                      </button>
                    </div>
                  </form>
                ) : medicalRecord ? (
                  <div className="border border-teal-200 bg-teal-50/30 rounded-lg p-4 space-y-3 text-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 text-red-800 font-mono font-bold text-sm flex items-center justify-center shrink-0">
                          {medicalRecord.bloodGroup || '—'}
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Groupe sanguin</p>
                          <p className="font-mono font-semibold text-[#0B2239]">
                            {medicalRecord.bloodGroup || 'Non renseigné'}
                          </p>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Dernière consultation</p>
                        <p className="font-medium text-[#0B2239]">
                          {formatDateFr(medicalRecord.lastConsultationDate)}
                        </p>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Antécédents chroniques</p>
                      <p className="text-slate-800">
                        {medicalRecord.chronicConditions || 'Aucun renseigné'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Diagnostic actuel</p>
                      <p className="font-semibold text-[#0B2239]">
                        {medicalRecord.currentDiagnosis || 'Aucun diagnostic saisi'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Notes cliniques</p>
                      <p className="text-slate-700 whitespace-pre-wrap">
                        {medicalRecord.clinicalNotes || '—'}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500 pt-2 border-t border-teal-200/60">
                      Dernière mise à jour par {medicalRecord.updatedByName}
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg p-4 text-xs text-slate-500 flex items-center justify-between">
                    <span>Aucun volet médical renseigné pour ce patient.</span>
                    {canWriteMedical && (
                      <button
                        type="button"
                        onClick={() => setEditingMedical(true)}
                        className="font-medium text-teal-700 hover:underline cursor-pointer"
                      >
                        Créer maintenant
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Pièces imprimables liées au patient : Devis, Factures & Ordonnances */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-[#0B2239] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-teal-700" />
                  Devis, factures &amp; ordonnances liés
                </h3>

                {patientDevis.length === 0 &&
                patientFactures.length === 0 &&
                (!canAccessMedical || patientOrdonnances.length === 0) ? (
                  <div className="border border-[#DDE7EA] rounded-lg p-4 text-xs text-slate-500 bg-[#F9FCFC]">
                    Aucun devis, facture ou ordonnance enregistré pour ce patient pour le moment.
                    Utilisez l’onglet Documents pour en émettre un.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {patientDevis.map((dev) => (
                      <div
                        key={dev.id}
                        className="border border-[#DDE7EA] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0B2239]">
                            Devis <span className="font-mono">{dev.quoteNumber}</span> ·{' '}
                            <span className="text-amber-700">{DEVIS_STATUS_LABELS[dev.status]}</span>
                          </p>
                          <p className="text-slate-500 font-mono tabular-nums">
                            Part patient : {formatFcfa(dev.patientShareFcfa)} · Valable jusqu’au{' '}
                            {formatDateFr(dev.validUntil)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPrintablePayload({
                                type: 'devis',
                                devis: dev,
                                patient: selectedPatient,
                              })
                            }
                            className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Imprimer</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const p: PrintableDocumentPayload = {
                                type: 'devis',
                                devis: dev,
                                patient: selectedPatient,
                              };
                              triggerDirectPdfDownload(p, clinicMeta);
                              logExportAudit('pdf', p);
                            }}
                            className="min-h-[32px] px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        </div>
                      </div>
                    ))}

                    {patientFactures.map((fac) => (
                      <div
                        key={fac.id}
                        className="border border-[#DDE7EA] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0B2239]">
                            Facture <span className="font-mono">{fac.invoiceNumber}</span> ·{' '}
                            <span className="text-emerald-700">
                              {PAYMENT_STATUS_LABELS[fac.paymentStatus]}
                            </span>
                          </p>
                          <p className="text-slate-500 font-mono tabular-nums">
                            Net patient : {formatFcfa(fac.patientShareFcfa)} · Payé :{' '}
                            {formatFcfa(fac.amountPaidFcfa)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPrintablePayload({
                                type: 'facture',
                                facture: fac,
                                patient: selectedPatient,
                              })
                            }
                            className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Imprimer</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const p: PrintableDocumentPayload = {
                                type: 'facture',
                                facture: fac,
                                patient: selectedPatient,
                              };
                              triggerDirectPdfDownload(p, clinicMeta);
                              logExportAudit('pdf', p);
                            }}
                            className="min-h-[32px] px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        </div>
                      </div>
                    ))}

                    {canAccessMedical &&
                      patientOrdonnances.map((ord) => (
                        <div
                          key={ord.id}
                          className="border border-teal-200/80 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-teal-50/30"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0B2239]">
                              Ordonnance <span className="font-mono">{ord.prescriptionNumber}</span>
                            </p>
                            <p className="text-slate-600">
                              {ord.doctorName} · {formatDateFr(ord.prescribedDate)} ·{' '}
                              {ord.medications.length} médicament(s)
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
                              className="min-h-[32px] px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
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
                              className="min-h-[32px] px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Modale Création / Édition Administrative Patient */}
      {adminModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h2 className="text-base font-semibold text-slate-900">
                {editingPatient
                  ? `Modifier ${editingPatient.fullName}`
                  : 'Nouveau dossier patient'}
              </h2>
              <button
                type="button"
                onClick={() => setAdminModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSavePatient(e)} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prénom *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nom *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date de naissance *
                  </label>
                  <input
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sexe *
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="M">M</option>
                    <option value="F">F</option>
                    <option value="Autre">Autre</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Téléphone
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Adresse / Quartier
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Personne à prévenir
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tél. d’urgence
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={emergencyContactPhone}
                    onChange={(e) => setEmergencyContactPhone(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assurance / Mutuelle
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={insuranceProvider}
                    onChange={(e) => setInsuranceProvider(e.target.value)}
                    placeholder="Ex. : CAMU Congo, AGC Santé, Aucune"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    N° Police
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={insurancePolicyNumber}
                    onChange={(e) => setInsurancePolicyNumber(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Couverture (%) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={coverageRate}
                    onChange={(e) => setCoverageRate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Allergies (séparées par des virgules)
                </label>
                <input
                  type="text"
                  value={allergiesText}
                  onChange={(e) => setAllergiesText(e.target.value)}
                  placeholder="Ex. : Pénicilline, Arachides"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Médecin traitant *
                </label>
                {doctors.length > 0 ? (
                  <select
                    required
                    value={primaryDoctorId}
                    onChange={(e) => setPrimaryDoctorId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="" disabled>
                      Sélectionner un médecin…
                    </option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName} — {d.specialty} ({formatFcfa(d.consultationFeeFcfa)})
                      </option>
                    ))}
                  </select>
                ) : effectiveRole === 'admin' ? (
                  <div className="border border-slate-200 bg-slate-50 rounded-lg p-3.5 space-y-3">
                    <p className="text-xs text-slate-600">
                      Aucun médecin n’est encore enregistré. Créez le premier médecin traitant en
                      même temps :
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={inlineDoctorName}
                        onChange={(e) => setInlineDoctorName(e.target.value)}
                        placeholder="Nom du médecin (ex. Dr. Moukouyou)"
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={inlineDoctorSpecialty}
                        onChange={(e) => setInlineDoctorSpecialty(e.target.value)}
                        placeholder="Spécialité"
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={inlineDoctorReg}
                        onChange={(e) => setInlineDoctorReg(e.target.value)}
                        placeholder="N° Ordre"
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="number"
                        min={0}
                        max={2000000}
                        step={500}
                        required
                        value={inlineDoctorFee}
                        onChange={(e) => setInlineDoctorFee(e.target.value)}
                        placeholder="Tarif FCFA"
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Aucun médecin traitant n’est encore enregistré. Demandez à l’administrateur
                    d’en ajouter un dans l’onglet Médecins avant de créer un patient.
                  </p>
                )}
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submittingAdmin}
                  className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {submittingAdmin ? 'Enregistrement…' : 'Enregistrer le dossier'}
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
