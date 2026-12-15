import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Banknote,
  BedDouble,
  CalendarClock,
  ClipboardList,
  DoorOpen,
  ExternalLink,
  FileHeart,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Pill,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { MEDICAL_ROLE_COLORS } from '../lib/medicalTheme';
import { useAuth } from '../contexts/AuthContext';
import {
  Appointment,
  CashSession,
  CashTransaction,
  Clinic,
  Devis,
  Doctor,
  Facture,
  GateEntry,
  Hospitalization,
  LabExam,
  MedicalConsultation,
  MedicalOperation,
  Ordonnance,
  Patient,
  PharmacyItem,
  ROLE_LABELS,
  ServiceModuleId,
  UserRole,
} from '../types/clinic';
import { ClinicLogoMark } from './MedicalBrand';
import { DashboardModule, DashboardTargetTab } from './DashboardModule';
import { GateModule } from './GateModule';
import { PatientsModule } from './PatientsModule';
import { AppointmentsModule } from './AppointmentsModule';
import { MedicalRecordModule } from './MedicalRecordModule';
import { LabModule } from './LabModule';
import { PharmacyModule } from './PharmacyModule';
import { HospitalizationModule } from './HospitalizationModule';
import { CaisseModule } from './CaisseModule';
import { DoctorsModule } from './DoctorsModule';
import { DocumentsModule } from './DocumentsModule';
import { AdminRolesModule } from './AdminRolesModule';
import { AuditLogModule } from './AuditLogModule';
import { DeleteClinicModal } from './DeleteClinicModal';

type NavTab = 'dashboard' | DashboardTargetTab;

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard },
  { id: 'guerite', label: 'Guérite', shortLabel: 'Guérite', icon: DoorOpen },
  { id: 'patients', label: 'Patients', shortLabel: 'Patients', icon: Users },
  { id: 'rendez_vous', label: 'Rendez-vous', shortLabel: 'RDV', icon: CalendarClock },
  { id: 'dossier_medical', label: 'Dossier médical', shortLabel: 'Médical', icon: FileHeart },
  { id: 'laboratoire', label: 'Laboratoire', shortLabel: 'Labo', icon: FlaskConical },
  { id: 'pharmacie', label: 'Pharmacie', shortLabel: 'Pharmacie', icon: Pill },
  { id: 'hospitalisation', label: 'Hospitalisation', shortLabel: 'Lits', icon: BedDouble },
  { id: 'caisse', label: 'Caisse & Encaissements', shortLabel: 'Caisse', icon: Banknote },
  { id: 'documents', label: 'Devis, Factures & Ordo', shortLabel: 'Docs', icon: FileText },
  { id: 'medecins', label: 'Médecins', shortLabel: 'Médecins', icon: Stethoscope },
  { id: 'roles', label: 'Utilisateurs & Rôles', shortLabel: 'Rôles', icon: UserCog },
  { id: 'audit', label: 'Journal d’audit', shortLabel: 'Journal', icon: ClipboardList },
];

export function ClinicWorkspace() {
  const {
    firebaseUser,
    userAccount,
    clinic,
    clinicId,
    effectiveRole,
    effectiveServices,
    isActiveAccount,
    canCreateClinic,
    managedClinics,
    switchingClinic,
    switchClinic,
    deletingClinicId,
    sessionLocked,
    lockReason,
    unlockError,
    unlocking,
    inactivityMinutes,
    lockSession,
    unlockSessionWithGoogle,
    unlockSessionWithPassword,
    signOut,
  } = useAuth();
  const [unlockPassword, setUnlockPassword] = useState('');

  useEffect(() => {
    if (!sessionLocked) {
      setUnlockPassword('');
    }
  }, [sessionLocked]);

  const allowedTabs = useMemo<NavTab[]>(() => {
    if (effectiveRole === 'aucun' || !isActiveAccount) return [];
    const hasFullVisibility =
      effectiveRole === 'admin' || effectiveRole === 'directeur_general';
    const base = effectiveServices.filter((s): s is NavTab =>
      hasFullVisibility ? true : s !== 'roles' && s !== 'audit',
    );
    return hasFullVisibility
      ? Array.from(new Set<NavTab>([...base, 'roles', 'audit']))
      : base;
  }, [effectiveRole, effectiveServices, isActiveAccount]);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (effectiveRole === 'guerite') return 'guerite';
    if (effectiveRole === 'caissier') return 'caisse';
    return 'dashboard';
  });

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [allowedTabs, activeTab]);

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [devisList, setDevisList] = useState<Devis[]>([]);
  const [facturesList, setFacturesList] = useState<Facture[]>([]);
  const [ordonnancesList, setOrdonnancesList] = useState<Ordonnance[]>([]);
  const [consultationsList, setConsultationsList] = useState<MedicalConsultation[]>([]);
  const [operationsList, setOperationsList] = useState<MedicalOperation[]>([]);
  const [gateEntriesList, setGateEntriesList] = useState<GateEntry[]>([]);
  const [appointmentsList, setAppointmentsList] = useState<Appointment[]>([]);
  const [labExamsList, setLabExamsList] = useState<LabExam[]>([]);
  const [pharmacyItemsList, setPharmacyItemsList] = useState<PharmacyItem[]>([]);
  const [hospitalizationsList, setHospitalizationsList] = useState<Hospitalization[]>([]);
  const [cashSessions, setCashSessions] = useState<CashSession[]>([]);
  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>([]);
  const [loadingClinical, setLoadingClinical] = useState(true);
  const [externalSelectedPatient, setExternalSelectedPatient] = useState<Patient | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(null);
  const [deleteClinicTarget, setDeleteClinicTarget] = useState<Clinic | null>(null);
  const [deletedClinicNotice, setDeletedClinicNotice] = useState<string | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    setExternalSelectedPatient(null);
    setDoctors([]);
    setPatients([]);
    setDevisList([]);
    setFacturesList([]);
    setOrdonnancesList([]);
    setConsultationsList([]);
    setOperationsList([]);
    setGateEntriesList([]);
    setAppointmentsList([]);
    setLabExamsList([]);
    setPharmacyItemsList([]);
    setHospitalizationsList([]);
    setCashSessions([]);
    setCashTransactions([]);
  }, [clinicId]);

  // Surveillance d'inactivité : avertissement à T-60s puis verrouillage automatique avec purge mémoire
  useEffect(() => {
    if (sessionLocked || !isActiveAccount) {
      setIdleWarningSeconds(null);
      return;
    }

    lastActivityRef.current = Date.now();
    const timeoutMs = Math.max(1, inactivityMinutes) * 60_000;

    const markActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current > 1000) {
        lastActivityRef.current = now;
        setIdleWarningSeconds((prev) => (prev !== null ? null : prev));
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'pointerdown',
      'scroll',
      'touchstart',
    ];
    for (const ev of events) {
      window.addEventListener(ev, markActivity, { passive: true });
    }

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = timeoutMs - elapsed;
      if (remaining <= 0) {
        setIdleWarningSeconds(null);
        lockSession('inactivity');
      } else if (remaining <= 60_000) {
        setIdleWarningSeconds(Math.ceil(remaining / 1000));
      } else {
        setIdleWarningSeconds((prev) => (prev !== null ? null : prev));
      }
    }, 5000);

    return () => {
      window.clearInterval(timer);
      for (const ev of events) {
        window.removeEventListener(ev, markActivity);
      }
    };
  }, [sessionLocked, isActiveAccount, inactivityMinutes, lockSession]);

  useEffect(() => {
    if (!firebaseUser || !isActiveAccount || !clinicId || effectiveRole === 'guerite' || sessionLocked) {
      setDoctors([]);
      setPatients([]);
      setDevisList([]);
      setFacturesList([]);
      setOrdonnancesList([]);
      setConsultationsList([]);
      setOperationsList([]);
      setGateEntriesList([]);
      setAppointmentsList([]);
      setLabExamsList([]);
      setPharmacyItemsList([]);
      setHospitalizationsList([]);
      setCashSessions([]);
      setCashTransactions([]);
      setLoadingClinical(false);
      return;
    }

    const hasSvc = (s: ServiceModuleId) => effectiveServices.includes(s);
    const roleIn = (roles: UserRole[]) => roles.includes(effectiveRole);
    const isDirectorGeneral = effectiveRole === 'directeur_general';

    const canReadDoctors =
      isDirectorGeneral ||
      (hasSvc('medecins') &&
        roleIn(['admin', 'accueil', 'medecin', 'infirmier', 'caissier', 'laborantin'])) ||
      (hasSvc('patients') &&
        roleIn(['admin', 'accueil', 'medecin', 'infirmier', 'caissier', 'laborantin'])) ||
      (hasSvc('rendez_vous') && roleIn(['admin', 'accueil', 'medecin', 'infirmier'])) ||
      (hasSvc('laboratoire') && roleIn(['admin', 'medecin', 'infirmier', 'laborantin'])) ||
      (hasSvc('hospitalisation') && roleIn(['admin', 'medecin', 'infirmier'])) ||
      (hasSvc('dossier_medical') && roleIn(['admin', 'medecin', 'infirmier'])) ||
      (hasSvc('caisse') && roleIn(['admin', 'caissier'])) ||
      (hasSvc('documents') && roleIn(['admin', 'accueil', 'caissier', 'medecin', 'infirmier']));

    const canReadPatients =
      isDirectorGeneral ||
      (hasSvc('patients') &&
        roleIn([
          'admin',
          'accueil',
          'medecin',
          'infirmier',
          'caissier',
          'laborantin',
          'pharmacien',
        ])) ||
      (hasSvc('laboratoire') && roleIn(['admin', 'medecin', 'infirmier', 'laborantin'])) ||
      (hasSvc('pharmacie') && roleIn(['admin', 'medecin', 'infirmier', 'pharmacien'])) ||
      (hasSvc('rendez_vous') && roleIn(['admin', 'accueil', 'medecin', 'infirmier'])) ||
      (hasSvc('dossier_medical') && roleIn(['admin', 'medecin', 'infirmier'])) ||
      (hasSvc('hospitalisation') && roleIn(['admin', 'medecin', 'infirmier'])) ||
      (hasSvc('caisse') && roleIn(['admin', 'caissier'])) ||
      (hasSvc('documents') &&
        roleIn(['admin', 'accueil', 'caissier', 'medecin', 'infirmier', 'pharmacien'])) ||
      (hasSvc('medecins') && roleIn(['admin', 'accueil', 'medecin', 'infirmier', 'caissier']));

    const canReadBilling =
      isDirectorGeneral ||
      (hasSvc('caisse') && roleIn(['admin', 'caissier'])) ||
      (hasSvc('documents') && roleIn(['admin', 'accueil', 'caissier', 'medecin', 'infirmier'])) ||
      (hasSvc('dossier_medical') && roleIn(['admin', 'medecin', 'infirmier']));

    const canReadCaisse =
      isDirectorGeneral || (hasSvc('caisse') && roleIn(['admin', 'caissier']));

    const canReadOrdonnances =
      isDirectorGeneral ||
      (hasSvc('documents') && roleIn(['admin', 'medecin', 'infirmier', 'pharmacien'])) ||
      (hasSvc('dossier_medical') && roleIn(['admin', 'medecin', 'infirmier'])) ||
      (hasSvc('pharmacie') && roleIn(['admin', 'medecin', 'infirmier', 'pharmacien']));

    const canReadClinicalRecords =
      isDirectorGeneral ||
      ((hasSvc('dossier_medical') || hasSvc('patients')) &&
        roleIn(['admin', 'medecin', 'infirmier']));

    const canReadGateEntries =
      isDirectorGeneral ||
      (hasSvc('guerite') && roleIn(['admin', 'guerite', 'accueil', 'medecin', 'infirmier'])) ||
      (hasSvc('dossier_medical') && roleIn(['admin', 'medecin', 'infirmier']));

    const canReadAppointments =
      isDirectorGeneral ||
      (hasSvc('rendez_vous') && roleIn(['admin', 'accueil', 'medecin', 'infirmier', 'caissier']));

    const canReadLab =
      isDirectorGeneral ||
      (hasSvc('laboratoire') && roleIn(['admin', 'medecin', 'infirmier', 'laborantin'])) ||
      (hasSvc('dossier_medical') && roleIn(['admin', 'medecin', 'infirmier']));

    const canReadPharmacy =
      isDirectorGeneral ||
      (hasSvc('caisse') && roleIn(['admin', 'caissier'])) ||
      (hasSvc('pharmacie') &&
        roleIn(['admin', 'medecin', 'infirmier', 'pharmacien', 'accueil', 'caissier']));

    const canReadHospitalizations =
      isDirectorGeneral ||
      ((hasSvc('hospitalisation') || hasSvc('dossier_medical')) &&
        roleIn(['admin', 'medecin', 'infirmier']));

    setLoadingClinical(canReadPatients);

    let unsubDocs: (() => void) | undefined;
    let unsubPatients: (() => void) | undefined;
    let unsubDevis: (() => void) | undefined;
    let unsubFactures: (() => void) | undefined;
    let unsubAppointments: (() => void) | undefined;
    let unsubPharmacy: (() => void) | undefined;
    let unsubOrdonnances: (() => void) | undefined;
    let unsubConsultations: (() => void) | undefined;
    let unsubOperations: (() => void) | undefined;
    let unsubGateEntries: (() => void) | undefined;
    let unsubLabExams: (() => void) | undefined;
    let unsubHospitalizations: (() => void) | undefined;
    let unsubCashSessions: (() => void) | undefined;
    let unsubCashTransactions: (() => void) | undefined;

    if (canReadDoctors) {
      const doctorsPath = `clinics/${clinicId}/doctors`;
      const qDocs = query(
        collection(db, 'clinics', clinicId, 'doctors'),
        orderBy('fullName', 'asc'),
        limit(100),
      );
      unsubDocs = onSnapshot(
        qDocs,
        (snap) => {
          setDoctors(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                fullName: data.fullName,
                specialty: data.specialty,
                registrationNumber: data.registrationNumber,
                phone: data.phone ?? '',
                consultationFeeFcfa: Number(data.consultationFeeFcfa) || 0,
                availability: data.availability,
                linkedUserId: data.linkedUserId ?? '',
                photoDataUrl: data.photoDataUrl ?? '',
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, doctorsPath);
        },
      );
    } else {
      setDoctors([]);
    }

    if (canReadPatients) {
      const patientsPath = `clinics/${clinicId}/patients`;
      const qPatients = query(
        collection(db, 'clinics', clinicId, 'patients'),
        orderBy('fullName', 'asc'),
        limit(200),
      );
      unsubPatients = onSnapshot(
        qPatients,
        (snap) => {
          setPatients(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                patientCode: data.patientCode,
                firstName: data.firstName,
                lastName: data.lastName,
                fullName: data.fullName,
                dateOfBirth: data.dateOfBirth,
                gender: data.gender,
                phone: data.phone ?? '',
                address: data.address ?? '',
                emergencyContactName: data.emergencyContactName ?? '',
                emergencyContactPhone: data.emergencyContactPhone ?? '',
                insuranceProvider: data.insuranceProvider ?? 'Aucune',
                insurancePolicyNumber: data.insurancePolicyNumber ?? '',
                coverageRate: Number(data.coverageRate) || 0,
                allergies: Array.isArray(data.allergies) ? data.allergies : [],
                primaryDoctorId: data.primaryDoctorId,
                primaryDoctorName: data.primaryDoctorName,
                createdByUid: data.createdByUid,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
          setLoadingClinical(false);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, patientsPath);
        },
      );
    } else {
      setPatients([]);
      setLoadingClinical(false);
    }

    if (canReadBilling) {
      const devisPath = `clinics/${clinicId}/devis`;
      const qDevis = query(
        collection(db, 'clinics', clinicId, 'devis'),
        orderBy('createdAt', 'desc'),
        limit(150),
      );
      unsubDevis = onSnapshot(
        qDevis,
        (snap) => {
          setDevisList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                quoteNumber: data.quoteNumber,
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                insuranceProvider: data.insuranceProvider ?? 'Aucune',
                coverageRate: Number(data.coverageRate) || 0,
                items: Array.isArray(data.items) ? data.items : [],
                subtotalFcfa: Number(data.subtotalFcfa) || 0,
                insuranceShareFcfa: Number(data.insuranceShareFcfa) || 0,
                patientShareFcfa: Number(data.patientShareFcfa) || 0,
                status: data.status,
                validUntil: data.validUntil,
                notes: data.notes ?? '',
                createdByUid: data.createdByUid,
                createdByName: data.createdByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, devisPath);
        },
      );

      const facturesPath = `clinics/${clinicId}/factures`;
      const qFactures = query(
        collection(db, 'clinics', clinicId, 'factures'),
        orderBy('createdAt', 'desc'),
        limit(150),
      );
      unsubFactures = onSnapshot(
        qFactures,
        (snap) => {
          setFacturesList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                invoiceNumber: data.invoiceNumber,
                quoteId: data.quoteId ?? '',
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                insuranceProvider: data.insuranceProvider ?? 'Aucune',
                coverageRate: Number(data.coverageRate) || 0,
                items: Array.isArray(data.items) ? data.items : [],
                subtotalFcfa: Number(data.subtotalFcfa) || 0,
                insuranceShareFcfa: Number(data.insuranceShareFcfa) || 0,
                patientShareFcfa: Number(data.patientShareFcfa) || 0,
                amountPaidFcfa: Number(data.amountPaidFcfa) || 0,
                balanceDueFcfa: Number(data.balanceDueFcfa) || 0,
                paymentMethod: data.paymentMethod,
                paymentStatus: data.paymentStatus,
                issuedDate: data.issuedDate,
                notes: data.notes ?? '',
                createdByUid: data.createdByUid,
                createdByName: data.createdByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, facturesPath);
        },
      );
    } else {
      setDevisList([]);
      setFacturesList([]);
    }

    if (canReadAppointments) {
      const appointmentsPath = `clinics/${clinicId}/appointments`;
      const qAppointments = query(
        collection(db, 'clinics', clinicId, 'appointments'),
        orderBy('appointmentDate', 'desc'),
        limit(150),
      );
      unsubAppointments = onSnapshot(
        qAppointments,
        (snap) => {
          setAppointmentsList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                doctorId: data.doctorId,
                doctorName: data.doctorName,
                appointmentDate: data.appointmentDate,
                appointmentTime: data.appointmentTime ?? '09:00',
                visitType: data.visitType ?? 'consultation',
                reason: data.reason ?? '',
                status: data.status ?? 'planifie',
                notes: data.notes ?? '',
                createdByUid: data.createdByUid,
                createdByName: data.createdByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, appointmentsPath);
        },
      );
    } else {
      setAppointmentsList([]);
    }

    if (canReadPharmacy) {
      const pharmacyPath = `clinics/${clinicId}/pharmacyItems`;
      const qPharmacy = query(
        collection(db, 'clinics', clinicId, 'pharmacyItems'),
        orderBy('name', 'asc'),
        limit(200),
      );
      unsubPharmacy = onSnapshot(
        qPharmacy,
        (snap) => {
          setPharmacyItemsList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                sku: data.sku ?? '',
                name: data.name ?? '',
                category: data.category ?? 'comprime',
                dosageForm: data.dosageForm ?? '',
                unit: data.unit ?? 'Boîte',
                stockQuantity: Number(data.stockQuantity) || 0,
                minThreshold: Number(data.minThreshold) || 0,
                unitPriceFcfa: Number(data.unitPriceFcfa) || 0,
                batchNumber: data.batchNumber ?? '',
                expiryDate: data.expiryDate ?? '',
                updatedByUid: data.updatedByUid ?? '',
                updatedByName: data.updatedByName ?? '',
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, pharmacyPath);
        },
      );
    } else {
      setPharmacyItemsList([]);
    }

    if (canReadOrdonnances) {
      const ordoPath = `clinics/${clinicId}/ordonnances`;
      const qOrdo = query(
        collection(db, 'clinics', clinicId, 'ordonnances'),
        orderBy('createdAt', 'desc'),
        limit(150),
      );
      unsubOrdonnances = onSnapshot(
        qOrdo,
        (snap) => {
          setOrdonnancesList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                prescriptionNumber: data.prescriptionNumber,
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                doctorId: data.doctorId,
                doctorName: data.doctorName,
                doctorRegNumber: data.doctorRegNumber,
                medications: Array.isArray(data.medications) ? data.medications : [],
                recommendations: data.recommendations ?? '',
                prescribedDate: data.prescribedDate,
                createdByUid: data.createdByUid,
                createdByName: data.createdByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, ordoPath);
        },
      );
    } else {
      setOrdonnancesList([]);
    }

    if (canReadClinicalRecords) {
      const consultPath = `clinics/${clinicId}/medicalConsultations`;
      const qConsults = query(
        collection(db, 'clinics', clinicId, 'medicalConsultations'),
        orderBy('consultationDate', 'desc'),
        limit(200),
      );
      unsubConsultations = onSnapshot(
        qConsults,
        (snap) => {
          setConsultationsList(
            snap.docs.map((d) => {
              const data = d.data();
              const v = data.vitals ?? {};
              return {
                id: d.id,
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                doctorId: data.doctorId,
                doctorName: data.doctorName,
                consultationDate: data.consultationDate,
                chiefComplaint: data.chiefComplaint ?? '',
                vitals: {
                  temperatureC: Number(v.temperatureC) || 37,
                  bloodPressure: String(v.bloodPressure ?? ''),
                  heartRateBpm: Number(v.heartRateBpm) || 0,
                  weightKg: Number(v.weightKg) || 0,
                  heightCm: Number(v.heightCm) || 0,
                  spo2Percent: Number(v.spo2Percent) || 0,
                },
                clinicalExam: data.clinicalExam ?? '',
                diagnosis: data.diagnosis ?? '',
                examsRequested: data.examsRequested ?? '',
                treatmentPlan: data.treatmentPlan ?? '',
                nextAppointmentDate: data.nextAppointmentDate ?? '',
                recordedByUid: data.recordedByUid,
                recordedByName: data.recordedByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, consultPath);
        },
      );

      const opsPath = `clinics/${clinicId}/medicalOperations`;
      const qOps = query(
        collection(db, 'clinics', clinicId, 'medicalOperations'),
        orderBy('operationDate', 'desc'),
        limit(250),
      );
      unsubOperations = onSnapshot(
        qOps,
        (snap) => {
          setOperationsList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                stage: data.stage,
                title: data.title,
                operationDate: data.operationDate,
                operationTime: data.operationTime ?? '08:00',
                serviceUnit: data.serviceUnit ?? '',
                performerName: data.performerName ?? '',
                performerRole: data.performerRole ?? 'medecin',
                details: data.details ?? '',
                outcome: data.outcome ?? '',
                status: data.status ?? 'termine',
                recordedByUid: data.recordedByUid,
                recordedByName: data.recordedByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, opsPath);
        },
      );
    } else {
      setConsultationsList([]);
      setOperationsList([]);
    }

    if (canReadGateEntries) {
      const gatePath = `clinics/${clinicId}/gateEntries`;
      const qGate = query(
        collection(db, 'clinics', clinicId, 'gateEntries'),
        orderBy('entryAt', 'desc'),
        limit(150),
      );
      unsubGateEntries = onSnapshot(
        qGate,
        (snap) => {
          setGateEntriesList(
            snap.docs.map((d) => {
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
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, gatePath);
        },
      );
    } else {
      setGateEntriesList([]);
    }

    if (canReadLab) {
      const labPath = `clinics/${clinicId}/labExams`;
      const qLab = query(
        collection(db, 'clinics', clinicId, 'labExams'),
        orderBy('requestedDate', 'desc'),
        limit(150),
      );
      unsubLabExams = onSnapshot(
        qLab,
        (snap) => {
          setLabExamsList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                examCode: data.examCode ?? '',
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                doctorId: data.doctorId,
                doctorName: data.doctorName,
                category: data.category ?? 'biologie',
                examName: data.examName ?? '',
                sampleType: data.sampleType ?? '',
                priceFcfa: Number(data.priceFcfa) || 0,
                requestedDate: data.requestedDate,
                status: data.status ?? 'demande',
                resultSummary: data.resultSummary ?? '',
                referenceRange: data.referenceRange ?? '',
                interpretation: data.interpretation ?? 'en_attente',
                completedDate: data.completedDate ?? '',
                performedByName: data.performedByName ?? '',
                recordedByUid: data.recordedByUid,
                recordedByName: data.recordedByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, labPath);
        },
      );
    } else {
      setLabExamsList([]);
    }

    if (canReadHospitalizations) {
      const hospPath = `clinics/${clinicId}/hospitalizations`;
      const qHosp = query(
        collection(db, 'clinics', clinicId, 'hospitalizations'),
        orderBy('admissionDate', 'desc'),
        limit(150),
      );
      unsubHospitalizations = onSnapshot(
        qHosp,
        (snap) => {
          setHospitalizationsList(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                stayCode: data.stayCode ?? '',
                patientId: data.patientId,
                patientCode: data.patientCode,
                patientName: data.patientName,
                doctorId: data.doctorId,
                doctorName: data.doctorName,
                ward: data.ward ?? '',
                roomNumber: data.roomNumber ?? '',
                bedNumber: data.bedNumber ?? '',
                dailyRateFcfa: Number(data.dailyRateFcfa) || 0,
                admissionDate: data.admissionDate,
                expectedDischargeDate: data.expectedDischargeDate ?? '',
                dischargeDate: data.dischargeDate ?? '',
                admissionReason: data.admissionReason ?? '',
                dischargeSummary: data.dischargeSummary ?? '',
                status: data.status ?? 'hospitalise',
                recordedByUid: data.recordedByUid,
                recordedByName: data.recordedByName,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, hospPath);
        },
      );
    } else {
      setHospitalizationsList([]);
    }

    if (canReadCaisse) {
      const cashSessionsPath = `clinics/${clinicId}/cashSessions`;
      const qCashSessions = query(
        collection(db, 'clinics', clinicId, 'cashSessions'),
        orderBy('createdAt', 'desc'),
        limit(100),
      );
      unsubCashSessions = onSnapshot(
        qCashSessions,
        (snap) => {
          setCashSessions(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                sessionCode: data.sessionCode ?? '',
                sessionDate: data.sessionDate ?? '',
                status: data.status ?? 'ouverte',
                cashierUid: data.cashierUid ?? '',
                cashierName: data.cashierName ?? '',
                openingFloatFcfa: Number(data.openingFloatFcfa) || 0,
                cashInFcfa: Number(data.cashInFcfa) || 0,
                mobileMoneyInFcfa: Number(data.mobileMoneyInFcfa) || 0,
                cardInFcfa: Number(data.cardInFcfa) || 0,
                insuranceBilledFcfa: Number(data.insuranceBilledFcfa) || 0,
                cashOutFcfa: Number(data.cashOutFcfa) || 0,
                expectedCashFcfa: Number(data.expectedCashFcfa) || 0,
                countedCashFcfa: Number(data.countedCashFcfa) || 0,
                varianceFcfa: Number(data.varianceFcfa) || 0,
                transactionCount: Number(data.transactionCount) || 0,
                openingNotes: data.openingNotes ?? '',
                closingNotes: data.closingNotes ?? '',
                openedAt: data.openedAt ?? null,
                closedAt: data.closedAt ?? null,
                closedByUid: data.closedByUid ?? '',
                closedByName: data.closedByName ?? '',
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, cashSessionsPath);
        },
      );

      const cashTxPath = `clinics/${clinicId}/cashTransactions`;
      const qCashTx = query(
        collection(db, 'clinics', clinicId, 'cashTransactions'),
        orderBy('createdAt', 'desc'),
        limit(200),
      );
      unsubCashTransactions = onSnapshot(
        qCashTx,
        (snap) => {
          setCashTransactions(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                receiptNumber: data.receiptNumber ?? '',
                sessionId: data.sessionId ?? '',
                sessionDate: data.sessionDate ?? '',
                transactionType: data.transactionType ?? 'encaissement',
                sourceType: data.sourceType ?? 'facture',
                factureId: data.factureId ?? '',
                invoiceNumber: data.invoiceNumber ?? '',
                patientId: data.patientId ?? '',
                patientCode: data.patientCode ?? '',
                patientName: data.patientName ?? '',
                payerName: data.payerName ?? '',
                description: data.description ?? '',
                paymentMethod: data.paymentMethod ?? 'especes',
                referenceNumber: data.referenceNumber ?? '',
                amountFcfa: Number(data.amountFcfa) || 0,
                status: data.status ?? 'valide',
                cashierUid: data.cashierUid ?? '',
                cashierName: data.cashierName ?? '',
                notes: data.notes ?? '',
                cancelledReason: data.cancelledReason ?? '',
                cancelledByUid: data.cancelledByUid ?? '',
                cancelledAt: data.cancelledAt ?? null,
                createdAt: data.createdAt ?? null,
                updatedAt: data.updatedAt ?? null,
              };
            }),
          );
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, cashTxPath);
        },
      );
    } else {
      setCashSessions([]);
      setCashTransactions([]);
    }

    return () => {
      unsubDocs?.();
      unsubPatients?.();
      unsubDevis?.();
      unsubFactures?.();
      unsubAppointments?.();
      unsubPharmacy?.();
      unsubOrdonnances?.();
      unsubConsultations?.();
      unsubOperations?.();
      unsubGateEntries?.();
      unsubLabExams?.();
      unsubHospitalizations?.();
      unsubCashSessions?.();
      unsubCashTransactions?.();
    };
  }, [firebaseUser, isActiveAccount, clinicId, effectiveRole, effectiveServices, sessionLocked]);

  const visibleNavItems = useMemo(
    () => ALL_NAV_ITEMS.filter((item) => allowedTabs.includes(item.id)),
    [allowedTabs],
  );

  const clinicName = clinic?.name || userAccount?.clinicName || 'Centre de Santé';
  const clinicCity = clinic?.city || '';
  const displayName =
    userAccount?.displayName || firebaseUser?.displayName || firebaseUser?.email || 'Utilisateur';
  const roleColors = MEDICAL_ROLE_COLORS[effectiveRole];

  const handleOpenPatientFromDoctor = (patient: Patient) => {
    setExternalSelectedPatient(patient);
    setActiveTab('patients');
  };

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  // Écran de verrouillage sécurisé : aucune donnée clinique montée ni en mémoire
  if (sessionLocked) {
    const hasPasswordProvider = Boolean(
      firebaseUser?.providerData.some((p) => p.providerId === 'password'),
    );
    const hasGoogleProvider = Boolean(
      firebaseUser?.providerData.some((p) => p.providerId === 'google.com'),
    );

    const handlePasswordUnlock = async (e: React.FormEvent) => {
      e.preventDefault();
      await unlockSessionWithPassword(unlockPassword);
      setUnlockPassword('');
    };

    return (
      <div className="min-h-screen bg-[#0B2239] flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white border border-[#DDE7EA] rounded-xl p-6 sm:p-8 shadow-xl space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-[#DDE7EA]">
            <ClinicLogoMark
              logoDataUrl={clinic?.logoDataUrl}
              clinicName={clinicName}
              className="w-11 h-11"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0B2239] truncate">{clinicName}</p>
              <p className="text-xs text-slate-500 truncate">
                {clinicCity ? `${clinicCity} · ` : ''}République du Congo
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#0B2239]">Poste verrouillé par sécurité</h1>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {lockReason === 'inactivity'
                  ? `Session mise en veille automatiquement après ${inactivityMinutes} min d’inactivité pour protéger les dossiers patients.`
                  : 'Vous avez verrouillé ce poste manuellement. Aucun dossier patient n’est affiché.'}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F3F7F8] border border-[#DDE7EA] text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Opérateur</span>
              <span className="font-semibold text-[#0B2239] truncate">{displayName}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Compte</span>
              <span className="font-mono text-slate-700 truncate">
                {firebaseUser?.email || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Rôle</span>
              <span className="font-medium text-teal-800">{ROLE_LABELS[effectiveRole]}</span>
            </div>
          </div>

          {unlockError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1.5">
              <p>{unlockError}</p>
              {isInIframe && unlockError.includes('pop-up') && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline text-red-900"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Ouvrir dans un nouvel onglet</span>
                </a>
              )}
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            {hasPasswordProvider && (
              <form onSubmit={(e) => void handlePasswordUnlock(e)} className="space-y-2.5">
                <div>
                  <label
                    htmlFor="unlock-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Mot de passe du poste
                  </label>
                  <input
                    id="unlock-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
                <button
                  type="submit"
                  disabled={unlocking}
                  className="w-full min-h-[46px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-70 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  {unlocking ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  <span>{unlocking ? 'Vérification…' : 'Déverrouiller le poste'}</span>
                </button>
              </form>
            )}

            {(hasGoogleProvider || !hasPasswordProvider) && (
              <button
                type="button"
                disabled={unlocking}
                onClick={() => void unlockSessionWithGoogle()}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer ${
                  hasPasswordProvider
                    ? 'text-xs font-semibold text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 border border-[#DDE7EA]'
                    : 'text-sm font-semibold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-70'
                }`}
              >
                {unlocking ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
                <span>{unlocking ? 'Vérification Google…' : 'Déverrouiller avec Google'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Changer de compte / Déconnexion complète</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F7F8] flex flex-col lg:flex-row overflow-x-hidden">
      {/* Barre latérale Desktop — Bleu Nuit Chirurgical (#0B2239) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0B2239] text-slate-100">
        <div className="min-h-16 px-5 py-2.5 border-b border-white/10 flex items-center gap-3">
          <ClinicLogoMark
            logoDataUrl={clinic?.logoDataUrl}
            clinicName={clinicName}
            className="w-9 h-9"
          />
          <div className="min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-white block leading-tight truncate">
              S.I.G.S
            </span>
            <span className="text-[10px] leading-tight text-teal-200/80 block">
              Solution Intégrée de Gestion d’Établissement de Santé
            </span>
          </div>
        </div>

        <div className="px-5 py-4 border-b border-white/10 space-y-1">
          <p className="text-xs font-semibold text-white truncate">{clinicName}</p>
          <p className="text-xs text-teal-200/80 truncate">
            {clinicCity ? `${clinicCity} · ` : ''}République du Congo · FCFA
          </p>
          {clinic?.location && (
            <p className="text-[11px] text-slate-300 truncate">{clinic.location}</p>
          )}
          {(clinic?.phone || clinic?.email) && (
            <p className="text-[11px] text-slate-300/90 truncate">
              {[clinic.phone, clinic.email].filter(Boolean).join(' · ')}
            </p>
          )}
          {clinic?.businessRegNumber && (
            <p className="text-[11px] font-mono text-teal-200/80 truncate">
              Reg. : {clinic.businessRegNumber}
            </p>
          )}
          {effectiveRole === 'admin' && clinic?.joinCode && (
            <p className="text-[11px] font-mono text-teal-300/90 pt-1">
              Code équipe : {clinic.joinCode}
            </p>
          )}
          {canCreateClinic && managedClinics.length > 0 && (
            <div className="pt-2.5 space-y-2">
              <label
                htmlFor="sidebar-clinic-switcher"
                className="block text-[10px] font-semibold uppercase tracking-wider text-teal-200/80"
              >
                Établissement actif ({managedClinics.length})
              </label>
              <select
                id="sidebar-clinic-switcher"
                disabled={switchingClinic || Boolean(deletingClinicId)}
                value={clinicId}
                onChange={(e) => {
                  const next = managedClinics.find((c) => c.clinicId === e.target.value);
                  if (next) void switchClinic(next);
                }}
                className="w-full min-h-[36px] px-2.5 py-1 text-xs font-medium bg-[#081A2C] text-white border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/40 cursor-pointer disabled:opacity-60"
              >
                {managedClinics.map((c) => (
                  <option key={c.clinicId} value={c.clinicId}>
                    {c.name} ({c.city})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={switchingClinic || Boolean(deletingClinicId)}
                onClick={() => {
                  const target =
                    managedClinics.find((c) => c.clinicId === clinicId) ?? clinic;
                  if (target) setDeleteClinicTarget(target);
                }}
                className="w-full min-h-[34px] px-2.5 py-1.5 text-[11px] font-medium text-red-200 hover:text-white bg-red-950/40 hover:bg-red-700/80 border border-red-400/25 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Supprimer cet établissement</span>
              </button>
            </div>
          )}
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Navigation principale">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-teal-300/80'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3 bg-[#081A2C]">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{displayName}</p>
            <p className="text-xs text-teal-300 font-medium truncate mt-0.5">
              {ROLE_LABELS[effectiveRole]}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => lockSession('manual')}
              className="min-h-[38px] px-2.5 py-2 text-xs font-medium text-amber-200 bg-white/10 hover:bg-white/15 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Verrouiller</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[38px] px-2.5 py-2 text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Quitter</span>
            </button>
          </div>
        </div>
      </aside>

      {/* En-tête Mobile compact (48px) */}
      <header className="lg:hidden sticky top-0 z-30 h-12 bg-[#0B2239] text-white px-3 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Ouvrir le menu des services"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-200 hover:text-white rounded-lg cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <ClinicLogoMark
            logoDataUrl={clinic?.logoDataUrl}
            clinicName={clinicName}
            className="w-7 h-7"
          />
          <span className="font-display text-sm sm:text-base font-bold whitespace-nowrap truncate">
            {clinicName}
          </span>
          <span className="hidden xs:inline text-xs text-teal-300/70" aria-hidden="true">
            ·
          </span>
          <span className="hidden xs:inline text-xs font-medium text-teal-200 truncate">
            {ROLE_LABELS[effectiveRole]}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => lockSession('manual')}
            aria-label="Verrouiller le poste"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-amber-200 hover:text-white rounded-lg cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Se déconnecter"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-200 hover:text-white rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Tiroir de navigation mobile (tous les services autorisés) */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu des services"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full bg-[#0B2239] text-slate-100 flex flex-col shadow-2xl">
            <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ClinicLogoMark
                  logoDataUrl={clinic?.logoDataUrl}
                  clinicName={clinicName}
                  className="w-8 h-8"
                />
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-white truncate">S.I.G.S</p>
                  <p className="text-[11px] text-teal-200/80 truncate">{clinicName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fermer le menu"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-3 border-b border-white/10 text-xs space-y-0.5">
              <p className="font-semibold text-white truncate">{displayName}</p>
              <p className="text-teal-300 font-medium truncate">
                {ROLE_LABELS[effectiveRole]} · {visibleNavItems.length} service(s)
              </p>
              {effectiveRole === 'admin' && clinic?.joinCode && (
                <p className="text-[11px] font-mono text-teal-200/80 pt-1">
                  Code équipe : {clinic.joinCode}
                </p>
              )}
              {canCreateClinic && managedClinics.length > 0 && (
                <div className="pt-2 space-y-2">
                  <label
                    htmlFor="mobile-clinic-switcher"
                    className="block text-[10px] font-semibold uppercase tracking-wider text-teal-200/80"
                  >
                    Établissement actif
                  </label>
                  <select
                    id="mobile-clinic-switcher"
                    disabled={switchingClinic || Boolean(deletingClinicId)}
                    value={clinicId}
                    onChange={(e) => {
                      const next = managedClinics.find((c) => c.clinicId === e.target.value);
                      if (next) {
                        setMobileMenuOpen(false);
                        void switchClinic(next);
                      }
                    }}
                    className="w-full min-h-[36px] px-2.5 py-1 text-xs font-medium bg-[#081A2C] text-white border border-white/15 rounded-lg disabled:opacity-60"
                  >
                    {managedClinics.map((c) => (
                      <option key={c.clinicId} value={c.clinicId}>
                        {c.name} ({c.city})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={switchingClinic || Boolean(deletingClinicId)}
                    onClick={() => {
                      const target =
                        managedClinics.find((c) => c.clinicId === clinicId) ?? clinic;
                      if (target) {
                        setMobileMenuOpen(false);
                        setDeleteClinicTarget(target);
                      }
                    }}
                    className="w-full min-h-[34px] px-2.5 py-1.5 text-[11px] font-medium text-red-200 hover:text-white bg-red-950/40 hover:bg-red-700/80 border border-red-400/25 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Supprimer cet établissement</span>
                  </button>
                </div>
              )}
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Services autorisés">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-teal-300/80'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-white/10 grid grid-cols-2 gap-2 bg-[#081A2C]">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  lockSession('manual');
                }}
                className="min-h-[42px] px-2.5 py-2 text-xs font-medium text-amber-200 bg-white/10 hover:bg-white/15 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Verrouiller</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="min-h-[42px] px-2.5 py-2 text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Quitter</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contenu principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Barre supérieure Desktop */}
        <header className="hidden lg:flex h-16 bg-white border-b border-[#DDE7EA] px-8 items-center justify-between gap-8 sticky top-0 z-20">
          <div className="text-xs text-slate-500 flex items-center gap-2 min-w-0">
            <span className="font-semibold text-[#0B2239] truncate">{clinicName}</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-700 font-medium truncate">
              {visibleNavItems.find((n) => n.id === activeTab)?.label ?? 'Espace'}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs shrink-0">
            <div
              className={`p-1.5 rounded-md border ${roleColors.surfaceTint} ${roleColors.borderTint} ${roleColors.accentText}`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
            </div>
            <span className="whitespace-nowrap text-slate-600">
              {ROLE_LABELS[effectiveRole]} ·{' '}
              <span className="text-slate-500">{roleColors.codeName}</span>
            </span>
            <button
              type="button"
              onClick={() => lockSession('manual')}
              className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 border border-[#DDE7EA] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-teal-700" />
              <span>Verrouiller</span>
            </button>
          </div>
        </header>

        {idleWarningSeconds !== null && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <span>
              Inactivité détectée : ce poste sera verrouillé automatiquement dans{' '}
              <strong className="font-mono tabular-nums">{idleWarningSeconds} s</strong>.
            </span>
            <button
              type="button"
              onClick={() => {
                lastActivityRef.current = Date.now();
                setIdleWarningSeconds(null);
              }}
              className="px-3 py-1 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-md cursor-pointer"
            >
              Rester connecté
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {deletedClinicNotice && (
            <div className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
              <span>{deletedClinicNotice}</span>
              <button
                type="button"
                onClick={() => setDeletedClinicNotice(null)}
                className="text-emerald-800 hover:text-emerald-950 font-semibold shrink-0 cursor-pointer"
              >
                OK
              </button>
            </div>
          )}
          {activeTab === 'dashboard' && allowedTabs.includes('dashboard') && (
            <DashboardModule
              patients={patients}
              doctors={doctors}
              gateEntriesList={gateEntriesList}
              appointmentsList={appointmentsList}
              labExamsList={labExamsList}
              pharmacyItemsList={pharmacyItemsList}
              hospitalizationsList={hospitalizationsList}
              facturesList={facturesList}
              cashSessions={cashSessions}
              cashTransactions={cashTransactions}
              loading={loadingClinical}
              allowedTabs={allowedTabs.filter((t): t is DashboardTargetTab => t !== 'dashboard')}
              onNavigate={(tab) => setActiveTab(tab)}
              onSelectPatient={handleOpenPatientFromDoctor}
            />
          )}

          {activeTab === 'guerite' && allowedTabs.includes('guerite') && <GateModule />}

          {activeTab === 'patients' && allowedTabs.includes('patients') && (
            <PatientsModule
              patients={patients}
              doctors={doctors}
              devisList={devisList}
              facturesList={facturesList}
              ordonnancesList={ordonnancesList}
              consultationsList={consultationsList}
              operationsList={operationsList}
              gateEntriesList={gateEntriesList}
              loading={loadingClinical}
              externalSelectedPatient={externalSelectedPatient}
              onClearExternalSelected={() => setExternalSelectedPatient(null)}
            />
          )}

          {activeTab === 'rendez_vous' && allowedTabs.includes('rendez_vous') && (
            <AppointmentsModule
              appointments={appointmentsList}
              patients={patients}
              doctors={doctors}
              loading={loadingClinical}
            />
          )}

          {activeTab === 'dossier_medical' && allowedTabs.includes('dossier_medical') && (
            <MedicalRecordModule
              patients={patients}
              doctors={doctors}
              consultationsList={consultationsList}
              operationsList={operationsList}
              gateEntriesList={gateEntriesList}
              ordonnancesList={ordonnancesList}
              devisList={devisList}
              facturesList={facturesList}
              loading={loadingClinical}
            />
          )}

          {activeTab === 'laboratoire' && allowedTabs.includes('laboratoire') && (
            <LabModule
              labExams={labExamsList}
              patients={patients}
              doctors={doctors}
              loading={loadingClinical}
            />
          )}

          {activeTab === 'pharmacie' && allowedTabs.includes('pharmacie') && (
            <PharmacyModule items={pharmacyItemsList} loading={loadingClinical} />
          )}

          {activeTab === 'hospitalisation' && allowedTabs.includes('hospitalisation') && (
            <HospitalizationModule
              hospitalizations={hospitalizationsList}
              patients={patients}
              doctors={doctors}
              loading={loadingClinical}
            />
          )}

          {activeTab === 'caisse' && allowedTabs.includes('caisse') && (
            <CaisseModule
              patients={patients}
              doctors={doctors}
              devisList={devisList}
              facturesList={facturesList}
              pharmacyItemsList={pharmacyItemsList}
              labExamsList={labExamsList}
              hospitalizationsList={hospitalizationsList}
              cashSessions={cashSessions}
              cashTransactions={cashTransactions}
              loading={loadingClinical}
            />
          )}

          {activeTab === 'documents' && allowedTabs.includes('documents') && (
            <DocumentsModule
              patients={patients}
              doctors={doctors}
              devisList={devisList}
              facturesList={facturesList}
              ordonnancesList={ordonnancesList}
              loading={loadingClinical}
              onNavigateToCaisse={
                allowedTabs.includes('caisse') ? () => setActiveTab('caisse') : undefined
              }
            />
          )}

          {activeTab === 'medecins' && allowedTabs.includes('medecins') && (
            <DoctorsModule
              doctors={doctors}
              patients={patients}
              loading={loadingClinical}
              onSelectPatient={handleOpenPatientFromDoctor}
            />
          )}

          {activeTab === 'roles' &&
            allowedTabs.includes('roles') &&
            (effectiveRole === 'admin' || effectiveRole === 'directeur_general') && (
              <AdminRolesModule doctors={doctors} />
            )}

          {activeTab === 'audit' &&
            allowedTabs.includes('audit') &&
            (effectiveRole === 'admin' || effectiveRole === 'directeur_general') && (
              <AuditLogModule />
            )}
        </main>
      </div>

      {/* Barre de navigation inférieure Mobile (max 5 emplacements nets + tiroir Services) */}
      <nav
        aria-label="Navigation mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#DDE7EA] pb-safe"
      >
        <div className="flex items-center h-14 px-1">
          {visibleNavItems.slice(0, visibleNavItems.length > 5 ? 4 : 5).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight leading-none truncate max-w-full px-1">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
          {visibleNavItems.length > 5 && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`min-h-[44px] flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                !visibleNavItems.slice(0, 4).some((item) => item.id === activeTab)
                  ? 'text-teal-700'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight leading-none truncate max-w-full px-1">
                Services
              </span>
            </button>
          )}
        </div>
      </nav>

      {canCreateClinic && (
        <DeleteClinicModal
          open={Boolean(deleteClinicTarget)}
          clinicTarget={deleteClinicTarget}
          isActiveClinic={deleteClinicTarget?.clinicId === clinicId}
          onClose={() => setDeleteClinicTarget(null)}
          onDeleted={(deletedName, switchedToName) =>
            setDeletedClinicNotice(
              switchedToName
                ? `L’établissement « ${deletedName} » a été définitivement supprimé. Basculement automatique vers « ${switchedToName} ».`
                : `L’établissement « ${deletedName} » a été définitivement supprimé.`,
            )
          }
        />
      )}
    </div>
  );
}
