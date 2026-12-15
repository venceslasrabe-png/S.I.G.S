import { Timestamp } from 'firebase/firestore';

export type UserRole =
  | 'aucun'
  | 'admin'
  | 'directeur_general'
  | 'guerite'
  | 'accueil'
  | 'medecin'
  | 'infirmier'
  | 'caissier'
  | 'laborantin'
  | 'pharmacien';

export type ActiveRole = Exclude<UserRole, 'aucun'>;

export type ServiceModuleId =
  | 'dashboard'
  | 'guerite'
  | 'patients'
  | 'rendez_vous'
  | 'dossier_medical'
  | 'laboratoire'
  | 'pharmacie'
  | 'hospitalisation'
  | 'caisse'
  | 'documents'
  | 'medecins'
  | 'roles'
  | 'audit';

export type AccountStatus = 'en_attente' | 'actif' | 'suspendu';

export interface Clinic {
  clinicId: string;
  name: string;
  city: string;
  country: 'République du Congo';
  currency: 'FCFA';
  email: string;
  location: string;
  phone: string;
  businessRegNumber: string;
  logoDataUrl: string;
  joinCode: string;
  ownerUid: string;
  demoSeeded: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ClinicCode {
  joinCode: string;
  clinicId: string;
  clinicName: string;
  city: string;
  createdAt: Timestamp | null;
}

export interface UserAccount {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  clinicId: string;
  clinicName: string;
  role: UserRole;
  status: AccountStatus;
  linkedDoctorId: string;
  allowedServices?: ServiceModuleId[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ClinicMember {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  clinicId: string;
  role: UserRole;
  status: AccountStatus;
  linkedDoctorId: string;
  allowedServices?: ServiceModuleId[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type VisitorType =
  | 'patient'
  | 'visiteur'
  | 'accompagnant'
  | 'personnel'
  | 'fournisseur';

export type GateStatus = 'present' | 'sorti';

export interface GateEntry {
  id: string;
  visitorName: string;
  visitorType: VisitorType;
  phone: string;
  idNumber: string;
  destination: string;
  badgeNumber: string;
  status: GateStatus;
  entryAt: Timestamp | null;
  exitAt: Timestamp | null;
  durationMinutes: number | null;
  recordedByUid: string;
  recordedByName: string;
  exitByUid: string | null;
  notes: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type DoctorAvailability = 'disponible' | 'en_consultation' | 'absent';

export interface Doctor {
  id: string;
  fullName: string;
  specialty: string;
  registrationNumber: string;
  phone: string;
  consultationFeeFcfa: number;
  availability: DoctorAvailability;
  linkedUserId: string;
  photoDataUrl?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type Gender = 'M' | 'F' | 'Autre';

export interface Patient {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  dateOfBirth: string;
  gender: Gender;
  phone: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  insuranceProvider: string;
  insurancePolicyNumber: string;
  coverageRate: number;
  allergies: string[];
  primaryDoctorId: string;
  primaryDoctorName: string;
  createdByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type BloodGroup = '' | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';

export interface PatientMedical {
  id: string;
  patientId: string;
  bloodGroup: BloodGroup;
  chronicConditions: string;
  currentDiagnosis: string;
  clinicalNotes: string;
  lastConsultationDate: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type BillingItemCategory =
  | 'consultation'
  | 'acte'
  | 'examen'
  | 'soins'
  | 'pharmacie';

export interface BillingItem {
  label: string;
  category: BillingItemCategory;
  quantity: number;
  unitPriceFcfa: number;
  totalFcfa: number;
}

export type DevisStatus = 'brouillon' | 'valide' | 'accepte' | 'expire';

export interface Devis {
  id: string;
  quoteNumber: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  insuranceProvider: string;
  coverageRate: number;
  items: BillingItem[];
  subtotalFcfa: number;
  insuranceShareFcfa: number;
  patientShareFcfa: number;
  status: DevisStatus;
  validUntil: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type PaymentMethod = 'especes' | 'mobile_money' | 'carte' | 'assurance';

export type PaymentStatus = 'emise' | 'partielle' | 'payee' | 'annulee';

export interface Facture {
  id: string;
  invoiceNumber: string;
  quoteId: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  insuranceProvider: string;
  coverageRate: number;
  items: BillingItem[];
  subtotalFcfa: number;
  insuranceShareFcfa: number;
  patientShareFcfa: number;
  amountPaidFcfa: number;
  balanceDueFcfa: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  issuedDate: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type CashSessionStatus = 'ouverte' | 'cloturee';

export interface CashSession {
  id: string;
  sessionCode: string;
  sessionDate: string;
  status: CashSessionStatus;
  cashierUid: string;
  cashierName: string;
  openingFloatFcfa: number;
  cashInFcfa: number;
  mobileMoneyInFcfa: number;
  cardInFcfa: number;
  insuranceBilledFcfa: number;
  cashOutFcfa: number;
  expectedCashFcfa: number;
  countedCashFcfa: number;
  varianceFcfa: number;
  transactionCount: number;
  openingNotes: string;
  closingNotes: string;
  openedAt: Timestamp | null;
  closedAt: Timestamp | null;
  closedByUid: string;
  closedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type CashTransactionType = 'encaissement' | 'remboursement' | 'decaissement';

export type CashSourceType =
  | 'facture'
  | 'consultation'
  | 'laboratoire'
  | 'pharmacie'
  | 'hospitalisation'
  | 'acte'
  | 'autre';

export type CashTransactionStatus = 'valide' | 'annule';

export interface CashTransaction {
  id: string;
  receiptNumber: string;
  sessionId: string;
  sessionDate: string;
  transactionType: CashTransactionType;
  sourceType: CashSourceType;
  factureId: string;
  invoiceNumber: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  payerName: string;
  description: string;
  paymentMethod: PaymentMethod;
  referenceNumber: string;
  amountFcfa: number;
  status: CashTransactionStatus;
  cashierUid: string;
  cashierName: string;
  notes: string;
  cancelledReason: string;
  cancelledByUid: string;
  cancelledAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MedicationLine {
  drugName: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface Ordonnance {
  id: string;
  prescriptionNumber: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  doctorRegNumber: string;
  medications: MedicationLine[];
  recommendations: string;
  prescribedDate: string;
  createdByUid: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface VitalSigns {
  temperatureC: number;
  bloodPressure: string;
  heartRateBpm: number;
  weightKg: number;
  heightCm: number;
  spo2Percent: number;
}

export interface MedicalConsultation {
  id: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  consultationDate: string;
  chiefComplaint: string;
  vitals: VitalSigns;
  clinicalExam: string;
  diagnosis: string;
  examsRequested: string;
  treatmentPlan: string;
  nextAppointmentDate: string;
  recordedByUid: string;
  recordedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type MedicalOperationStage =
  | 'entree'
  | 'constantes'
  | 'consultation'
  | 'examen'
  | 'soins'
  | 'intervention'
  | 'medicament'
  | 'sortie';

export type MedicalOperationStatus = 'planifie' | 'en_cours' | 'termine' | 'annule';

export interface MedicalOperation {
  id: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  stage: MedicalOperationStage;
  title: string;
  operationDate: string;
  operationTime: string;
  serviceUnit: string;
  performerName: string;
  performerRole: 'admin' | 'medecin' | 'infirmier';
  details: string;
  outcome: string;
  status: MedicalOperationStatus;
  recordedByUid: string;
  recordedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type AuditAction = 'creation' | 'modification' | 'consultation';

export type AuditEntityType =
  | 'patient'
  | 'dossier_medical'
  | 'consultation_medicale'
  | 'operation_medicale'
  | 'medecin'
  | 'guerite'
  | 'utilisateur'
  | 'parametre'
  | 'devis'
  | 'facture'
  | 'ordonnance'
  | 'rendez_vous'
  | 'laboratoire'
  | 'pharmacie'
  | 'hospitalisation'
  | 'caisse';

export type AppointmentVisitType =
  | 'consultation'
  | 'controle'
  | 'prelevement'
  | 'vaccination'
  | 'urgence';

export type AppointmentStatus =
  | 'planifie'
  | 'confirme'
  | 'en_salle'
  | 'termine'
  | 'annule';

export interface Appointment {
  id: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  appointmentDate: string;
  appointmentTime: string;
  visitType: AppointmentVisitType;
  reason: string;
  status: AppointmentStatus;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type LabExamCategory =
  | 'biologie'
  | 'parasitologie'
  | 'hematologie'
  | 'biochimie'
  | 'imagerie'
  | 'autre';

export type LabExamStatus =
  | 'demande'
  | 'preleve'
  | 'en_cours'
  | 'resultat_disponible'
  | 'valide';

export type LabInterpretation = 'en_attente' | 'normal' | 'anormal' | 'critique';

export interface LabExam {
  id: string;
  examCode: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  category: LabExamCategory;
  examName: string;
  sampleType: string;
  priceFcfa: number;
  requestedDate: string;
  status: LabExamStatus;
  resultSummary: string;
  referenceRange: string;
  interpretation: LabInterpretation;
  completedDate: string;
  performedByName: string;
  recordedByUid: string;
  recordedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type PharmacyCategory =
  | 'comprime'
  | 'injectable'
  | 'sirop'
  | 'consommable'
  | 'vaccin'
  | 'autre';

export interface PharmacyItem {
  id: string;
  sku: string;
  name: string;
  category: PharmacyCategory;
  dosageForm: string;
  unit: string;
  stockQuantity: number;
  minThreshold: number;
  unitPriceFcfa: number;
  batchNumber: string;
  expiryDate: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type HospitalizationStatus =
  | 'hospitalise'
  | 'observation'
  | 'sorti'
  | 'transfere';

export interface Hospitalization {
  id: string;
  stayCode: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  ward: string;
  roomNumber: string;
  bedNumber: string;
  dailyRateFcfa: number;
  admissionDate: string;
  expectedDischargeDate: string;
  dischargeDate: string;
  admissionReason: string;
  dischargeSummary: string;
  status: HospitalizationStatus;
  recordedByUid: string;
  recordedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AuditLog {
  id: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  entityLabel: string;
  details: string;
  actorUid: string;
  actorName: string;
  actorRole: ActiveRole;
  createdAt: Timestamp | null;
}

export const CONGO_CITIES = [
  'Brazzaville',
  'Pointe-Noire',
  'Dolisie',
  'Nkayi',
  'Ouesso',
  'Owando',
  'Impfondo',
  'Madingou',
  'Sibiti',
  'Kinkala',
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  aucun: 'En attente (aucun accès)',
  admin: 'Administrateur',
  directeur_general: 'Directeur Général (lecture seule)',
  guerite: 'Service Guérite',
  accueil: 'Service Accueil',
  medecin: 'Médecin / Consultations',
  infirmier: 'Soins & Hospitalisation',
  caissier: 'Service Caisse',
  laborantin: 'Service Laboratoire',
  pharmacien: 'Service Pharmacie',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  aucun: 'Nouveau compte sans droit tant que l’administrateur de l’établissement n’a pas attribué de service.',
  admin: 'Administration système : gestion complète des services, rôles, paramètres de l’établissement et audit.',
  directeur_general: 'Direction générale : visualisation intégrale de toutes les rubriques, dossiers, finances et journaux d’audit, sans aucune modification.',
  guerite: 'Service Guérite : entrées, sorties, durée de présence et personnes présentes. Aucun accès patient ou médical.',
  accueil: 'Service Accueil : enregistrement administratif des patients, rendez-vous, assurances et devis/facturation.',
  medecin: 'Service Médical : consultations, diagnostics, ordonnances, laboratoire, pharmacie et hospitalisation.',
  infirmier: 'Service Soins infirmiers : triage, actes cliniques, suivi des lits d’hospitalisation, labo et pharmacie.',
  caissier: 'Service Caisse : couverture assurance, devis, factures et encaissements FCFA. Aucun accès médical.',
  laborantin: 'Service Laboratoire : réception des demandes d’analyses, saisie des résultats et bulletins labo.',
  pharmacien: 'Service Pharmacie : gestion du stock médicaments, seuils d’alerte, lots/péremptions et lecture ordonnances.',
};

export interface ServiceDefinition {
  id: ServiceModuleId;
  label: string;
  shortLabel: string;
  description: string;
  adminOnly?: boolean;
}

export const SERVICE_CATALOG: ServiceDefinition[] = [
  { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', description: 'Indicateurs et file active du centre' },
  { id: 'guerite', label: 'Guérite', shortLabel: 'Guérite', description: 'Entrées / sorties du périmètre' },
  { id: 'patients', label: 'Patients', shortLabel: 'Patients', description: 'Identité, assurances et allergies' },
  { id: 'rendez_vous', label: 'Rendez-vous', shortLabel: 'RDV', description: 'Agenda et salle d’attente' },
  { id: 'dossier_medical', label: 'Dossier médical', shortLabel: 'Médical', description: 'Constantes, consultations et parcours' },
  { id: 'laboratoire', label: 'Laboratoire', shortLabel: 'Labo', description: 'Analyses, prélèvements et résultats' },
  { id: 'pharmacie', label: 'Pharmacie', shortLabel: 'Pharmacie', description: 'Stock médicaments et alertes' },
  { id: 'hospitalisation', label: 'Hospitalisation', shortLabel: 'Lits', description: 'Salles, lits et résumés de séjour' },
  { id: 'caisse', label: 'Caisse & Encaissements', shortLabel: 'Caisse', description: 'Règlements FCFA, reçus, sessions et clôture' },
  { id: 'documents', label: 'Devis, Factures & Ordo', shortLabel: 'Docs', description: 'Pièces financières FCFA & ordonnances' },
  { id: 'medecins', label: 'Médecins', shortLabel: 'Médecins', description: 'Praticiens et disponibilité' },
  { id: 'roles', label: 'Utilisateurs & Rôles', shortLabel: 'Rôles', description: 'Accès par service et paramètres', adminOnly: true },
  { id: 'audit', label: 'Journal d’audit', shortLabel: 'Journal', description: 'Traçabilité immuable', adminOnly: true },
];

export const ALL_SERVICE_IDS: ServiceModuleId[] = SERVICE_CATALOG.map((s) => s.id);

export const DEFAULT_SERVICES_BY_ROLE: Record<UserRole, ServiceModuleId[]> = {
  aucun: [],
  admin: ALL_SERVICE_IDS,
  directeur_general: ALL_SERVICE_IDS,
  guerite: ['guerite'],
  accueil: ['dashboard', 'patients', 'rendez_vous', 'documents', 'medecins', 'guerite'],
  caissier: ['dashboard', 'caisse', 'patients', 'documents', 'medecins'],
  laborantin: ['dashboard', 'laboratoire', 'patients', 'medecins'],
  pharmacien: ['dashboard', 'pharmacie', 'documents', 'patients'],
  infirmier: [
    'dashboard',
    'patients',
    'rendez_vous',
    'dossier_medical',
    'laboratoire',
    'pharmacie',
    'hospitalisation',
    'documents',
    'medecins',
  ],
  medecin: [
    'dashboard',
    'patients',
    'rendez_vous',
    'dossier_medical',
    'laboratoire',
    'pharmacie',
    'hospitalisation',
    'documents',
    'medecins',
  ],
};

export function resolveAllowedServices(
  role: UserRole,
  customServices?: ServiceModuleId[],
): ServiceModuleId[] {
  if (role === 'aucun') return [];
  if (role === 'admin' || role === 'directeur_general') return ALL_SERVICE_IDS;
  if (Array.isArray(customServices) && customServices.length > 0) {
    const validSet = new Set(ALL_SERVICE_IDS);
    const cleaned = customServices.filter(
      (s): s is ServiceModuleId => validSet.has(s) && s !== 'roles' && s !== 'audit',
    );
    if (cleaned.length > 0) return cleaned;
  }
  return DEFAULT_SERVICES_BY_ROLE[role] ?? [];
}

export const VISITOR_TYPE_LABELS: Record<VisitorType, string> = {
  patient: 'Patient',
  visiteur: 'Visiteur',
  accompagnant: 'Accompagnant',
  personnel: 'Personnel',
  fournisseur: 'Fournisseur',
};

export const AVAILABILITY_LABELS: Record<DoctorAvailability, string> = {
  disponible: 'Disponible',
  en_consultation: 'En consultation',
  absent: 'Absent',
};

export const BILLING_CATEGORY_LABELS: Record<BillingItemCategory, string> = {
  consultation: 'Consultation',
  acte: 'Acte médical',
  examen: 'Examen / Labo',
  soins: 'Soins infirmiers',
  pharmacie: 'Pharmacie',
};

export const DEVIS_STATUS_LABELS: Record<DevisStatus, string> = {
  brouillon: 'Brouillon',
  valide: 'Validé',
  accepte: 'Accepté',
  expire: 'Expiré',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  especes: 'Espèces FCFA',
  mobile_money: 'Mobile Money (MTN / Airtel)',
  carte: 'Carte bancaire',
  assurance: 'Prise en charge assurance',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  emise: 'Émise',
  partielle: 'Partielle',
  payee: 'Payée',
  annulee: 'Annulée',
};

export const CASH_TRANSACTION_TYPE_LABELS: Record<CashTransactionType, string> = {
  encaissement: 'Encaissement',
  remboursement: 'Remboursement patient',
  decaissement: 'Sortie de caisse',
};

export const CASH_SOURCE_TYPE_LABELS: Record<CashSourceType, string> = {
  facture: 'Facture émise',
  consultation: 'Consultation médicale',
  laboratoire: 'Examen laboratoire',
  pharmacie: 'Pharmacie / Médicaments',
  hospitalisation: 'Hospitalisation / Lit',
  acte: 'Acte / Soins médicaux',
  autre: 'Autre prestation / Caisse',
};

export const CASH_SESSION_STATUS_LABELS: Record<CashSessionStatus, string> = {
  ouverte: 'Ouverte',
  cloturee: 'Clôturée',
};

export const OPERATION_STAGE_LABELS: Record<MedicalOperationStage, string> = {
  entree: 'Entrée / Admission',
  constantes: 'Prise de constantes / Triage',
  consultation: 'Consultation médicale',
  examen: 'Examen / Laboratoire / Imagerie',
  soins: 'Soins infirmiers / Pansement',
  intervention: 'Acte / Intervention médicale',
  medicament: 'Administration traitement',
  sortie: 'Décision & Résumé de sortie',
};

export const OPERATION_STATUS_LABELS: Record<MedicalOperationStatus, string> = {
  planifie: 'Planifié',
  en_cours: 'En cours',
  termine: 'Terminé',
  annule: 'Annulé',
};

export const APPOINTMENT_TYPE_LABELS: Record<AppointmentVisitType, string> = {
  consultation: 'Consultation',
  controle: 'Contrôle',
  prelevement: 'Prélèvement / Labo',
  vaccination: 'Vaccination',
  urgence: 'Urgence',
};

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  planifie: 'Planifié',
  confirme: 'Confirmé',
  en_salle: 'En salle d’attente',
  termine: 'Terminé',
  annule: 'Annulé',
};

export const LAB_CATEGORY_LABELS: Record<LabExamCategory, string> = {
  biologie: 'Biologie générale',
  parasitologie: 'Parasitologie (Paludisme…)',
  hematologie: 'Hématologie (NFS…)',
  biochimie: 'Biochimie',
  imagerie: 'Imagerie / Échographie',
  autre: 'Autre examen',
};

export const LAB_STATUS_LABELS: Record<LabExamStatus, string> = {
  demande: 'Demandé',
  preleve: 'Prélevé',
  en_cours: 'Analyse en cours',
  resultat_disponible: 'Résultat saisi',
  valide: 'Validé par médecin',
};

export const LAB_INTERPRETATION_LABELS: Record<LabInterpretation, string> = {
  en_attente: 'En attente',
  normal: 'Normal',
  anormal: 'Anormal',
  critique: 'Critique / Urgent',
};

export const PHARMACY_CATEGORY_LABELS: Record<PharmacyCategory, string> = {
  comprime: 'Comprimés / Gélules',
  injectable: 'Injectables / Perfusions',
  sirop: 'Sirops / Suspensions',
  consommable: 'Consommables médicaux',
  vaccin: 'Vaccins / Sérums',
  autre: 'Autres produits',
};

export const HOSPITALIZATION_STATUS_LABELS: Record<HospitalizationStatus, string> = {
  hospitalise: 'Hospitalisé',
  observation: 'Mise en observation',
  sorti: 'Sorti',
  transfere: 'Transféré',
};

export const HOSPITAL_WARDS = [
  'Médecine Hommes',
  'Médecine Femmes',
  'Pédiatrie',
  'Maternité',
  'Urgences / Observation',
  'Chirurgie / Post-op',
] as const;
