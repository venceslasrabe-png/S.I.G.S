import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ArrowRightLeft,
  Banknote,
  CreditCard,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Lock,
  Pill,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatDateFr, formatFcfa } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  AuditEntityType,
  BILLING_CATEGORY_LABELS,
  BillingItem,
  BillingItemCategory,
  DEVIS_STATUS_LABELS,
  Devis,
  DevisStatus,
  Doctor,
  Facture,
  MedicationLine,
  Ordonnance,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  Patient,
  PaymentStatus,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';
import { buildPdfClinicMeta } from '../lib/pdfExport';

type DocSubTab = 'devis' | 'factures' | 'ordonnances';

interface DocumentsModuleProps {
  patients: Patient[];
  doctors: Doctor[];
  devisList: Devis[];
  facturesList: Facture[];
  ordonnancesList: Ordonnance[];
  loading: boolean;
  onNavigateToCaisse?: () => void;
}

const CATEGORIES: BillingItemCategory[] = [
  'consultation',
  'acte',
  'examen',
  'soins',
  'pharmacie',
];

function computeBillingTotals(items: BillingItem[], coverageRate: number) {
  const subtotalFcfa = Math.max(
    0,
    Math.round(items.reduce((sum, item) => sum + Math.max(0, item.totalFcfa), 0)),
  );
  const safeRate = Math.max(0, Math.min(100, Math.round(coverageRate)));
  const insuranceShareFcfa = Math.round((subtotalFcfa * safeRate) / 100);
  const patientShareFcfa = Math.max(0, subtotalFcfa - insuranceShareFcfa);
  return { subtotalFcfa, insuranceShareFcfa, patientShareFcfa };
}

function defaultValidUntilDate(): string {
  const dt = new Date(Date.now() + 15 * 86400000);
  return dt.toISOString().slice(0, 10);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function DocumentsModule({
  patients,
  doctors,
  devisList,
  facturesList,
  ordonnancesList,
  loading,
  onNavigateToCaisse,
}: DocumentsModuleProps) {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole, effectiveServices } =
    useAuth();

  const canAccessMedicalOrdonnances =
    effectiveRole === 'admin' ||
    effectiveRole === 'directeur_general' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier' ||
    effectiveRole === 'pharmacien';
  const canWriteOrdonnances = effectiveRole === 'admin' || effectiveRole === 'medecin';
  const canReadBilling =
    effectiveRole === 'admin' ||
    effectiveRole === 'directeur_general' ||
    effectiveRole === 'accueil' ||
    effectiveRole === 'caissier' ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier';
  const canWriteBilling =
    effectiveRole === 'admin' ||
    effectiveRole === 'accueil' ||
    effectiveRole === 'caissier';
  const canSettleAtCaisse =
    Boolean(onNavigateToCaisse) &&
    (effectiveRole === 'admin' ||
      (effectiveRole === 'caissier' && effectiveServices.includes('caisse')));

  const [subTab, setSubTab] = useState<DocSubTab>(() =>
    !canReadBilling || effectiveRole === 'medecin' || effectiveRole === 'infirmier'
      ? 'ordonnances'
      : 'devis',
  );

  useEffect(() => {
    if (!canReadBilling && subTab !== 'ordonnances') {
      setSubTab('ordonnances');
    } else if (!canAccessMedicalOrdonnances && subTab === 'ordonnances') {
      setSubTab('devis');
    }
  }, [canReadBilling, canAccessMedicalOrdonnances, subTab]);
  const [search, setSearch] = useState('');
  const [printablePayload, setPrintablePayload] = useState<PrintableDocumentPayload | null>(null);

  // --- Modale Devis / Facture ---
  const [billingModalType, setBillingModalType] = useState<'devis' | 'facture' | null>(null);
  const [editingDevis, setEditingDevis] = useState<Devis | null>(null);
  const [editingFacture, setEditingFacture] = useState<Facture | null>(null);
  const [linkedQuoteId, setLinkedQuoteId] = useState('');
  const [billPatientId, setBillPatientId] = useState('');
  const [billItems, setBillItems] = useState<BillingItem[]>([
    {
      label: 'Consultation médicale',
      category: 'consultation',
      quantity: 1,
      unitPriceFcfa: 10000,
      totalFcfa: 10000,
    },
  ]);
  const [devisStatus, setDevisStatus] = useState<DevisStatus>('valide');
  const [devisValidUntil, setDevisValidUntil] = useState(defaultValidUntilDate);
  const [factureStatus, setFactureStatus] = useState<PaymentStatus>('emise');
  const [factureIssuedDate, setFactureIssuedDate] = useState(todayIsoDate);
  const [billNotes, setBillNotes] = useState('');
  const [billError, setBillError] = useState<string | null>(null);
  const [savingBill, setSavingBill] = useState(false);

  // --- Modale Ordonnance ---
  const [ordoModalOpen, setOrdoModalOpen] = useState(false);
  const [editingOrdo, setEditingOrdo] = useState<Ordonnance | null>(null);
  const [ordoPatientId, setOrdoPatientId] = useState('');
  const [ordoDoctorId, setOrdoDoctorId] = useState('');
  const [ordoDate, setOrdoDate] = useState(todayIsoDate);
  const [ordoMeds, setOrdoMeds] = useState<MedicationLine[]>([
    {
      drugName: '',
      dosage: '',
      frequency: '',
      duration: '',
      instructions: '',
    },
  ]);
  const [ordoRecommendations, setOrdoRecommendations] = useState('');
  const [ordoError, setOrdoError] = useState<string | null>(null);
  const [savingOrdo, setSavingOrdo] = useState(false);

  const patientsMap = useMemo(() => {
    const m = new Map<string, Patient>();
    for (const p of patients) m.set(p.id, p);
    return m;
  }, [patients]);

  const doctorsMap = useMemo(() => {
    const m = new Map<string, Doctor>();
    for (const d of doctors) m.set(d.id, d);
    return m;
  }, [doctors]);

  const clinicMeta = useMemo(
    () => buildPdfClinicMeta(clinic, userAccount?.clinicName || 'Centre de Santé'),
    [clinic, userAccount],
  );

  const actorName = clampString(
    userAccount?.displayName || firebaseUser?.displayName || 'Utilisateur',
    100,
  );

  const logExportAudit = (
    actionType: 'pdf' | 'print',
    payload: PrintableDocumentPayload,
  ) => {
    if (!firebaseUser || !clinicId || effectiveRole === 'aucun') return;
    let entityType: AuditEntityType = 'devis';
    let entityId = '';
    let entityLabel = '';
    let docTitle = '';

    if (payload.type === 'devis') {
      entityType = 'devis';
      entityId = payload.devis.id;
      entityLabel = `${payload.devis.quoteNumber} · ${payload.devis.patientName}`;
      docTitle = 'Devis médical';
    } else if (payload.type === 'facture') {
      entityType = 'facture';
      entityId = payload.facture.id;
      entityLabel = `${payload.facture.invoiceNumber} · ${payload.facture.patientName}`;
      docTitle = 'Facture';
    } else if (payload.type === 'ordonnance') {
      entityType = 'ordonnance';
      entityId = payload.ordonnance.id;
      entityLabel = `${payload.ordonnance.prescriptionNumber} · ${payload.ordonnance.patientName}`;
      docTitle = 'Ordonnance médicale';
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

  // --- Filtrage ---
  const filteredDevis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return devisList;
    return devisList.filter(
      (d) =>
        d.quoteNumber.toLowerCase().includes(q) ||
        d.patientName.toLowerCase().includes(q) ||
        d.patientCode.toLowerCase().includes(q) ||
        d.insuranceProvider.toLowerCase().includes(q),
    );
  }, [devisList, search]);

  const filteredFactures = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return facturesList;
    return facturesList.filter(
      (f) =>
        f.invoiceNumber.toLowerCase().includes(q) ||
        f.patientName.toLowerCase().includes(q) ||
        f.patientCode.toLowerCase().includes(q) ||
        f.insuranceProvider.toLowerCase().includes(q),
    );
  }, [facturesList, search]);

  const filteredOrdonnances = useMemo(() => {
    if (!canAccessMedicalOrdonnances) return [];
    const q = search.trim().toLowerCase();
    if (!q) return ordonnancesList;
    return ordonnancesList.filter(
      (o) =>
        o.prescriptionNumber.toLowerCase().includes(q) ||
        o.patientName.toLowerCase().includes(q) ||
        o.patientCode.toLowerCase().includes(q) ||
        o.doctorName.toLowerCase().includes(q),
    );
  }, [ordonnancesList, search, canAccessMedicalOrdonnances]);

  // --- Ouverture création / édition Devis & Facture ---
  const openCreateDevis = () => {
    const firstPatient = patients[0];
    const docFee = firstPatient
      ? (doctorsMap.get(firstPatient.primaryDoctorId)?.consultationFeeFcfa ?? 10000)
      : 10000;
    setEditingDevis(null);
    setEditingFacture(null);
    setLinkedQuoteId('');
    setBillPatientId(firstPatient?.id ?? '');
    setBillItems([
      {
        label: 'Consultation médicale',
        category: 'consultation',
        quantity: 1,
        unitPriceFcfa: docFee,
        totalFcfa: docFee,
      },
    ]);
    setDevisStatus('valide');
    setDevisValidUntil(defaultValidUntilDate());
    setBillNotes('');
    setBillError(null);
    setBillingModalType('devis');
  };

  const openEditDevis = (dev: Devis) => {
    setEditingDevis(dev);
    setEditingFacture(null);
    setLinkedQuoteId('');
    setBillPatientId(dev.patientId);
    setBillItems(dev.items.map((item) => ({ ...item })));
    setDevisStatus(dev.status);
    setDevisValidUntil(dev.validUntil);
    setBillNotes(dev.notes);
    setBillError(null);
    setBillingModalType('devis');
  };

  const openCreateFacture = (fromDevis?: Devis) => {
    setEditingDevis(null);
    setEditingFacture(null);
    if (fromDevis) {
      setLinkedQuoteId(fromDevis.id);
      setBillPatientId(fromDevis.patientId);
      setBillItems(fromDevis.items.map((item) => ({ ...item })));
      setFactureStatus(fromDevis.patientShareFcfa === 0 ? 'payee' : 'emise');
      setFactureIssuedDate(todayIsoDate());
      setBillNotes(fromDevis.notes || `Facture établie d'après le devis ${fromDevis.quoteNumber}`);
    } else {
      const firstPatient = patients[0];
      const docFee = firstPatient
        ? (doctorsMap.get(firstPatient.primaryDoctorId)?.consultationFeeFcfa ?? 10000)
        : 10000;
      setLinkedQuoteId('');
      setBillPatientId(firstPatient?.id ?? '');
      setBillItems([
        {
          label: 'Consultation médicale',
          category: 'consultation',
          quantity: 1,
          unitPriceFcfa: docFee,
          totalFcfa: docFee,
        },
      ]);
      setFactureStatus('emise');
      setFactureIssuedDate(todayIsoDate());
      setBillNotes('');
    }
    setBillError(null);
    setBillingModalType('facture');
  };

  const openEditFacture = (fac: Facture) => {
    setEditingDevis(null);
    setEditingFacture(fac);
    setLinkedQuoteId(fac.quoteId);
    setBillPatientId(fac.patientId);
    setBillItems(fac.items.map((item) => ({ ...item })));
    setFactureStatus(fac.paymentStatus);
    setFactureIssuedDate(fac.issuedDate);
    setBillNotes(fac.notes);
    setBillError(null);
    setBillingModalType('facture');
  };

  const selectedBillPatient = patientsMap.get(billPatientId);
  const effectiveCoverageRate = editingDevis
    ? editingDevis.coverageRate
    : editingFacture
      ? editingFacture.coverageRate
      : (selectedBillPatient?.coverageRate ?? 0);

  const billTotals = useMemo(
    () => computeBillingTotals(billItems, effectiveCoverageRate),
    [billItems, effectiveCoverageRate],
  );

  const updateBillItem = (idx: number, patch: Partial<BillingItem>) => {
    setBillItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        const qty = Math.max(1, Math.min(100, Math.round(Number(next.quantity) || 1)));
        const price = Math.max(0, Math.min(5000000, Math.round(Number(next.unitPriceFcfa) || 0)));
        return {
          ...next,
          quantity: qty,
          unitPriceFcfa: price,
          totalFcfa: qty * price,
        };
      }),
    );
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteBilling || !billingModalType) return;

    const patient = patientsMap.get(billPatientId);
    if (!patient && !editingDevis && !editingFacture) {
      setBillError('Sélectionnez un patient.');
      return;
    }

    const sanitizedItems: BillingItem[] = billItems
      .map((item) => {
        const label = clampString(item.label, 120);
        const qty = Math.max(1, Math.min(100, Math.round(Number(item.quantity) || 1)));
        const unit = Math.max(0, Math.min(5000000, Math.round(Number(item.unitPriceFcfa) || 0)));
        return {
          label,
          category: item.category,
          quantity: qty,
          unitPriceFcfa: unit,
          totalFcfa: qty * unit,
        };
      })
      .filter((item) => item.label.length >= 1)
      .slice(0, 20);

    if (sanitizedItems.length === 0) {
      setBillError('Ajoutez au moins une ligne de prestation avec un libellé.');
      return;
    }

    const coverage = editingDevis
      ? editingDevis.coverageRate
      : editingFacture
        ? editingFacture.coverageRate
        : (patient?.coverageRate ?? 0);
    const { subtotalFcfa, insuranceShareFcfa, patientShareFcfa } = computeBillingTotals(
      sanitizedItems,
      coverage,
    );

    setSavingBill(true);
    setBillError(null);

    try {
      if (billingModalType === 'devis') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(devisValidUntil)) {
          setBillError('Date de validité invalide.');
          setSavingBill(false);
          return;
        }

        if (editingDevis) {
          await updateDoc(doc(db, 'clinics', clinicId, 'devis', editingDevis.id), {
            insuranceProvider: editingDevis.insuranceProvider,
            coverageRate: editingDevis.coverageRate,
            items: sanitizedItems,
            subtotalFcfa,
            insuranceShareFcfa,
            patientShareFcfa,
            status: devisStatus,
            validUntil: devisValidUntil,
            notes: clampString(billNotes, 400),
            updatedAt: serverTimestamp(),
          });

          await recordAuditLog({
            clinicId,
            action: 'modification',
            entityType: 'devis',
            entityId: editingDevis.id,
            entityLabel: `${editingDevis.quoteNumber} · ${editingDevis.patientName}`,
            details: `Mise à jour devis (${DEVIS_STATUS_LABELS[devisStatus]} · Part patient : ${formatFcfa(patientShareFcfa)}).`,
            actorUid: firebaseUser.uid,
            actorName,
            actorRole: effectiveRole as ActiveRole,
          });
        } else if (patient) {
          const seq = String(devisList.length + 1).padStart(3, '0');
          const quoteNumber = `DEV-2026-${seq}${String(Date.now()).slice(-3)}`.slice(0, 32);
          const ref = await addDoc(collection(db, 'clinics', clinicId, 'devis'), {
            quoteNumber,
            patientId: patient.id,
            patientCode: patient.patientCode,
            patientName: patient.fullName,
            insuranceProvider: patient.insuranceProvider || 'Aucune',
            coverageRate: patient.coverageRate,
            items: sanitizedItems,
            subtotalFcfa,
            insuranceShareFcfa,
            patientShareFcfa,
            status: devisStatus,
            validUntil: devisValidUntil,
            notes: clampString(billNotes, 400),
            createdByUid: firebaseUser.uid,
            createdByName: actorName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          await recordAuditLog({
            clinicId,
            action: 'creation',
            entityType: 'devis',
            entityId: ref.id,
            entityLabel: `${quoteNumber} · ${patient.fullName}`,
            details: `Création devis (${formatFcfa(subtotalFcfa)} brut · Reste patient : ${formatFcfa(patientShareFcfa)}).`,
            actorUid: firebaseUser.uid,
            actorName,
            actorRole: effectiveRole as ActiveRole,
          });
        }
      } else {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(factureIssuedDate)) {
          setBillError("Date d'émission invalide.");
          setSavingBill(false);
          return;
        }
        // Toute facture émise depuis Documents démarre à 0 FCFA encaissé :
        // les règlements s'effectuent exclusivement à la rubrique Caisse.
        const paid = 0;
        const balance = patientShareFcfa;
        const computedStatus: PaymentStatus =
          editingFacture && factureStatus === 'annulee'
            ? 'annulee'
            : patientShareFcfa === 0
              ? 'payee'
              : 'emise';
        const computedMethod = patientShareFcfa === 0 ? 'assurance' : 'especes';

        if (editingFacture) {
          if (editingFacture.amountPaidFcfa > 0 || editingFacture.paymentStatus !== 'emise') {
            setBillError(
              'Cette facture comporte déjà un encaissement ou est soldée. Utilisez la rubrique Caisse pour toute opération financière.',
            );
            setSavingBill(false);
            return;
          }

          await updateDoc(doc(db, 'clinics', clinicId, 'factures', editingFacture.id), {
            insuranceProvider: editingFacture.insuranceProvider,
            coverageRate: editingFacture.coverageRate,
            items: sanitizedItems,
            subtotalFcfa,
            insuranceShareFcfa,
            patientShareFcfa,
            amountPaidFcfa: paid,
            balanceDueFcfa: balance,
            paymentMethod: editingFacture.paymentMethod,
            paymentStatus: computedStatus,
            notes: clampString(billNotes, 400),
            updatedAt: serverTimestamp(),
          });

          await recordAuditLog({
            clinicId,
            action: 'modification',
            entityType: 'facture',
            entityId: editingFacture.id,
            entityLabel: `${editingFacture.invoiceNumber} · ${editingFacture.patientName}`,
            details: `Mise à jour facture en attente (${PAYMENT_STATUS_LABELS[computedStatus]} · Reste à encaisser en Caisse : ${formatFcfa(balance)}).`,
            actorUid: firebaseUser.uid,
            actorName,
            actorRole: effectiveRole as ActiveRole,
          });
        } else if (patient) {
          const seq = String(facturesList.length + 1).padStart(3, '0');
          const invoiceNumber = `FAC-2026-${seq}${String(Date.now()).slice(-3)}`.slice(0, 32);
          const ref = await addDoc(collection(db, 'clinics', clinicId, 'factures'), {
            invoiceNumber,
            quoteId: linkedQuoteId,
            patientId: patient.id,
            patientCode: patient.patientCode,
            patientName: patient.fullName,
            insuranceProvider: patient.insuranceProvider || 'Aucune',
            coverageRate: patient.coverageRate,
            items: sanitizedItems,
            subtotalFcfa,
            insuranceShareFcfa,
            patientShareFcfa,
            amountPaidFcfa: paid,
            balanceDueFcfa: balance,
            paymentMethod: computedMethod,
            paymentStatus: computedStatus,
            issuedDate: factureIssuedDate,
            notes: clampString(billNotes, 400),
            createdByUid: firebaseUser.uid,
            createdByName: actorName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (linkedQuoteId) {
            const sourceQuote = devisList.find((q) => q.id === linkedQuoteId);
            if (sourceQuote && sourceQuote.status !== 'accepte') {
              await updateDoc(doc(db, 'clinics', clinicId, 'devis', linkedQuoteId), {
                status: 'accepte',
                updatedAt: serverTimestamp(),
              });
            }
          }

          await recordAuditLog({
            clinicId,
            action: 'creation',
            entityType: 'facture',
            entityId: ref.id,
            entityLabel: `${invoiceNumber} · ${patient.fullName}`,
            details: `Émission facture (${PAYMENT_STATUS_LABELS[computedStatus]} · À encaisser en Caisse : ${formatFcfa(balance)}).`,
            actorUid: firebaseUser.uid,
            actorName,
            actorRole: effectiveRole as ActiveRole,
          });
        }
      }

      setBillingModalType(null);
    } catch (error) {
      handleFirestoreError(
        error,
        editingDevis || editingFacture ? OperationType.UPDATE : OperationType.CREATE,
        `clinics/${clinicId}/${billingModalType === 'devis' ? 'devis' : 'factures'}`,
      );
    } finally {
      setSavingBill(false);
    }
  };

  // --- Ouverture création / édition Ordonnance ---
  const openCreateOrdonnance = () => {
    const firstPatient = patients[0];
    const defaultDoc =
      (userAccount?.linkedDoctorId && doctorsMap.get(userAccount.linkedDoctorId)) ||
      (firstPatient && doctorsMap.get(firstPatient.primaryDoctorId)) ||
      doctors[0];
    setEditingOrdo(null);
    setOrdoPatientId(firstPatient?.id ?? '');
    setOrdoDoctorId(defaultDoc?.id ?? '');
    setOrdoDate(todayIsoDate());
    setOrdoMeds([
      {
        drugName: '',
        dosage: '',
        frequency: '',
        duration: '',
        instructions: '',
      },
    ]);
    setOrdoRecommendations('');
    setOrdoError(null);
    setOrdoModalOpen(true);
  };

  const openEditOrdonnance = (ord: Ordonnance) => {
    setEditingOrdo(ord);
    setOrdoPatientId(ord.patientId);
    setOrdoDoctorId(ord.doctorId);
    setOrdoDate(ord.prescribedDate);
    setOrdoMeds(ord.medications.map((m) => ({ ...m })));
    setOrdoRecommendations(ord.recommendations);
    setOrdoError(null);
    setOrdoModalOpen(true);
  };

  const handleSaveOrdonnance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canWriteOrdonnances) return;

    const patient = patientsMap.get(ordoPatientId);
    const doctor = doctorsMap.get(ordoDoctorId);
    if (!patient && !editingOrdo) {
      setOrdoError('Veuillez sélectionner un patient.');
      return;
    }
    if (!doctor) {
      setOrdoError('Veuillez sélectionner un médecin prescripteur.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ordoDate)) {
      setOrdoError('Date de prescription invalide.');
      return;
    }

    const sanitizedMeds: MedicationLine[] = ordoMeds
      .map((m) => ({
        drugName: clampString(m.drugName, 120),
        dosage: clampString(m.dosage, 80),
        frequency: clampString(m.frequency, 80),
        duration: clampString(m.duration, 60),
        instructions: clampString(m.instructions, 200),
      }))
      .filter((m) => m.drugName && m.dosage && m.frequency && m.duration)
      .slice(0, 20);

    if (sanitizedMeds.length === 0) {
      setOrdoError(
        'Ajoutez au moins un médicament complet (nom, dosage, posologie et durée).',
      );
      return;
    }

    setSavingOrdo(true);
    setOrdoError(null);

    try {
      if (editingOrdo) {
        await updateDoc(doc(db, 'clinics', clinicId, 'ordonnances', editingOrdo.id), {
          doctorId: doctor.id,
          doctorName: clampString(doctor.fullName, 120),
          doctorRegNumber: clampString(doctor.registrationNumber, 40),
          medications: sanitizedMeds,
          recommendations: clampString(ordoRecommendations, 1000),
          prescribedDate: ordoDate,
          updatedAt: serverTimestamp(),
        });

        await recordAuditLog({
          clinicId,
          action: 'modification',
          entityType: 'ordonnance',
          entityId: editingOrdo.id,
          entityLabel: `${editingOrdo.prescriptionNumber} · ${editingOrdo.patientName}`,
          details: `Modification ordonnance (${sanitizedMeds.length} médicament(s) · ${doctor.fullName}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      } else if (patient) {
        const seq = String(ordonnancesList.length + 1).padStart(3, '0');
        const prescriptionNumber = `ORD-2026-${seq}${String(Date.now()).slice(-3)}`.slice(0, 32);

        const ref = await addDoc(collection(db, 'clinics', clinicId, 'ordonnances'), {
          prescriptionNumber,
          patientId: patient.id,
          patientCode: patient.patientCode,
          patientName: patient.fullName,
          doctorId: doctor.id,
          doctorName: clampString(doctor.fullName, 120),
          doctorRegNumber: clampString(doctor.registrationNumber, 40),
          medications: sanitizedMeds,
          recommendations: clampString(ordoRecommendations, 1000),
          prescribedDate: ordoDate,
          createdByUid: firebaseUser.uid,
          createdByName: actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'ordonnance',
          entityId: ref.id,
          entityLabel: `${prescriptionNumber} · ${patient.fullName}`,
          details: `Création ordonnance médicale (${sanitizedMeds.length} médicament(s) · ${doctor.fullName}).`,
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: effectiveRole as ActiveRole,
        });
      }

      setOrdoModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingOrdo ? OperationType.UPDATE : OperationType.CREATE,
        `clinics/${clinicId}/ordonnances`,
      );
    } finally {
      setSavingOrdo(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Devis, factures &amp; ordonnances
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {effectiveRole === 'directeur_general'
              ? 'Consultation, impression et téléchargement PDF en lecture seule des pièces financières (FCFA) et ordonnances.'
              : 'Émission, impression et téléchargement PDF des pièces financières (FCFA) et médicales.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'devis' && canWriteBilling && (
            <button
              type="button"
              disabled={patients.length === 0}
              onClick={openCreateDevis}
              className="min-h-[42px] px-4 py-2 bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau devis</span>
            </button>
          )}
          {subTab === 'factures' && canWriteBilling && (
            <button
              type="button"
              disabled={patients.length === 0}
              onClick={() => openCreateFacture()}
              className="min-h-[42px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle facture</span>
            </button>
          )}
          {subTab === 'ordonnances' && canWriteOrdonnances && (
            <button
              type="button"
              disabled={patients.length === 0 || doctors.length === 0}
              onClick={openCreateOrdonnance}
              className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle ordonnance</span>
            </button>
          )}
        </div>
      </div>

      {/* Sous-onglets + Recherche */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
          {canReadBilling && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('devis')}
                className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  subTab === 'devis'
                    ? 'bg-white text-[#0B2239] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-700" />
                <span>Devis ({devisList.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('factures')}
                className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  subTab === 'factures'
                    ? 'bg-white text-[#0B2239] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-700" />
                <span>Factures ({facturesList.length})</span>
              </button>
            </>
          )}
          {canAccessMedicalOrdonnances ? (
            <button
              type="button"
              onClick={() => setSubTab('ordonnances')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                subTab === 'ordonnances'
                  ? 'bg-white text-[#0B2239] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Pill className="w-3.5 h-3.5 text-teal-700" />
              <span>Ordonnances ({ordonnancesList.length})</span>
            </button>
          ) : (
            <span className="px-3 py-1.5 text-[11px] text-slate-500 inline-flex items-center gap-1 whitespace-nowrap">
              <Lock className="w-3 h-3 shrink-0" />
              Ordonnances réservées au personnel médical
            </span>
          )}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="N° pièce, patient, médecin…"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE7EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
          />
        </div>
      </div>

      {/* Liste active */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : subTab === 'devis' ? (
          filteredDevis.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucun devis trouvé. {canWriteBilling && 'Cliquez sur « Nouveau devis » pour commencer.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredDevis.map((dev) => {
                const pat = patientsMap.get(dev.patientId);
                return (
                  <div
                    key={dev.id}
                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono font-bold text-[#0B2239]">{dev.quoteNumber}</span>
                        <span className="font-semibold text-slate-900">{dev.patientName}</span>
                        <span className="text-xs font-mono text-slate-500">({dev.patientCode})</span>
                        <span
                          className={`text-xs font-semibold ${
                            dev.status === 'accepte'
                              ? 'text-emerald-700'
                              : dev.status === 'expire'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          · {DEVIS_STATUS_LABELS[dev.status]}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        Total : {formatFcfa(dev.subtotalFcfa)} · Assurance ({dev.coverageRate} %) :{' '}
                        {formatFcfa(dev.insuranceShareFcfa)} ·{' '}
                        <strong className="text-[#0B2239]">
                          Part patient : {formatFcfa(dev.patientShareFcfa)}
                        </strong>{' '}
                        · Valable jusqu’au {formatDateFr(dev.validUntil)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {canWriteBilling && (effectiveRole === 'admin' || dev.status !== 'accepte') && (
                        <button
                          type="button"
                          onClick={() => openEditDevis(dev)}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          Modifier
                        </button>
                      )}
                      {canWriteBilling && dev.status !== 'accepte' && dev.status !== 'expire' && (
                        <button
                          type="button"
                          onClick={() => openCreateFacture(dev)}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>Facturer</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setPrintablePayload({ type: 'devis', devis: dev, patient: pat })
                        }
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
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
                            patient: pat,
                          };
                          triggerDirectPdfDownload(p, clinicMeta);
                          logExportAudit('pdf', p);
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-white bg-[#0B2239] hover:bg-[#133252] rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : subTab === 'factures' ? (
          filteredFactures.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucune facture trouvée.{' '}
              {canWriteBilling && 'Cliquez sur « Nouvelle facture » pour commencer.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredFactures.map((fac) => {
                const pat = patientsMap.get(fac.patientId);
                const canEditUnpaid =
                  canWriteBilling &&
                  fac.amountPaidFcfa === 0 &&
                  fac.paymentStatus === 'emise';
                const needsPayment =
                  fac.paymentStatus !== 'annulee' && fac.balanceDueFcfa > 0;
                return (
                  <div
                    key={fac.id}
                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono font-bold text-[#0B2239]">
                          {fac.invoiceNumber}
                        </span>
                        <span className="font-semibold text-slate-900">{fac.patientName}</span>
                        <span className="text-xs font-mono text-slate-500">({fac.patientCode})</span>
                        <span
                          className={`text-xs font-semibold ${
                            fac.paymentStatus === 'payee'
                              ? 'text-emerald-700'
                              : fac.paymentStatus === 'annulee'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          · {PAYMENT_STATUS_LABELS[fac.paymentStatus]}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        Net patient : {formatFcfa(fac.patientShareFcfa)} · Encaissé :{' '}
                        <strong className="text-emerald-800">
                          {formatFcfa(fac.amountPaidFcfa)}
                        </strong>{' '}
                        · Reste dû :{' '}
                        <strong
                          className={fac.balanceDueFcfa > 0 ? 'text-amber-800' : 'text-slate-700'}
                        >
                          {formatFcfa(fac.balanceDueFcfa)}
                        </strong>{' '}
                        · {PAYMENT_METHOD_LABELS[fac.paymentMethod]} · {formatDateFr(fac.issuedDate)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {needsPayment && canSettleAtCaisse && (
                        <button
                          type="button"
                          onClick={() => onNavigateToCaisse?.()}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          <span>Régler à la Caisse</span>
                        </button>
                      )}
                      {needsPayment && !canSettleAtCaisse && canWriteBilling && (
                        <span className="px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
                          À régler en Caisse
                        </span>
                      )}
                      {canEditUnpaid && (
                        <button
                          type="button"
                          onClick={() => openEditFacture(fac)}
                          className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          Modifier
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setPrintablePayload({ type: 'facture', facture: fac, patient: pat })
                        }
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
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
                            patient: pat,
                          };
                          triggerDirectPdfDownload(p, clinicMeta);
                          logExportAudit('pdf', p);
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : !canAccessMedicalOrdonnances ? (
          <div className="p-10 text-center text-xs text-slate-600">
            Accès refusé : les ordonnances médicales sont strictement réservées aux médecins,
            infirmiers et administrateurs.
          </div>
        ) : filteredOrdonnances.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Aucune ordonnance enregistrée.{' '}
            {canWriteOrdonnances && 'Cliquez sur « Nouvelle ordonnance » pour prescrire.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredOrdonnances.map((ord) => {
              const pat = patientsMap.get(ord.patientId);
              return (
                <div
                  key={ord.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono font-bold text-[#0B2239]">
                        {ord.prescriptionNumber}
                      </span>
                      <span className="font-semibold text-slate-900">{ord.patientName}</span>
                      <span className="text-xs font-mono text-slate-500">({ord.patientCode})</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      Prescrite par <strong className="text-teal-800">{ord.doctorName}</strong> (
                      {ord.doctorRegNumber}) · {formatDateFr(ord.prescribedDate)} ·{' '}
                      {ord.medications.length} médicament(s)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {canWriteOrdonnances && (
                      <button
                        type="button"
                        onClick={() => openEditOrdonnance(ord)}
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        Modifier
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setPrintablePayload({ type: 'ordonnance', ordonnance: ord, patient: pat })
                      }
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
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
                          patient: pat,
                        };
                        triggerDirectPdfDownload(p, clinicMeta);
                        logExportAudit('pdf', p);
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modale Devis / Facture */}
      {billingModalType && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h2 className="text-base font-bold text-[#0B2239] flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-teal-700" />
                <span>
                  {billingModalType === 'devis'
                    ? editingDevis
                      ? `Modifier ${editingDevis.quoteNumber}`
                      : 'Nouveau devis médical (FCFA)'
                    : editingFacture
                      ? `Modifier ${editingFacture.invoiceNumber}`
                      : 'Émettre une facture (FCFA)'}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setBillingModalType(null)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveBilling(e)} className="p-5 space-y-4">
              {billError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {billError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Patient *
                  </label>
                  <select
                    required
                    disabled={Boolean(editingDevis || editingFacture)}
                    value={billPatientId}
                    onChange={(e) => setBillPatientId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="" disabled>
                      Choisir un patient…
                    </option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.patientCode} · {p.coverageRate}%)
                      </option>
                    ))}
                  </select>
                </div>

                {billingModalType === 'devis' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Statut
                      </label>
                      <select
                        value={devisStatus}
                        onChange={(e) => setDevisStatus(e.target.value as DevisStatus)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="brouillon">Brouillon</option>
                        <option value="valide">Validé</option>
                        <option value="accepte">Accepté</option>
                        <option value="expire">Expiré</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Valable jusqu’au
                      </label>
                      <input
                        type="date"
                        required
                        value={devisValidUntil}
                        onChange={(e) => setDevisValidUntil(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Date d’émission *
                    </label>
                    <input
                      type="date"
                      required
                      disabled={Boolean(editingFacture)}
                      value={factureIssuedDate}
                      onChange={(e) => setFactureIssuedDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100"
                    />
                  </div>
                )}
              </div>

              {/* Lignes d'actes / prestations */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Prestations &amp; tarifs (FCFA)
                  </span>
                  {billItems.length < 20 && (
                    <button
                      type="button"
                      onClick={() =>
                        setBillItems((prev) => [
                          ...prev,
                          {
                            label: '',
                            category: 'acte',
                            quantity: 1,
                            unitPriceFcfa: 5000,
                            totalFcfa: 5000,
                          },
                        ])
                      }
                      className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ajouter une ligne
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {billItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center border border-[#DDE7EA] rounded-lg p-2.5 bg-[#F9FCFC]"
                    >
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={item.label}
                        onChange={(e) => updateBillItem(idx, { label: e.target.value })}
                        placeholder="Acte, consultation, examen…"
                        className="col-span-12 sm:col-span-5 min-h-[38px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      />
                      <select
                        value={item.category}
                        onChange={(e) =>
                          updateBillItem(idx, {
                            category: e.target.value as BillingItemCategory,
                          })
                        }
                        className="col-span-12 sm:col-span-3 min-h-[38px] px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {BILLING_CATEGORY_LABELS[c]}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={item.quantity}
                        onChange={(e) =>
                          updateBillItem(idx, { quantity: Number(e.target.value) })
                        }
                        aria-label="Quantité"
                        className="col-span-4 sm:col-span-1 min-h-[38px] px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono tabular-nums text-right"
                      />
                      <input
                        type="number"
                        min={0}
                        max={5000000}
                        step={500}
                        value={item.unitPriceFcfa}
                        onChange={(e) =>
                          updateBillItem(idx, { unitPriceFcfa: Number(e.target.value) })
                        }
                        aria-label="Prix unitaire FCFA"
                        className="col-span-6 sm:col-span-2 min-h-[38px] px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono tabular-nums text-right"
                      />
                      <div className="col-span-2 sm:col-span-1 flex justify-end">
                        {billItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setBillItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Supprimer ligne"
                            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Récapitulatif FCFA */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 border border-amber-200 bg-amber-50/40 rounded-lg p-3 text-xs">
                <div>
                  <p className="text-slate-500">Sous-total brut</p>
                  <p className="font-mono tabular-nums font-bold text-[#0B2239]">
                    {formatFcfa(billTotals.subtotalFcfa)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Assurance ({effectiveCoverageRate} %)</p>
                  <p className="font-mono tabular-nums font-bold text-emerald-700">
                    {formatFcfa(billTotals.insuranceShareFcfa)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">À charge patient</p>
                  <p className="font-mono tabular-nums font-bold text-amber-800">
                    {formatFcfa(billTotals.patientShareFcfa)}
                  </p>
                </div>
              </div>

              {billingModalType === 'facture' && (
                <div className="border border-teal-200 bg-teal-50/50 rounded-lg p-3.5 space-y-3">
                  <div className="flex items-start gap-2.5 text-xs text-teal-950">
                    <Banknote className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Règlement centralisé à la Caisse :</strong> toute facture est émise en
                      attente (<span className="font-mono">0 FCFA</span> encaissé ici). Les
                      paiements (espèces, Mobile Money, carte, assurance) et l’émission du reçu
                      officiel s’effectuent exclusivement dans la rubrique <strong>Caisse</strong>.
                    </p>
                  </div>
                  {editingFacture && editingFacture.amountPaidFcfa === 0 && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Statut de la facture en attente
                      </label>
                      <select
                        value={factureStatus === 'annulee' ? 'annulee' : 'emise'}
                        onChange={(e) =>
                          setFactureStatus(e.target.value === 'annulee' ? 'annulee' : 'emise')
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="emise">Émise (en attente de règlement à la Caisse)</option>
                        <option value="annulee">Annuler cette facture</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observations (sans mention de diagnostic médical)
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={billNotes}
                  onChange={(e) => setBillNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setBillingModalType(null)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingBill}
                  className="min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingBill
                    ? 'Enregistrement…'
                    : billingModalType === 'devis'
                      ? 'Enregistrer le devis'
                      : 'Enregistrer la facture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Ordonnance Médicale */}
      {ordoModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h2 className="text-base font-bold text-[#0B2239] flex items-center gap-2">
                <Pill className="w-4 h-4 text-teal-700" />
                <span>
                  {editingOrdo
                    ? `Modifier ${editingOrdo.prescriptionNumber}`
                    : 'Nouvelle ordonnance médicale'}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setOrdoModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveOrdonnance(e)} className="p-5 space-y-4">
              {ordoError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {ordoError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Patient *
                  </label>
                  <select
                    required
                    disabled={Boolean(editingOrdo)}
                    value={ordoPatientId}
                    onChange={(e) => setOrdoPatientId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="" disabled>
                      Patient…
                    </option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.patientCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Médecin prescripteur *
                  </label>
                  <select
                    required
                    value={ordoDoctorId}
                    onChange={(e) => setOrdoDoctorId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="" disabled>
                      Médecin…
                    </option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName} ({d.registrationNumber})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date de prescription *
                  </label>
                  <input
                    type="date"
                    required
                    value={ordoDate}
                    onChange={(e) => setOrdoDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Médicaments &amp; posologie
                  </span>
                  {ordoMeds.length < 20 && (
                    <button
                      type="button"
                      onClick={() =>
                        setOrdoMeds((prev) => [
                          ...prev,
                          {
                            drugName: '',
                            dosage: '',
                            frequency: '',
                            duration: '',
                            instructions: '',
                          },
                        ])
                      }
                      className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ajouter médicament
                    </button>
                  )}
                </div>

                {ordoMeds.map((med, idx) => (
                  <div
                    key={idx}
                    className="border border-[#DDE7EA] rounded-lg p-3 bg-[#F9FCFC] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0B2239]">
                        Ligne {idx + 1}
                      </span>
                      {ordoMeds.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOrdoMeds((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Retirer médicament"
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={med.drugName}
                        onChange={(e) =>
                          setOrdoMeds((prev) =>
                            prev.map((m, i) =>
                              i === idx ? { ...m, drugName: e.target.value } : m,
                            ),
                          )
                        }
                        placeholder="Médicament (ex. : Paracétamol 1000 mg)"
                        className="min-h-[38px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      />
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={med.dosage}
                        onChange={(e) =>
                          setOrdoMeds((prev) =>
                            prev.map((m, i) =>
                              i === idx ? { ...m, dosage: e.target.value } : m,
                            ),
                          )
                        }
                        placeholder="Forme / Dosage (ex. : 1 comprimé)"
                        className="min-h-[38px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      />
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={med.frequency}
                        onChange={(e) =>
                          setOrdoMeds((prev) =>
                            prev.map((m, i) =>
                              i === idx ? { ...m, frequency: e.target.value } : m,
                            ),
                          )
                        }
                        placeholder="Fréquence (ex. : Matin, midi et soir)"
                        className="min-h-[38px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      />
                      <input
                        type="text"
                        required
                        maxLength={60}
                        value={med.duration}
                        onChange={(e) =>
                          setOrdoMeds((prev) =>
                            prev.map((m, i) =>
                              i === idx ? { ...m, duration: e.target.value } : m,
                            ),
                          )
                        }
                        placeholder="Durée (ex. : 5 jours)"
                        className="min-h-[38px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      />
                    </div>
                    <input
                      type="text"
                      maxLength={200}
                      value={med.instructions}
                      onChange={(e) =>
                        setOrdoMeds((prev) =>
                          prev.map((m, i) =>
                            i === idx ? { ...m, instructions: e.target.value } : m,
                          ),
                        )
                      }
                      placeholder="Précisions (ex. : À prendre après le repas)"
                      className="w-full min-h-[36px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Recommandations &amp; hygiène de vie
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={ordoRecommendations}
                  onChange={(e) => setOrdoRecommendations(e.target.value)}
                  placeholder="Repos, hydratation, contrôle médical…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setOrdoModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingOrdo}
                  className="min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingOrdo ? 'Enregistrement…' : 'Enregistrer l’ordonnance'}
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
