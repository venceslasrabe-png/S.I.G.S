import React, { useMemo, useState } from 'react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { clampString, formatDateFr, formatFcfa, formatTimestampDateTime } from '../lib/formatters';
import { buildPdfClinicMeta } from '../lib/pdfExport';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveRole,
  BILLING_CATEGORY_LABELS,
  BillingItem,
  BillingItemCategory,
  CASH_SESSION_STATUS_LABELS,
  CASH_SOURCE_TYPE_LABELS,
  CASH_TRANSACTION_TYPE_LABELS,
  CashSession,
  CashSourceType,
  CashTransaction,
  CashTransactionType,
  Devis,
  Doctor,
  Facture,
  Hospitalization,
  LabExam,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  Patient,
  PaymentMethod,
  PaymentStatus,
  PharmacyItem,
} from '../types/clinic';
import {
  PrintableDocumentModal,
  PrintableDocumentPayload,
  triggerDirectPdfDownload,
} from './PrintableDocumentModal';

type CaisseSubTab = 'a_encaisser' | 'direct' | 'journal' | 'sessions';

interface CaisseModuleProps {
  patients: Patient[];
  doctors: Doctor[];
  devisList: Devis[];
  facturesList: Facture[];
  pharmacyItemsList: PharmacyItem[];
  labExamsList: LabExam[];
  hospitalizationsList: Hospitalization[];
  cashSessions: CashSession[];
  cashTransactions: CashTransaction[];
  loading: boolean;
}

const CATEGORIES: BillingItemCategory[] = [
  'consultation',
  'acte',
  'examen',
  'soins',
  'pharmacie',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'especes',
  'mobile_money',
  'carte',
  'assurance',
];

const STANDARD_TARIFF_PRESETS: Array<{
  label: string;
  category: BillingItemCategory;
  sourceType: CashSourceType;
  priceFcfa: number;
}> = [
  { label: 'Consultation médecine générale', category: 'consultation', sourceType: 'consultation', priceFcfa: 10000 },
  { label: 'Consultation spécialisée', category: 'consultation', sourceType: 'consultation', priceFcfa: 15000 },
  { label: 'Goutte épaisse + TDR Paludisme', category: 'examen', sourceType: 'laboratoire', priceFcfa: 5000 },
  { label: 'Numération Formule Sanguine (NFS)', category: 'examen', sourceType: 'laboratoire', priceFcfa: 8000 },
  { label: 'Glycémie à jeun + Bilan rénal', category: 'examen', sourceType: 'laboratoire', priceFcfa: 12000 },
  { label: 'Échographie obstétricale / abdomino-pelvienne', category: 'examen', sourceType: 'laboratoire', priceFcfa: 25000 },
  { label: 'Soins infirmiers / Pansement / Injection', category: 'soins', sourceType: 'acte', priceFcfa: 5000 },
  { label: 'Mise en observation / Réhydratation IV', category: 'soins', sourceType: 'hospitalisation', priceFcfa: 15000 },
  { label: 'Forfait journalier chambre d’hospitalisation', category: 'acte', sourceType: 'hospitalisation', priceFcfa: 25000 },
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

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

function generateReceiptNumber(existingCount: number): string {
  const year = new Date().getFullYear();
  const seq = String(existingCount + 1).padStart(3, '0');
  const suffix = String(Date.now()).slice(-4);
  return `REC-${year}-${seq}${suffix}`.slice(0, 32);
}

function generateSessionCode(existingCount: number): string {
  const compact = todayIsoDate().replace(/-/g, '').slice(2);
  const seq = String(existingCount + 1).padStart(2, '0');
  const suffix = String(Date.now()).slice(-3);
  return `CAIS-${compact}-${seq}${suffix}`.slice(0, 32);
}

function generateInvoiceNumber(existingCount: number): string {
  const year = new Date().getFullYear();
  const seq = String(existingCount + 1).padStart(3, '0');
  const suffix = String(Date.now()).slice(-3);
  return `FAC-${year}-${seq}${suffix}`.slice(0, 32);
}

function computeSessionDeltas(
  session: CashSession,
  txType: CashTransactionType,
  method: PaymentMethod,
  amountFcfa: number,
  insuranceDeltaFcfa: number,
  direction: 1 | -1,
) {
  let cashInFcfa = session.cashInFcfa;
  let mobileMoneyInFcfa = session.mobileMoneyInFcfa;
  let cardInFcfa = session.cardInFcfa;
  let insuranceBilledFcfa = Math.max(0, session.insuranceBilledFcfa + direction * insuranceDeltaFcfa);
  let cashOutFcfa = session.cashOutFcfa;

  if (txType === 'encaissement') {
    if (method === 'especes') {
      cashInFcfa = Math.max(0, cashInFcfa + direction * amountFcfa);
    } else if (method === 'mobile_money') {
      mobileMoneyInFcfa = Math.max(0, mobileMoneyInFcfa + direction * amountFcfa);
    } else if (method === 'carte') {
      cardInFcfa = Math.max(0, cardInFcfa + direction * amountFcfa);
    } else if (method === 'assurance') {
      insuranceBilledFcfa = Math.max(0, insuranceBilledFcfa + direction * amountFcfa);
    }
  } else {
    if (method === 'especes') {
      cashOutFcfa = Math.max(0, cashOutFcfa + direction * amountFcfa);
    }
  }

  const expectedCashFcfa = session.openingFloatFcfa + cashInFcfa - cashOutFcfa;
  const transactionCount = Math.max(0, session.transactionCount + direction);

  return {
    cashInFcfa,
    mobileMoneyInFcfa,
    cardInFcfa,
    insuranceBilledFcfa,
    cashOutFcfa,
    expectedCashFcfa,
    transactionCount,
  };
}

function csvCell(value: string | number): string {
  const s = String(value ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function CaisseModule({
  patients,
  doctors,
  devisList,
  facturesList,
  pharmacyItemsList,
  labExamsList,
  hospitalizationsList,
  cashSessions,
  cashTransactions,
  loading,
}: CaisseModuleProps) {
  const { firebaseUser, userAccount, clinic, clinicId, effectiveRole } = useAuth();

  const canManageCaisse = effectiveRole === 'admin' || effectiveRole === 'caissier';
  const isDirectorGeneral = effectiveRole === 'directeur_general';

  const [subTab, setSubTab] = useState<CaisseSubTab>('a_encaisser');
  const [search, setSearch] = useState('');
  const [showSettledInvoices, setShowSettledInvoices] = useState(false);
  const [journalTypeFilter, setJournalTypeFilter] = useState<'tous' | CashTransactionType>('tous');
  const [journalMethodFilter, setJournalMethodFilter] = useState<'tous' | PaymentMethod>('tous');

  const [printablePayload, setPrintablePayload] = useState<PrintableDocumentPayload | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<{
    message: string;
    tx?: CashTransaction;
    facture?: Facture;
    session?: CashSession;
  } | null>(null);

  // --- Modale Ouverture / Clôture de session ---
  const [openSessionModalOpen, setOpenSessionModalOpen] = useState(false);
  const [openingFloatInput, setOpeningFloatInput] = useState('25000');
  const [openingNotesInput, setOpeningNotesInput] = useState('');
  const [sessionSubmitting, setSessionSubmitting] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [closeSessionModalOpen, setCloseSessionModalOpen] = useState(false);
  const [countedCashInput, setCountedCashInput] = useState('0');
  const [closingNotesInput, setClosingNotesInput] = useState('');

  // --- Modale Encaissement d'une facture existante ---
  const [settlingFacture, setSettlingFacture] = useState<Facture | null>(null);
  const [settleAmountInput, setSettleAmountInput] = useState('0');
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('especes');
  const [settleTenderedInput, setSettleTenderedInput] = useState('');
  const [settleReference, setSettleReference] = useState('');
  const [settlePayerName, setSettlePayerName] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settleSaving, setSettleSaving] = useState(false);

  // --- Encaissement direct (Prestation sans facture préalable ou depuis devis) ---
  const [directSourceType, setDirectSourceType] = useState<CashSourceType>('consultation');
  const [directPatientId, setDirectPatientId] = useState<string>(() => patients[0]?.id ?? '');
  const [directItems, setDirectItems] = useState<BillingItem[]>([
    {
      label: 'Consultation médicale',
      category: 'consultation',
      quantity: 1,
      unitPriceFcfa: 10000,
      totalFcfa: 10000,
    },
  ]);
  const [directMethod, setDirectMethod] = useState<PaymentMethod>('especes');
  const [directAmountInput, setDirectAmountInput] = useState('');
  const [directTenderedInput, setDirectTenderedInput] = useState('');
  const [directReference, setDirectReference] = useState('');
  const [directPayerName, setDirectPayerName] = useState('');
  const [directNotes, setDirectNotes] = useState('');
  const [directError, setDirectError] = useState<string | null>(null);
  const [directSaving, setDirectSaving] = useState(false);

  // --- Modale Sortie de caisse / Remboursement ---
  const [outflowModalOpen, setOutflowModalOpen] = useState(false);
  const [outflowType, setOutflowType] = useState<'decaissement' | 'remboursement'>('decaissement');
  const [outflowPatientId, setOutflowPatientId] = useState('');
  const [outflowFactureId, setOutflowFactureId] = useState('');
  const [outflowPayerName, setOutflowPayerName] = useState('');
  const [outflowDescription, setOutflowDescription] = useState('');
  const [outflowAmountInput, setOutflowAmountInput] = useState('');
  const [outflowMethod, setOutflowMethod] = useState<PaymentMethod>('especes');
  const [outflowReference, setOutflowReference] = useState('');
  const [outflowNotes, setOutflowNotes] = useState('');
  const [outflowError, setOutflowError] = useState<string | null>(null);
  const [outflowSaving, setOutflowSaving] = useState(false);

  // --- Modale Annulation d'un reçu ---
  const [cancellingTx, setCancellingTx] = useState<CashTransaction | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSaving, setCancelSaving] = useState(false);

  const actorName = clampString(
    userAccount?.displayName || firebaseUser?.displayName || 'Caissier',
    100,
  );

  const clinicMeta = useMemo(
    () => buildPdfClinicMeta(clinic, userAccount?.clinicName || 'Centre de Santé'),
    [clinic, userAccount],
  );

  const patientsMap = useMemo(() => {
    const m = new Map<string, Patient>();
    for (const p of patients) m.set(p.id, p);
    return m;
  }, [patients]);

  const facturesMap = useMemo(() => {
    const m = new Map<string, Facture>();
    for (const f of facturesList) m.set(f.id, f);
    return m;
  }, [facturesList]);

  const sessionsMap = useMemo(() => {
    const m = new Map<string, CashSession>();
    for (const s of cashSessions) m.set(s.id, s);
    return m;
  }, [cashSessions]);

  const activeSession = useMemo(
    () => cashSessions.find((s) => s.status === 'ouverte') ?? null,
    [cashSessions],
  );

  const pendingFactures = useMemo(
    () =>
      facturesList.filter(
        (f) => f.paymentStatus === 'emise' || f.paymentStatus === 'partielle',
      ),
    [facturesList],
  );

  const validDevisToSettle = useMemo(
    () => devisList.filter((d) => d.status === 'valide'),
    [devisList],
  );

  const kpis = useMemo(() => {
    const pendingTotalFcfa = pendingFactures.reduce(
      (sum, f) => sum + (Number(f.balanceDueFcfa) || 0),
      0,
    );
    const totalInsuranceFcfa = facturesList
      .filter((f) => f.paymentStatus !== 'annulee')
      .reduce((sum, f) => sum + (Number(f.insuranceShareFcfa) || 0), 0);

    const validTx = cashTransactions.filter((t) => t.status === 'valide');
    const activeSessionTx = activeSession
      ? validTx.filter((t) => t.sessionId === activeSession.id)
      : validTx;

    const collectedInScope = activeSessionTx
      .filter((t) => t.transactionType === 'encaissement')
      .reduce((sum, t) => sum + t.amountFcfa, 0);
    const collectedCount = activeSessionTx.filter(
      (t) => t.transactionType === 'encaissement',
    ).length;

    const outflowsTotal = validTx
      .filter((t) => t.transactionType !== 'encaissement')
      .reduce((sum, t) => sum + t.amountFcfa, 0);
    const cancelledCount = cashTransactions.filter((t) => t.status === 'annule').length;

    return {
      collectedInScope,
      collectedCount,
      pendingCount: pendingFactures.length,
      pendingTotalFcfa,
      totalInsuranceFcfa,
      outflowsTotal,
      cancelledCount,
    };
  }, [pendingFactures, facturesList, cashTransactions, activeSession]);

  const filteredFactures = useMemo(() => {
    const base = showSettledInvoices ? facturesList : pendingFactures;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (f) =>
        f.invoiceNumber.toLowerCase().includes(q) ||
        f.patientName.toLowerCase().includes(q) ||
        f.patientCode.toLowerCase().includes(q) ||
        f.insuranceProvider.toLowerCase().includes(q),
    );
  }, [facturesList, pendingFactures, showSettledInvoices, search]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cashTransactions.filter((tx) => {
      if (journalTypeFilter !== 'tous' && tx.transactionType !== journalTypeFilter) return false;
      if (journalMethodFilter !== 'tous' && tx.paymentMethod !== journalMethodFilter) return false;
      if (!q) return true;
      return (
        tx.receiptNumber.toLowerCase().includes(q) ||
        tx.invoiceNumber.toLowerCase().includes(q) ||
        tx.patientName.toLowerCase().includes(q) ||
        tx.patientCode.toLowerCase().includes(q) ||
        tx.payerName.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.referenceNumber.toLowerCase().includes(q)
      );
    });
  }, [cashTransactions, journalTypeFilter, journalMethodFilter, search]);

  const logCaisseExportAudit = (
    actionType: 'pdf' | 'print',
    payload: PrintableDocumentPayload,
  ) => {
    if (!firebaseUser || !clinicId || effectiveRole === 'aucun') return;
    if (payload.type === 'caisse_recu') {
      void recordAuditLog({
        clinicId,
        action: 'consultation',
        entityType: 'caisse',
        entityId: payload.transaction.id,
        entityLabel: `${payload.transaction.receiptNumber} · ${payload.transaction.payerName}`,
        details:
          actionType === 'pdf'
            ? 'Téléchargement PDF du reçu de caisse FCFA.'
            : 'Impression du reçu de caisse FCFA.',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });
    } else if (payload.type === 'caisse_cloture') {
      void recordAuditLog({
        clinicId,
        action: 'consultation',
        entityType: 'caisse',
        entityId: payload.session.id,
        entityLabel: `${payload.session.sessionCode} · ${formatDateFr(payload.session.sessionDate)}`,
        details:
          actionType === 'pdf'
            ? 'Téléchargement PDF du bordereau de caisse.'
            : 'Impression du bordereau de caisse.',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });
    }
  };

  // --- Ouverture de session de caisse ---
  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManageCaisse) return;
    if (activeSession) {
      setSessionError('Une session de caisse est déjà ouverte.');
      return;
    }

    const openingFloat = Math.max(0, Math.round(Number(openingFloatInput) || 0));
    if (openingFloat > 500000000) {
      setSessionError('Le fond de caisse initial est invalide.');
      return;
    }

    setSessionSubmitting(true);
    setSessionError(null);
    try {
      const sessionCode = generateSessionCode(cashSessions.length);
      const sessionRef = doc(collection(db, 'clinics', clinicId, 'cashSessions'));
      const batch = writeBatch(db);
      const sessionDate = todayIsoDate();

      batch.set(sessionRef, {
        sessionCode,
        sessionDate,
        status: 'ouverte',
        cashierUid: firebaseUser.uid,
        cashierName: actorName,
        openingFloatFcfa: openingFloat,
        cashInFcfa: 0,
        mobileMoneyInFcfa: 0,
        cardInFcfa: 0,
        insuranceBilledFcfa: 0,
        cashOutFcfa: 0,
        expectedCashFcfa: openingFloat,
        countedCashFcfa: 0,
        varianceFcfa: 0,
        transactionCount: 0,
        openingNotes: clampString(openingNotesInput, 400),
        closingNotes: '',
        openedAt: serverTimestamp(),
        closedAt: null,
        closedByUid: '',
        closedByName: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'caisse',
        entityId: sessionRef.id,
        entityLabel: `${sessionCode} · ${actorName}`,
        details: `Ouverture de caisse avec fond initial de ${formatFcfa(openingFloat)}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      setOpenSessionModalOpen(false);
      setOpeningNotesInput('');
      setFeedbackNotice({
        message: `Session de caisse ${sessionCode} ouverte avec un fond de ${formatFcfa(openingFloat)}.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${clinicId}/cashSessions`);
    } finally {
      setSessionSubmitting(false);
    }
  };

  // --- Clôture de session de caisse ---
  const openCloseSessionModal = () => {
    if (!activeSession) return;
    setCountedCashInput(String(Math.max(0, activeSession.expectedCashFcfa)));
    setClosingNotesInput('');
    setSessionError(null);
    setCloseSessionModalOpen(true);
  };

  const handleCloseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManageCaisse || !activeSession) return;

    const counted = Math.max(0, Math.round(Number(countedCashInput) || 0));
    const variance = counted - activeSession.expectedCashFcfa;

    setSessionSubmitting(true);
    setSessionError(null);
    try {
      const batch = writeBatch(db);
      const sessionRef = doc(db, 'clinics', clinicId, 'cashSessions', activeSession.id);
      batch.update(sessionRef, {
        status: 'cloturee',
        countedCashFcfa: counted,
        varianceFcfa: variance,
        closingNotes: clampString(closingNotesInput, 400),
        closedAt: serverTimestamp(),
        closedByUid: firebaseUser.uid,
        closedByName: actorName,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'caisse',
        entityId: activeSession.id,
        entityLabel: `${activeSession.sessionCode} · Clôture`,
        details: `Clôture de caisse : attendu ${formatFcfa(activeSession.expectedCashFcfa)}, compté ${formatFcfa(counted)}, écart ${variance > 0 ? '+' : ''}${formatFcfa(variance)}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      const closedSessionSnapshot: CashSession = {
        ...activeSession,
        status: 'cloturee',
        countedCashFcfa: counted,
        varianceFcfa: variance,
        closingNotes: clampString(closingNotesInput, 400),
        closedByUid: firebaseUser.uid,
        closedByName: actorName,
      };

      setCloseSessionModalOpen(false);
      setFeedbackNotice({
        message: `Session ${activeSession.sessionCode} clôturée (écart : ${variance > 0 ? '+' : ''}${formatFcfa(variance)}).`,
        session: closedSessionSnapshot,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/cashSessions/${activeSession.id}`,
      );
    } finally {
      setSessionSubmitting(false);
    }
  };

  // --- Encaissement d'une facture existante ---
  const openSettleFacture = (fac: Facture) => {
    setSettlingFacture(fac);
    setSettleAmountInput(String(Math.max(0, fac.balanceDueFcfa)));
    setSettleMethod(fac.paymentMethod || 'especes');
    setSettleTenderedInput(String(Math.max(0, fac.balanceDueFcfa)));
    setSettleReference('');
    setSettlePayerName(fac.patientName);
    setSettleNotes('');
    setSettleError(null);
  };

  const handleSettleFacture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManageCaisse || !settlingFacture) return;
    if (!activeSession) {
      setSettleError('Veuillez d’abord ouvrir une session de caisse pour encaisser.');
      return;
    }

    const amount = Math.round(Number(settleAmountInput) || 0);
    if (amount <= 0 || amount > settlingFacture.balanceDueFcfa) {
      setSettleError(
        `Le montant encaissé doit être compris entre 1 FCFA et ${formatFcfa(settlingFacture.balanceDueFcfa)}.`,
      );
      return;
    }

    const payer = clampString(settlePayerName || settlingFacture.patientName, 160);
    if (!payer) {
      setSettleError('Indiquez le nom du payeur ou patient.');
      return;
    }

    setSettleSaving(true);
    setSettleError(null);
    try {
      const receiptNumber = generateReceiptNumber(cashTransactions.length);
      const txRef = doc(collection(db, 'clinics', clinicId, 'cashTransactions'));
      const facRef = doc(db, 'clinics', clinicId, 'factures', settlingFacture.id);
      const sessionRef = doc(db, 'clinics', clinicId, 'cashSessions', activeSession.id);

      const newAmountPaid = settlingFacture.amountPaidFcfa + amount;
      const newBalanceDue = Math.max(0, settlingFacture.patientShareFcfa - newAmountPaid);
      const newPaymentStatus: PaymentStatus =
        newBalanceDue === 0 ? 'payee' : newAmountPaid > 0 ? 'partielle' : 'emise';

      const insuranceDelta =
        settlingFacture.amountPaidFcfa === 0 ? settlingFacture.insuranceShareFcfa : 0;
      const sessionDeltas = computeSessionDeltas(
        activeSession,
        'encaissement',
        settleMethod,
        amount,
        insuranceDelta,
        1,
      );

      const description = clampString(
        `Règlement facture ${settlingFacture.invoiceNumber} (${settlingFacture.items
          .slice(0, 2)
          .map((i) => i.label)
          .join(', ')})`,
        240,
      );

      const batch = writeBatch(db);
      const txPayload = {
        receiptNumber,
        sessionId: activeSession.id,
        sessionDate: activeSession.sessionDate,
        transactionType: 'encaissement' as CashTransactionType,
        sourceType: 'facture' as CashSourceType,
        factureId: settlingFacture.id,
        invoiceNumber: settlingFacture.invoiceNumber,
        patientId: settlingFacture.patientId,
        patientCode: settlingFacture.patientCode,
        patientName: settlingFacture.patientName,
        payerName: payer,
        description,
        paymentMethod: settleMethod,
        referenceNumber: clampString(settleReference, 80),
        amountFcfa: amount,
        status: 'valide' as const,
        cashierUid: firebaseUser.uid,
        cashierName: actorName,
        notes: clampString(settleNotes, 400),
        cancelledReason: '',
        cancelledByUid: '',
        cancelledAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(txRef, txPayload);
      batch.update(facRef, {
        amountPaidFcfa: newAmountPaid,
        balanceDueFcfa: newBalanceDue,
        paymentMethod: settleMethod,
        paymentStatus: newPaymentStatus,
        notes: clampString(
          settleNotes
            ? `${settlingFacture.notes ? `${settlingFacture.notes} · ` : ''}${receiptNumber}: ${settleNotes}`
            : settlingFacture.notes || `Encaissé via ${receiptNumber}`,
          400,
        ),
        updatedAt: serverTimestamp(),
      });
      batch.update(sessionRef, {
        ...sessionDeltas,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'caisse',
        entityId: txRef.id,
        entityLabel: `${receiptNumber} · ${settlingFacture.patientName}`,
        details: `Encaissement ${formatFcfa(amount)} (${PAYMENT_METHOD_LABELS[settleMethod]}) sur ${settlingFacture.invoiceNumber} · Reste dû : ${formatFcfa(newBalanceDue)}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      const createdTx: CashTransaction = {
        ...txPayload,
        id: txRef.id,
        cancelledAt: null,
        createdAt: null,
        updatedAt: null,
      };
      const updatedFacture: Facture = {
        ...settlingFacture,
        amountPaidFcfa: newAmountPaid,
        balanceDueFcfa: newBalanceDue,
        paymentMethod: settleMethod,
        paymentStatus: newPaymentStatus,
      };

      setSettlingFacture(null);
      setFeedbackNotice({
        message: `Encaissement de ${formatFcfa(amount)} validé (${receiptNumber}).`,
        tx: createdTx,
        facture: updatedFacture,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/cashTransactions`);
    } finally {
      setSettleSaving(false);
    }
  };

  // --- Convertir un devis validé directement vers l'encaissement direct ---
  const handleLoadDevisIntoDirect = (dev: Devis) => {
    setDirectPatientId(dev.patientId);
    setDirectItems(dev.items.map((i) => ({ ...i })));
    setDirectSourceType('facture');
    setDirectPayerName(dev.patientName);
    setDirectAmountInput(String(dev.patientShareFcfa));
    setDirectTenderedInput(String(dev.patientShareFcfa));
    setDirectNotes(`Règlement suite au devis ${dev.quoteNumber}`);
    setDirectError(null);
    setSubTab('direct');
  };

  // --- Encaissement direct (Facture + Reçu en une seule opération) ---
  const effectiveDirectPatientId = directPatientId || patients[0]?.id || '';
  const directPatient = patientsMap.get(effectiveDirectPatientId);
  const directTotals = useMemo(
    () => computeBillingTotals(directItems, directPatient?.coverageRate ?? 0),
    [directItems, directPatient],
  );

  const updateDirectItem = (idx: number, patch: Partial<BillingItem>) => {
    setDirectItems((prev) =>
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

  const handleAddDirectPreset = (
    label: string,
    category: BillingItemCategory,
    unitPriceFcfa: number,
    source?: CashSourceType,
  ) => {
    if (source) setDirectSourceType(source);
    setDirectItems((prev) => {
      const cleaned =
        prev.length === 1 && !prev[0].label.trim() ? [] : prev;
      if (cleaned.length >= 20) return cleaned;
      return [
        ...cleaned,
        {
          label: clampString(label, 120),
          category,
          quantity: 1,
          unitPriceFcfa: Math.max(0, Math.round(unitPriceFcfa)),
          totalFcfa: Math.max(0, Math.round(unitPriceFcfa)),
        },
      ];
    });
  };

  const handleSubmitDirect = async (mode: 'encaisser' | 'emettre') => {
    if (!firebaseUser || !clinicId || !canManageCaisse) return;
    if (!directPatient) {
      setDirectError('Sélectionnez un patient.');
      return;
    }

    const sanitizedItems: BillingItem[] = directItems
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
      setDirectError('Ajoutez au moins une ligne de prestation.');
      return;
    }

    const { subtotalFcfa, insuranceShareFcfa, patientShareFcfa } = computeBillingTotals(
      sanitizedItems,
      directPatient.coverageRate,
    );

    if (mode === 'encaisser' && patientShareFcfa > 0 && !activeSession) {
      setDirectError('Ouvrez d’abord une session de caisse pour encaisser immédiatement.');
      return;
    }

    const requestedPayAmount =
      mode === 'emettre'
        ? 0
        : directAmountInput.trim() === ''
          ? patientShareFcfa
          : Math.round(Number(directAmountInput) || 0);

    if (mode === 'encaisser' && patientShareFcfa > 0 && (requestedPayAmount <= 0 || requestedPayAmount > patientShareFcfa)) {
      setDirectError(
        `Le montant à encaisser doit être compris entre 1 FCFA et ${formatFcfa(patientShareFcfa)}.`,
      );
      return;
    }

    setDirectSaving(true);
    setDirectError(null);
    try {
      const invoiceNumber = generateInvoiceNumber(facturesList.length);
      const facRef = doc(collection(db, 'clinics', clinicId, 'factures'));
      const issuedDate = todayIsoDate();

      const paidNow = mode === 'encaisser' ? requestedPayAmount : 0;
      const balanceDue = Math.max(0, patientShareFcfa - paidNow);
      const paymentStatus: PaymentStatus =
        balanceDue === 0 ? 'payee' : paidNow > 0 ? 'partielle' : 'emise';

      const batch = writeBatch(db);
      const facturePayload = {
        invoiceNumber,
        quoteId: '',
        patientId: directPatient.id,
        patientCode: directPatient.patientCode,
        patientName: directPatient.fullName,
        insuranceProvider: directPatient.insuranceProvider || 'Aucune',
        coverageRate: directPatient.coverageRate,
        items: sanitizedItems,
        subtotalFcfa,
        insuranceShareFcfa,
        patientShareFcfa,
        amountPaidFcfa: paidNow,
        balanceDueFcfa: balanceDue,
        paymentMethod: patientShareFcfa === 0 ? ('assurance' as PaymentMethod) : directMethod,
        paymentStatus,
        issuedDate,
        notes: clampString(directNotes, 400),
        createdByUid: firebaseUser.uid,
        createdByName: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(facRef, facturePayload);

      let createdTx: CashTransaction | undefined;
      if (mode === 'encaisser' && paidNow > 0 && activeSession) {
        const receiptNumber = generateReceiptNumber(cashTransactions.length);
        const txRef = doc(collection(db, 'clinics', clinicId, 'cashTransactions'));
        const sessionRef = doc(db, 'clinics', clinicId, 'cashSessions', activeSession.id);
        const payer = clampString(directPayerName || directPatient.fullName, 160);
        const description = clampString(
          `${CASH_SOURCE_TYPE_LABELS[directSourceType]} · ${sanitizedItems
            .slice(0, 2)
            .map((i) => i.label)
            .join(', ')}`,
          240,
        );

        const txPayload = {
          receiptNumber,
          sessionId: activeSession.id,
          sessionDate: activeSession.sessionDate,
          transactionType: 'encaissement' as CashTransactionType,
          sourceType: directSourceType,
          factureId: facRef.id,
          invoiceNumber,
          patientId: directPatient.id,
          patientCode: directPatient.patientCode,
          patientName: directPatient.fullName,
          payerName: payer,
          description,
          paymentMethod: directMethod,
          referenceNumber: clampString(directReference, 80),
          amountFcfa: paidNow,
          status: 'valide' as const,
          cashierUid: firebaseUser.uid,
          cashierName: actorName,
          notes: clampString(directNotes, 400),
          cancelledReason: '',
          cancelledByUid: '',
          cancelledAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(txRef, txPayload);

        const deltas = computeSessionDeltas(
          activeSession,
          'encaissement',
          directMethod,
          paidNow,
          insuranceShareFcfa,
          1,
        );
        batch.update(sessionRef, {
          ...deltas,
          updatedAt: serverTimestamp(),
        });

        createdTx = {
          ...txPayload,
          id: txRef.id,
          cancelledAt: null,
          createdAt: null,
          updatedAt: null,
        };
      }

      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'caisse',
        entityId: createdTx ? createdTx.id : facRef.id,
        entityLabel: `${createdTx ? `${createdTx.receiptNumber} · ` : ''}${invoiceNumber} · ${directPatient.fullName}`,
        details:
          mode === 'encaisser'
            ? `Encaissement direct ${formatFcfa(paidNow)} (${CASH_SOURCE_TYPE_LABELS[directSourceType]}) · Facture ${invoiceNumber}.`
            : `Émission facture ${invoiceNumber} en attente de caisse (${formatFcfa(patientShareFcfa)}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      const createdFacture: Facture = {
        ...facturePayload,
        id: facRef.id,
        createdAt: null,
        updatedAt: null,
      };

      setDirectAmountInput('');
      setDirectTenderedInput('');
      setDirectReference('');
      setDirectPayerName('');
      setDirectNotes('');
      setFeedbackNotice({
        message: createdTx
          ? `Prestation encaissée : ${formatFcfa(paidNow)} (${createdTx.receiptNumber} · ${invoiceNumber}).`
          : `Facture ${invoiceNumber} émise en attente de règlement (${formatFcfa(patientShareFcfa)}).`,
        tx: createdTx,
        facture: createdFacture,
      });
      if (mode === 'emettre') {
        setSubTab('a_encaisser');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/cashTransactions`);
    } finally {
      setDirectSaving(false);
    }
  };

  // --- Sortie de caisse / Remboursement patient ---
  const openOutflowModal = () => {
    setOutflowType('decaissement');
    setOutflowPatientId('');
    setOutflowFactureId('');
    setOutflowPayerName('');
    setOutflowDescription('');
    setOutflowAmountInput('');
    setOutflowMethod('especes');
    setOutflowReference('');
    setOutflowNotes('');
    setOutflowError(null);
    setOutflowModalOpen(true);
  };

  const handleSaveOutflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManageCaisse) return;
    if (!activeSession) {
      setOutflowError('Une session de caisse ouverte est obligatoire.');
      return;
    }

    const amount = Math.round(Number(outflowAmountInput) || 0);
    if (amount <= 0 || amount > 50000000) {
      setOutflowError('Saisissez un montant valide en FCFA.');
      return;
    }

    if (outflowMethod === 'especes' && amount > activeSession.expectedCashFcfa) {
      setOutflowError(
        `Espèces disponibles insuffisantes (${formatFcfa(activeSession.expectedCashFcfa)} attendus en caisse).`,
      );
      return;
    }

    const linkedPatient = outflowPatientId ? patientsMap.get(outflowPatientId) : undefined;
    const linkedFacture = outflowFactureId ? facturesMap.get(outflowFactureId) : undefined;
    const beneficiary = clampString(
      outflowPayerName || linkedPatient?.fullName || '',
      160,
    );
    const desc = clampString(outflowDescription, 240);

    if (!beneficiary) {
      setOutflowError('Indiquez le bénéficiaire de la sortie ou du remboursement.');
      return;
    }
    if (desc.length < 2) {
      setOutflowError('Précisez le motif justificatif de l’opération.');
      return;
    }

    setOutflowSaving(true);
    setOutflowError(null);
    try {
      const receiptNumber = generateReceiptNumber(cashTransactions.length);
      const txRef = doc(collection(db, 'clinics', clinicId, 'cashTransactions'));
      const sessionRef = doc(db, 'clinics', clinicId, 'cashSessions', activeSession.id);

      const batch = writeBatch(db);
      const txPayload = {
        receiptNumber,
        sessionId: activeSession.id,
        sessionDate: activeSession.sessionDate,
        transactionType: outflowType as CashTransactionType,
        sourceType: (linkedFacture ? 'facture' : 'autre') as CashSourceType,
        factureId: linkedFacture?.id ?? '',
        invoiceNumber: linkedFacture?.invoiceNumber ?? '',
        patientId: linkedPatient?.id ?? '',
        patientCode: linkedPatient?.patientCode ?? '',
        patientName: linkedPatient?.fullName ?? '',
        payerName: beneficiary,
        description: desc,
        paymentMethod: outflowMethod,
        referenceNumber: clampString(outflowReference, 80),
        amountFcfa: amount,
        status: 'valide' as const,
        cashierUid: firebaseUser.uid,
        cashierName: actorName,
        notes: clampString(outflowNotes, 400),
        cancelledReason: '',
        cancelledByUid: '',
        cancelledAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(txRef, txPayload);
      const deltas = computeSessionDeltas(
        activeSession,
        outflowType,
        outflowMethod,
        amount,
        0,
        1,
      );
      batch.update(sessionRef, {
        ...deltas,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'creation',
        entityType: 'caisse',
        entityId: txRef.id,
        entityLabel: `${receiptNumber} · ${beneficiary}`,
        details: `${CASH_TRANSACTION_TYPE_LABELS[outflowType]} de ${formatFcfa(amount)} (${desc}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      const createdTx: CashTransaction = {
        ...txPayload,
        id: txRef.id,
        cancelledAt: null,
        createdAt: null,
        updatedAt: null,
      };

      setOutflowModalOpen(false);
      setFeedbackNotice({
        message: `${CASH_TRANSACTION_TYPE_LABELS[outflowType]} de ${formatFcfa(amount)} enregistré (${receiptNumber}).`,
        tx: createdTx,
        facture: linkedFacture,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/cashTransactions`);
    } finally {
      setOutflowSaving(false);
    }
  };

  // --- Annulation traçable d'un reçu ---
  const handleConfirmCancelTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || !canManageCaisse || !cancellingTx) return;

    const reason = clampString(cancelReason, 300);
    if (reason.length < 3) {
      setCancelError('Indiquez un motif d’annulation d’au moins 3 caractères.');
      return;
    }

    const parentSession = sessionsMap.get(cancellingTx.sessionId);
    if (parentSession && parentSession.status === 'cloturee' && effectiveRole !== 'admin') {
      setCancelError('Impossible d’annuler un reçu appartenant à une session déjà clôturée.');
      return;
    }

    setCancelSaving(true);
    setCancelError(null);
    try {
      const batch = writeBatch(db);
      const txRef = doc(db, 'clinics', clinicId, 'cashTransactions', cancellingTx.id);
      batch.update(txRef, {
        status: 'annule',
        cancelledReason: reason,
        cancelledByUid: firebaseUser.uid,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (parentSession) {
        const sessionRef = doc(db, 'clinics', clinicId, 'cashSessions', parentSession.id);
        const deltas = computeSessionDeltas(
          parentSession,
          cancellingTx.transactionType,
          cancellingTx.paymentMethod,
          cancellingTx.amountFcfa,
          0,
          -1,
        );
        batch.update(sessionRef, {
          ...deltas,
          updatedAt: serverTimestamp(),
        });
      }

      if (cancellingTx.transactionType === 'encaissement' && cancellingTx.factureId) {
        const linkedFacture = facturesMap.get(cancellingTx.factureId);
        if (linkedFacture && linkedFacture.paymentStatus !== 'annulee') {
          const restoredPaid = Math.max(0, linkedFacture.amountPaidFcfa - cancellingTx.amountFcfa);
          const restoredBalance = Math.max(0, linkedFacture.patientShareFcfa - restoredPaid);
          const restoredStatus: PaymentStatus =
            restoredBalance === 0 ? 'payee' : restoredPaid > 0 ? 'partielle' : 'emise';
          batch.update(doc(db, 'clinics', clinicId, 'factures', linkedFacture.id), {
            amountPaidFcfa: restoredPaid,
            balanceDueFcfa: restoredBalance,
            paymentStatus: restoredStatus,
            notes: clampString(
              `${linkedFacture.notes ? `${linkedFacture.notes} · ` : ''}Annulation ${cancellingTx.receiptNumber}: ${reason}`,
              400,
            ),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'caisse',
        entityId: cancellingTx.id,
        entityLabel: `${cancellingTx.receiptNumber} · Annulation`,
        details: `Annulation reçu ${cancellingTx.receiptNumber} (${formatFcfa(cancellingTx.amountFcfa)}) — Motif : ${reason}.`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: effectiveRole as ActiveRole,
      });

      setCancellingTx(null);
      setCancelReason('');
      setFeedbackNotice({
        message: `Reçu ${cancellingTx.receiptNumber} annulé et soldes mis à jour automatiquement.`,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/cashTransactions/${cancellingTx.id}`,
      );
    } finally {
      setCancelSaving(false);
    }
  };

  // --- Export CSV du journal de caisse ---
  const handleExportCsv = () => {
    const headers = [
      'N° Reçu',
      'Date session',
      'Horodatage',
      'Type',
      'Origine',
      'N° Facture',
      'Patient',
      'Code Patient',
      'Payeur',
      'Description',
      'Mode règlement',
      'Référence',
      'Montant FCFA',
      'Statut',
      'Caissier',
      'Motif annulation',
    ];
    const rows = filteredTransactions.map((tx) => [
      csvCell(tx.receiptNumber),
      csvCell(tx.sessionDate),
      csvCell(tx.createdAt ? formatTimestampDateTime(tx.createdAt) : tx.sessionDate),
      csvCell(CASH_TRANSACTION_TYPE_LABELS[tx.transactionType]),
      csvCell(CASH_SOURCE_TYPE_LABELS[tx.sourceType]),
      csvCell(tx.invoiceNumber || '—'),
      csvCell(tx.patientName || '—'),
      csvCell(tx.patientCode || '—'),
      csvCell(tx.payerName),
      csvCell(tx.description),
      csvCell(PAYMENT_METHOD_LABELS[tx.paymentMethod]),
      csvCell(tx.referenceNumber || ''),
      csvCell(tx.transactionType === 'encaissement' ? tx.amountFcfa : -tx.amountFcfa),
      csvCell(tx.status === 'valide' ? 'Valide' : 'Annulé'),
      csvCell(tx.cashierName),
      csvCell(tx.cancelledReason || ''),
    ]);

    const csv = ['\uFEFF' + headers.map(csvCell).join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `journal-caisse-${todayIsoDate()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const settleAmountNum = Math.round(Number(settleAmountInput) || 0);
  const settleTenderedNum = Math.round(Number(settleTenderedInput) || 0);
  const settleChangeDue =
    settleMethod === 'especes' && settleTenderedNum > settleAmountNum
      ? settleTenderedNum - settleAmountNum
      : 0;

  const directAmountNum =
    directAmountInput.trim() === ''
      ? directTotals.patientShareFcfa
      : Math.round(Number(directAmountInput) || 0);
  const directTenderedNum = Math.round(Number(directTenderedInput) || 0);
  const directChangeDue =
    directMethod === 'especes' && directTenderedNum > directAmountNum
      ? directTenderedNum - directAmountNum
      : 0;

  const countedCashNum = Math.max(0, Math.round(Number(countedCashInput) || 0));
  const closingVariancePreview = activeSession
    ? countedCashNum - activeSession.expectedCashFcfa
    : 0;

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Caisse &amp; Encaissements (FCFA)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isDirectorGeneral
              ? 'Suivi en lecture seule des recettes FCFA, reçus officiels et clôtures de caisse.'
              : 'Guichet unique de règlement : encaissements des prestations, reçus officiels, journal et contrôle de caisse.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageCaisse && activeSession && (
            <>
              <button
                type="button"
                onClick={openOutflowModal}
                className="min-h-[42px] px-3.5 py-2 bg-white hover:bg-slate-50 text-[#0B2239] border border-[#DDE7EA] text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4 text-amber-700" />
                <span>Sortie / Remboursement</span>
              </button>
              <button
                type="button"
                onClick={openCloseSessionModal}
                className="min-h-[42px] px-4 py-2 bg-[#0B2239] hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4 text-teal-300" />
                <span>Clôturer la caisse</span>
              </button>
            </>
          )}
          {canManageCaisse && !activeSession && (
            <button
              type="button"
              onClick={() => {
                setSessionError(null);
                setOpenSessionModalOpen(true);
              }}
              className="min-h-[42px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              <span>Ouvrir la caisse</span>
            </button>
          )}
        </div>
      </div>

      {/* Bandeau de confirmation rapide avec accès Reçu / Bordereau */}
      {feedbackNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{feedbackNotice.message}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {feedbackNotice.tx && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const pat = feedbackNotice.tx?.patientId
                      ? patientsMap.get(feedbackNotice.tx.patientId)
                      : undefined;
                    setPrintablePayload({
                      type: 'caisse_recu',
                      transaction: feedbackNotice.tx!,
                      facture: feedbackNotice.facture,
                      patient: pat,
                    });
                  }}
                  className="px-3 py-1.5 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Voir / Imprimer Reçu</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pat = feedbackNotice.tx?.patientId
                      ? patientsMap.get(feedbackNotice.tx.patientId)
                      : undefined;
                    const p: PrintableDocumentPayload = {
                      type: 'caisse_recu',
                      transaction: feedbackNotice.tx!,
                      facture: feedbackNotice.facture,
                      patient: pat,
                    };
                    triggerDirectPdfDownload(p, clinicMeta);
                    logCaisseExportAudit('pdf', p);
                  }}
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF Reçu</span>
                </button>
              </>
            )}
            {feedbackNotice.session && (
              <button
                type="button"
                onClick={() => {
                  const txs = cashTransactions.filter(
                    (t) => t.sessionId === feedbackNotice.session!.id,
                  );
                  setPrintablePayload({
                    type: 'caisse_cloture',
                    session: feedbackNotice.session!,
                    transactions: txs,
                  });
                }}
                className="px-3 py-1.5 bg-[#0B2239] hover:bg-slate-800 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Bordereau de clôture PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedbackNotice(null)}
              aria-label="Fermer la notification"
              className="p-1 text-emerald-800 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bandeau Session de Caisse Active */}
      {activeSession ? (
        <div className="bg-white border border-teal-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#0B2239]">
                    Session ouverte :{' '}
                    <span className="font-mono text-teal-800">{activeSession.sessionCode}</span>
                  </span>
                  <span className="text-xs font-semibold text-emerald-700">
                    · {formatDateFr(activeSession.sessionDate)}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Caissier : <strong>{activeSession.cashierName}</strong> ·{' '}
                  {activeSession.transactionCount} opération(s) validée(s)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const txs = cashTransactions.filter((t) => t.sessionId === activeSession.id);
                setPrintablePayload({
                  type: 'caisse_cloture',
                  session: activeSession,
                  transactions: txs,
                });
              }}
              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 border border-[#DDE7EA] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-teal-700" />
              <span>État provisoire PDF</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA]">
              <p className="text-slate-500">Fond initial</p>
              <p className="font-mono tabular-nums font-bold text-[#0B2239] mt-0.5">
                {formatFcfa(activeSession.openingFloatFcfa)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200">
              <p className="text-emerald-800">Espèces attendues</p>
              <p className="font-mono tabular-nums font-bold text-emerald-900 mt-0.5">
                {formatFcfa(activeSession.expectedCashFcfa)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-sky-50/60 border border-sky-200">
              <p className="text-sky-800">Mobile Money</p>
              <p className="font-mono tabular-nums font-bold text-sky-900 mt-0.5">
                {formatFcfa(activeSession.mobileMoneyInFcfa)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-200">
              <p className="text-indigo-800">Carte bancaire</p>
              <p className="font-mono tabular-nums font-bold text-indigo-900 mt-0.5">
                {formatFcfa(activeSession.cardInFcfa)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA]">
              <p className="text-slate-500">Part Assurances</p>
              <p className="font-mono tabular-nums font-bold text-[#0B2239] mt-0.5">
                {formatFcfa(activeSession.insuranceBilledFcfa)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-200">
              <p className="text-amber-800">Sorties espèces</p>
              <p className="font-mono tabular-nums font-bold text-amber-900 mt-0.5">
                {formatFcfa(activeSession.cashOutFcfa)}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-950">
              <p className="font-bold">Aucune session de caisse ouverte actuellement</p>
              <p className="text-xs text-amber-800 mt-0.5">
                Pour garantir la transparence et la numérotation des reçus, ouvrez une session de
                caisse avec votre fond initial avant d’encaisser ou de décaisser.
              </p>
            </div>
          </div>
          {canManageCaisse && (
            <button
              type="button"
              onClick={() => {
                setSessionError(null);
                setOpenSessionModalOpen(true);
              }}
              className="min-h-[40px] px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              <span>Ouvrir la caisse maintenant</span>
            </button>
          )}
        </div>
      )}

      {/* 4 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Banknote className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">
              {activeSession ? 'Encaissé (session active)' : 'Total encaissé (journal)'}
            </p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-800 truncate">
              {loading ? '—' : formatFcfa(kpis.collectedInScope)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
              {kpis.collectedCount} reçu(s) validé(s)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSubTab('a_encaisser')}
          className="bg-white border border-[#DDE7EA] hover:border-amber-300 rounded-xl p-4 sm:p-5 flex items-start gap-3.5 text-left transition-colors cursor-pointer"
        >
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Factures en attente de caisse</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-800 truncate">
              {loading ? '—' : formatFcfa(kpis.pendingTotalFcfa)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
              {kpis.pendingCount} facture(s) à solder
            </p>
          </div>
        </button>

        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Couverture Assurances (cumul)</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0B2239] truncate">
              {loading ? '—' : formatFcfa(kpis.totalInsuranceFcfa)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Part tiers payant CAMU/AGC/NSIA</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSubTab('journal')}
          className="bg-white border border-[#DDE7EA] hover:border-slate-300 rounded-xl p-4 sm:p-5 flex items-start gap-3.5 text-left transition-colors cursor-pointer"
        >
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Sorties &amp; Annulations</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0B2239] truncate">
              {loading ? '—' : formatFcfa(kpis.outflowsTotal)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
              {kpis.cancelledCount} reçu(s) annulé(s)
            </p>
          </div>
        </button>
      </div>

      {/* Navigation sous-onglets + Recherche */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setSubTab('a_encaisser')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subTab === 'a_encaisser'
                ? 'bg-white text-[#0B2239] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 text-amber-700" />
            <span>À encaisser ({pendingFactures.length})</span>
          </button>

          {canManageCaisse && (
            <button
              type="button"
              onClick={() => setSubTab('direct')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                subTab === 'direct'
                  ? 'bg-white text-[#0B2239] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Plus className="w-3.5 h-3.5 text-emerald-700" />
              <span>Encaissement direct</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSubTab('journal')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subTab === 'journal'
                ? 'bg-white text-[#0B2239] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Banknote className="w-3.5 h-3.5 text-teal-700" />
            <span>Journal de caisse ({cashTransactions.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('sessions')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subTab === 'sessions'
                ? 'bg-white text-[#0B2239] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-[#0B2239]" />
            <span>Sessions &amp; Clôtures ({cashSessions.length})</span>
          </button>
        </div>

        {(subTab === 'a_encaisser' || subTab === 'journal') && (
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="N° reçu, facture, patient, payeur…"
              className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE7EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>
        )}
      </div>

      {/* CONTENU SOUS-ONGLET 1 : FACTURES À ENCAISSER */}
      {subTab === 'a_encaisser' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-[#F9FCFC]">
              <div>
                <h2 className="text-sm font-bold text-[#0B2239]">
                  File des factures à régler à la Caisse
                </h2>
                <p className="text-xs text-slate-500">
                  Toute facture émise à l’accueil ou issue d’un devis est soldée ici avec remise de reçu officiel.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSettledInvoices}
                  onChange={(e) => setShowSettledInvoices(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Afficher aussi les factures soldées / annulées</span>
              </label>
            </div>

            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : filteredFactures.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  {showSettledInvoices
                    ? 'Aucune facture correspondante.'
                    : 'Aucune facture en attente de règlement.'}
                </p>
                {canManageCaisse && (
                  <button
                    type="button"
                    onClick={() => setSubTab('direct')}
                    className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    Créer un encaissement direct (consultation, labo, pharmacie, séjour)
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredFactures.map((fac) => {
                  const pat = patientsMap.get(fac.patientId);
                  const canPay =
                    canManageCaisse &&
                    (fac.paymentStatus === 'emise' || fac.paymentStatus === 'partielle') &&
                    fac.balanceDueFcfa > 0;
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
                          <span className="text-xs font-mono text-slate-500">
                            ({fac.patientCode})
                          </span>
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
                        <p className="text-xs text-slate-600">
                          {fac.items.map((i) => `${i.label} (×${i.quantity})`).join(' · ')}
                        </p>
                        <p className="text-xs text-slate-600 font-mono tabular-nums">
                          Brut : {formatFcfa(fac.subtotalFcfa)} · Assurance ({fac.coverageRate}%) :{' '}
                          {formatFcfa(fac.insuranceShareFcfa)} · Net patient :{' '}
                          <strong className="text-[#0B2239]">
                            {formatFcfa(fac.patientShareFcfa)}
                          </strong>{' '}
                          · Déjà payé :{' '}
                          <strong className="text-emerald-700">
                            {formatFcfa(fac.amountPaidFcfa)}
                          </strong>{' '}
                          · Reste dû :{' '}
                          <strong
                            className={fac.balanceDueFcfa > 0 ? 'text-amber-800' : 'text-emerald-700'}
                          >
                            {formatFcfa(fac.balanceDueFcfa)}
                          </strong>{' '}
                          · {formatDateFr(fac.issuedDate)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {canPay && (
                          <button
                            type="button"
                            onClick={() => openSettleFacture(fac)}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Encaisser</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPrintablePayload({ type: 'facture', facture: fac, patient: pat })
                          }
                          className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Facture</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Devis validés prêts à être facturés et réglés à la Caisse */}
          {canManageCaisse && validDevisToSettle.length > 0 && (
            <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-amber-50/40 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B2239]">
                  <FileSpreadsheet className="w-4 h-4 text-amber-700" />
                  <span>Devis validés en attente de règlement ({validDevisToSettle.length})</span>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {validDevisToSettle.map((dev) => (
                  <div
                    key={dev.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-[#0B2239]">
                        <span className="font-mono">{dev.quoteNumber}</span> · {dev.patientName} (
                        {dev.patientCode})
                      </p>
                      <p className="text-slate-600 font-mono tabular-nums">
                        Part patient à encaisser :{' '}
                        <strong className="text-amber-800">
                          {formatFcfa(dev.patientShareFcfa)}
                        </strong>{' '}
                        (Brut {formatFcfa(dev.subtotalFcfa)}) · Valable jusqu’au{' '}
                        {formatDateFr(dev.validUntil)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLoadDevisIntoDirect(dev)}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg shrink-0 cursor-pointer"
                    >
                      Charger en caisse
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CONTENU SOUS-ONGLET 2 : ENCAISSEMENT DIRECT */}
      {subTab === 'direct' && canManageCaisse && (
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#0B2239]">
              Encaissement direct d’une prestation
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Sélectionnez le patient et les prestations (consultation, laboratoire, pharmacie, séjour ou acte) : la facture et le reçu officiel REC sont générés ensemble.
            </p>
          </div>

          {directError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {directError}
            </div>
          )}

          {/* Patient & Origine */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Patient *</label>
              <select
                value={effectiveDirectPatientId}
                onChange={(e) => {
                  const p = patientsMap.get(e.target.value);
                  setDirectPatientId(e.target.value);
                  if (p) setDirectPayerName(p.fullName);
                }}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {patients.length === 0 ? (
                  <option value="">Aucun patient enregistré</option>
                ) : (
                  patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.patientCode} · Assur. {p.coverageRate}%)
                    </option>
                  ))
                )}
              </select>
              {directPatient && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Assurance : <strong>{directPatient.insuranceProvider || 'Aucune'}</strong> (
                  {directPatient.coverageRate} %)
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nature de la prestation *
              </label>
              <select
                value={directSourceType}
                onChange={(e) => setDirectSourceType(e.target.value as CashSourceType)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {(
                  [
                    'consultation',
                    'laboratoire',
                    'pharmacie',
                    'hospitalisation',
                    'acte',
                    'facture',
                    'autre',
                  ] as CashSourceType[]
                ).map((src) => (
                  <option key={src} value={src}>
                    {CASH_SOURCE_TYPE_LABELS[src]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Sélecteurs rapides par service */}
          <div className="p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] space-y-3">
            <p className="text-xs font-bold text-[#0B2239]">
              Ajout rapide depuis les tarifs de l’établissement
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <select
                defaultValue=""
                onChange={(e) => {
                  const docItem = doctors.find((d) => d.id === e.target.value);
                  if (docItem) {
                    handleAddDirectPreset(
                      `Consultation ${docItem.fullName} (${docItem.specialty})`,
                      'consultation',
                      docItem.consultationFeeFcfa,
                      'consultation',
                    );
                    e.target.value = '';
                  }
                }}
                className="min-h-[38px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">+ Ajouter consultation médecin…</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} — {formatFcfa(d.consultationFeeFcfa)}
                  </option>
                ))}
              </select>

              <select
                defaultValue=""
                onChange={(e) => {
                  const med = pharmacyItemsList.find((m) => m.id === e.target.value);
                  if (med) {
                    handleAddDirectPreset(
                      `${med.name} (${med.unit})`,
                      'pharmacie',
                      med.unitPriceFcfa,
                      'pharmacie',
                    );
                    e.target.value = '';
                  }
                }}
                className="min-h-[38px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">+ Ajouter produit pharmacie…</option>
                {pharmacyItemsList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} — {formatFcfa(m.unitPriceFcfa)}
                  </option>
                ))}
              </select>

              <select
                defaultValue=""
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  if (!Number.isNaN(idx) && STANDARD_TARIFF_PRESETS[idx]) {
                    const preset = STANDARD_TARIFF_PRESETS[idx];
                    handleAddDirectPreset(
                      preset.label,
                      preset.category,
                      preset.priceFcfa,
                      preset.sourceType,
                    );
                    e.target.value = '';
                  }
                }}
                className="min-h-[38px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">+ Tarifs standards (Labo / Soins / Lits)…</option>
                {STANDARD_TARIFF_PRESETS.map((p, i) => (
                  <option key={p.label} value={i}>
                    {p.label} — {formatFcfa(p.priceFcfa)}
                  </option>
                ))}
              </select>

              {labExamsList.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const ex = labExamsList.find((x) => x.id === e.target.value);
                    if (ex) {
                      handleAddDirectPreset(
                        `Examen ${ex.examName} (${ex.examCode})`,
                        'examen',
                        ex.priceFcfa,
                        'laboratoire',
                      );
                      e.target.value = '';
                    }
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">+ Importer demande labo…</option>
                  {labExamsList.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.examCode} · {ex.patientName} — {formatFcfa(ex.priceFcfa)}
                    </option>
                  ))}
                </select>
              )}

              {hospitalizationsList.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const stay = hospitalizationsList.find((s) => s.id === e.target.value);
                    if (stay) {
                      handleAddDirectPreset(
                        `Forfait séjour ${stay.ward} (${stay.stayCode})`,
                        'soins',
                        stay.dailyRateFcfa,
                        'hospitalisation',
                      );
                      e.target.value = '';
                    }
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">+ Importer séjour hospitalisation…</option>
                  {hospitalizationsList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.stayCode} · {s.patientName} — {formatFcfa(s.dailyRateFcfa)}/j
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Lignes facturées */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Lignes de prestations à encaisser (FCFA)
              </span>
              {directItems.length < 20 && (
                <button
                  type="button"
                  onClick={() =>
                    setDirectItems((prev) => [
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
                  <span>Ajouter une ligne</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {directItems.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-center border border-[#DDE7EA] rounded-lg p-2.5 bg-[#F9FCFC]"
                >
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={item.label}
                    onChange={(e) => updateDirectItem(idx, { label: e.target.value })}
                    placeholder="Désignation de la prestation…"
                    className="col-span-12 sm:col-span-5 min-h-[38px] px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
                  />
                  <select
                    value={item.category}
                    onChange={(e) =>
                      updateDirectItem(idx, {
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
                    onChange={(e) => updateDirectItem(idx, { quantity: Number(e.target.value) })}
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
                      updateDirectItem(idx, { unitPriceFcfa: Number(e.target.value) })
                    }
                    aria-label="Prix unitaire FCFA"
                    className="col-span-6 sm:col-span-2 min-h-[38px] px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono tabular-nums text-right"
                  />
                  <div className="col-span-2 sm:col-span-1 flex justify-end">
                    {directItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDirectItems((prev) => prev.filter((_, i) => i !== idx))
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

          {/* Synthèse FCFA */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-amber-200 bg-amber-50/40 rounded-lg p-3.5 text-xs">
            <div>
              <p className="text-slate-500">Total brut</p>
              <p className="font-mono tabular-nums text-base font-bold text-[#0B2239]">
                {formatFcfa(directTotals.subtotalFcfa)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">
                Part Assurance ({directPatient?.coverageRate ?? 0} %)
              </p>
              <p className="font-mono tabular-nums text-base font-bold text-emerald-700">
                {formatFcfa(directTotals.insuranceShareFcfa)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Net à payer par le patient</p>
              <p className="font-mono tabular-nums text-base font-bold text-amber-800">
                {formatFcfa(directTotals.patientShareFcfa)}
              </p>
            </div>
          </div>

          {/* Paramètres d'encaissement */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border border-emerald-200 bg-emerald-50/30 rounded-lg p-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Montant encaissé (FCFA)
              </label>
              <input
                type="number"
                min={0}
                max={directTotals.patientShareFcfa}
                value={
                  directAmountInput === ''
                    ? String(directTotals.patientShareFcfa)
                    : directAmountInput
                }
                onChange={(e) => setDirectAmountInput(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mode de règlement
              </label>
              <select
                value={directMethod}
                onChange={(e) => setDirectMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {PAYMENT_METHOD_LABELS[pm]}
                  </option>
                ))}
              </select>
            </div>
            {directMethod === 'especes' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Espèces remises (monnaie)
                </label>
                <input
                  type="number"
                  min={0}
                  value={directTenderedInput}
                  onChange={(e) => setDirectTenderedInput(e.target.value)}
                  placeholder={String(directAmountNum)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                />
                {directChangeDue > 0 && (
                  <p className="mt-1 text-[11px] font-mono font-bold text-teal-800">
                    Monnaie à rendre : {formatFcfa(directChangeDue)}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Référence MoMo / Carte / Bon
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={directReference}
                  onChange={(e) => setDirectReference(e.target.value)}
                  placeholder="ID transaction / N° bon…"
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nom du payeur / déposant
              </label>
              <input
                type="text"
                maxLength={160}
                value={directPayerName}
                onChange={(e) => setDirectPayerName(e.target.value)}
                placeholder={directPatient?.fullName || 'Patient ou accompagnant'}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Observations de caisse (sans donnée médicale)
            </label>
            <input
              type="text"
              maxLength={400}
              value={directNotes}
              onChange={(e) => setDirectNotes(e.target.value)}
              placeholder="Précisions éventuelles pour le reçu…"
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={directSaving || patients.length === 0}
              onClick={() => void handleSubmitDirect('emettre')}
              className="min-h-[42px] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B2239] bg-white hover:bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              Émettre facture en attente
            </button>
            <button
              type="button"
              disabled={directSaving || patients.length === 0}
              onClick={() => void handleSubmitDirect('encaisser')}
              className="min-h-[42px] px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
            >
              <Banknote className="w-4 h-4" />
              <span>
                {directSaving
                  ? 'Validation…'
                  : directTotals.patientShareFcfa === 0
                    ? 'Valider prise en charge 100 %'
                    : `Encaisser ${formatFcfa(directAmountNum)} & Émettre Reçu`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* CONTENU SOUS-ONGLET 3 : JOURNAL DE CAISSE */}
      {subTab === 'journal' && (
        <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-[#F9FCFC] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={journalTypeFilter}
                onChange={(e) =>
                  setJournalTypeFilter(e.target.value as 'tous' | CashTransactionType)
                }
                aria-label="Filtrer par type d'opération"
                className="min-h-[36px] px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="tous">Tous les mouvements</option>
                <option value="encaissement">Encaissements</option>
                <option value="remboursement">Remboursements</option>
                <option value="decaissement">Sorties de caisse</option>
              </select>

              <select
                value={journalMethodFilter}
                onChange={(e) =>
                  setJournalMethodFilter(e.target.value as 'tous' | PaymentMethod)
                }
                aria-label="Filtrer par mode de paiement"
                className="min-h-[36px] px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="tous">Tous les modes</option>
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {PAYMENT_METHOD_LABELS[pm]}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={filteredTransactions.length === 0}
              onClick={handleExportCsv}
              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#0B2239] bg-white hover:bg-slate-100 border border-[#DDE7EA] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              <span>Exporter CSV</span>
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucun mouvement enregistré dans le journal de caisse.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-3 px-4 font-semibold">Reçu / Horodatage</th>
                      <th className="py-3 px-4 font-semibold">Type &amp; Origine</th>
                      <th className="py-3 px-4 font-semibold">Payeur / Patient</th>
                      <th className="py-3 px-4 font-semibold">Prestation</th>
                      <th className="py-3 px-4 font-semibold">Mode</th>
                      <th className="py-3 px-4 font-semibold text-right">Montant FCFA</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransactions.map((tx) => {
                      const pat = tx.patientId ? patientsMap.get(tx.patientId) : undefined;
                      const fac = tx.factureId ? facturesMap.get(tx.factureId) : undefined;
                      const parentSession = sessionsMap.get(tx.sessionId);
                      const canCancel =
                        canManageCaisse &&
                        tx.status === 'valide' &&
                        (effectiveRole === 'admin' ||
                          !parentSession ||
                          parentSession.status === 'ouverte');
                      const isCancelled = tx.status === 'annule';
                      return (
                        <tr
                          key={tx.id}
                          className={
                            isCancelled ? 'bg-red-50/30 text-slate-400' : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div
                              className={`font-mono font-bold ${isCancelled ? 'line-through text-red-700' : 'text-[#0B2239]'}`}
                            >
                              {tx.receiptNumber}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {tx.createdAt
                                ? formatTimestampDateTime(tx.createdAt)
                                : formatDateFr(tx.sessionDate)}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 font-semibold">
                              {tx.transactionType === 'encaissement' ? (
                                <ArrowDownRight className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5 text-amber-700" />
                              )}
                              <span
                                className={
                                  isCancelled
                                    ? 'text-red-700'
                                    : tx.transactionType === 'encaissement'
                                      ? 'text-emerald-800'
                                      : 'text-amber-800'
                                }
                              >
                                {isCancelled
                                  ? 'ANNULÉ'
                                  : CASH_TRANSACTION_TYPE_LABELS[tx.transactionType]}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {CASH_SOURCE_TYPE_LABELS[tx.sourceType]}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{tx.payerName}</div>
                            {tx.patientCode && (
                              <div className="font-mono text-[11px] text-slate-500">
                                {tx.patientCode}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <div className={isCancelled ? 'line-through' : 'text-slate-800'}>
                              {tx.description}
                            </div>
                            {tx.invoiceNumber && (
                              <div className="font-mono text-[11px] text-teal-800">
                                {tx.invoiceNumber}
                              </div>
                            )}
                            {isCancelled && tx.cancelledReason && (
                              <div className="text-[11px] text-red-700 mt-0.5">
                                Motif : {tx.cancelledReason}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 text-slate-700">
                              {tx.paymentMethod === 'mobile_money' ? (
                                <Smartphone className="w-3.5 h-3.5 text-sky-600" />
                              ) : tx.paymentMethod === 'carte' ? (
                                <CreditCard className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <Banknote className="w-3.5 h-3.5 text-emerald-700" />
                              )}
                              <span>{PAYMENT_METHOD_LABELS[tx.paymentMethod]}</span>
                            </div>
                            {tx.referenceNumber && (
                              <div className="font-mono text-[11px] text-slate-500">
                                Réf. {tx.referenceNumber}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                            <span
                              className={
                                isCancelled
                                  ? 'line-through text-red-700'
                                  : tx.transactionType === 'encaissement'
                                    ? 'text-emerald-800'
                                    : 'text-amber-800'
                              }
                            >
                              {tx.transactionType === 'encaissement' ? '+' : '-'}
                              {formatFcfa(tx.amountFcfa)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setPrintablePayload({
                                    type: 'caisse_recu',
                                    transaction: tx,
                                    facture: fac,
                                    patient: pat,
                                  })
                                }
                                className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Reçu</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const p: PrintableDocumentPayload = {
                                    type: 'caisse_recu',
                                    transaction: tx,
                                    facture: fac,
                                    patient: pat,
                                  };
                                  triggerDirectPdfDownload(p, clinicMeta);
                                  logCaisseExportAudit('pdf', p);
                                }}
                                className="min-h-[32px] px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                              {canCancel && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCancellingTx(tx);
                                    setCancelReason('');
                                    setCancelError(null);
                                  }}
                                  className="min-h-[32px] px-2 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer"
                                >
                                  Annuler
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="lg:hidden divide-y divide-slate-100">
                {filteredTransactions.map((tx) => {
                  const pat = tx.patientId ? patientsMap.get(tx.patientId) : undefined;
                  const fac = tx.factureId ? facturesMap.get(tx.factureId) : undefined;
                  const parentSession = sessionsMap.get(tx.sessionId);
                  const canCancel =
                    canManageCaisse &&
                    tx.status === 'valide' &&
                    (effectiveRole === 'admin' ||
                      !parentSession ||
                      parentSession.status === 'ouverte');
                  const isCancelled = tx.status === 'annule';
                  return (
                    <div key={tx.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-mono font-bold ${isCancelled ? 'line-through text-red-700' : 'text-[#0B2239]'}`}
                        >
                          {tx.receiptNumber}
                        </span>
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            isCancelled
                              ? 'line-through text-red-700'
                              : tx.transactionType === 'encaissement'
                                ? 'text-emerald-800'
                                : 'text-amber-800'
                          }`}
                        >
                          {tx.transactionType === 'encaissement' ? '+' : '-'}
                          {formatFcfa(tx.amountFcfa)}
                        </span>
                      </div>
                      <p className="font-semibold text-slate-900">
                        {tx.payerName} · {CASH_TRANSACTION_TYPE_LABELS[tx.transactionType]}
                      </p>
                      <p className="text-slate-600">{tx.description}</p>
                      <p className="text-slate-500">
                        {PAYMENT_METHOD_LABELS[tx.paymentMethod]} · {tx.cashierName}
                      </p>
                      {isCancelled && (
                        <p className="text-red-700 font-medium">
                          Annulé : {tx.cancelledReason}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setPrintablePayload({
                              type: 'caisse_recu',
                              transaction: tx,
                              facture: fac,
                              patient: pat,
                            })
                          }
                          className="min-h-[34px] px-2.5 py-1 font-medium text-slate-700 bg-white border border-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Reçu</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const p: PrintableDocumentPayload = {
                              type: 'caisse_recu',
                              transaction: tx,
                              facture: fac,
                              patient: pat,
                            };
                            triggerDirectPdfDownload(p, clinicMeta);
                            logCaisseExportAudit('pdf', p);
                          }}
                          className="min-h-[34px] px-2.5 py-1 font-medium text-white bg-emerald-700 rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingTx(tx);
                              setCancelReason('');
                              setCancelError(null);
                            }}
                            className="min-h-[34px] px-2.5 py-1 font-medium text-red-700 bg-red-50 border border-red-200 rounded-md cursor-pointer"
                          >
                            Annuler
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* CONTENU SOUS-ONGLET 4 : SESSIONS & CLÔTURES */}
      {subTab === 'sessions' && (
        <div className="bg-white border border-[#DDE7EA] rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-[#F9FCFC]">
            <h2 className="text-sm font-bold text-[#0B2239]">
              Historique des sessions &amp; clôtures de caisse
            </h2>
            <p className="text-xs text-slate-500">
              Contrôle journalier des fonds de caisse, encaissements par mode, comptage physique et écarts FCFA.
            </p>
          </div>

          {cashSessions.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucune session de caisse enregistrée pour le moment.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {cashSessions.map((sess) => {
                const sessTxs = cashTransactions.filter((t) => t.sessionId === sess.id);
                return (
                  <div
                    key={sess.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono font-bold text-[#0B2239]">
                          {sess.sessionCode}
                        </span>
                        <span className="text-xs text-slate-600">
                          {formatDateFr(sess.sessionDate)} · {sess.cashierName}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            sess.status === 'ouverte' ? 'text-emerald-700' : 'text-slate-700'
                          }`}
                        >
                          · {CASH_SESSION_STATUS_LABELS[sess.status]}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-700">
                        <span>Fond : {formatFcfa(sess.openingFloatFcfa)}</span>
                        <span className="text-emerald-800">
                          Espèces : {formatFcfa(sess.cashInFcfa)}
                        </span>
                        <span className="text-sky-800">
                          MoMo : {formatFcfa(sess.mobileMoneyInFcfa)}
                        </span>
                        <span className="text-indigo-800">
                          Carte : {formatFcfa(sess.cardInFcfa)}
                        </span>
                        <span className="text-amber-800">
                          Sorties : {formatFcfa(sess.cashOutFcfa)}
                        </span>
                      </div>

                      <p className="text-xs font-mono tabular-nums text-slate-600">
                        Attendu tiroir : <strong>{formatFcfa(sess.expectedCashFcfa)}</strong>
                        {sess.status === 'cloturee' && (
                          <>
                            {' '}
                            · Compté : <strong>{formatFcfa(sess.countedCashFcfa)}</strong> · Écart :{' '}
                            <strong
                              className={
                                sess.varianceFcfa === 0
                                  ? 'text-emerald-700'
                                  : sess.varianceFcfa > 0
                                    ? 'text-sky-700'
                                    : 'text-red-700'
                              }
                            >
                              {sess.varianceFcfa > 0 ? '+' : ''}
                              {formatFcfa(sess.varianceFcfa)}
                            </strong>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPrintablePayload({
                            type: 'caisse_cloture',
                            session: sess,
                            transactions: sessTxs,
                          })
                        }
                        className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Bordereau</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const p: PrintableDocumentPayload = {
                            type: 'caisse_cloture',
                            session: sess,
                            transactions: sessTxs,
                          };
                          triggerDirectPdfDownload(p, clinicMeta);
                          logCaisseExportAudit('pdf', p);
                        }}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-[#0B2239] hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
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
      )}

      {/* MODALE : OUVRIR LA CAISSE */}
      {openSessionModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-xl border border-slate-200">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-[#0B2239] flex items-center gap-2">
                <Unlock className="w-4 h-4 text-emerald-700" />
                <span>Ouvrir une session de caisse</span>
              </h2>
              <button
                type="button"
                onClick={() => setOpenSessionModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleOpenSession(e)} className="p-5 space-y-4">
              {sessionError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {sessionError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fond de caisse initial en tiroir (FCFA) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={500000000}
                  step={500}
                  value={openingFloatInput}
                  onChange={(e) => setOpeningFloatInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observations d’ouverture
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={openingNotesInput}
                  onChange={(e) => setOpeningNotesInput(e.target.value)}
                  placeholder="Ex. : Billetage vérifié avec la direction…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setOpenSessionModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={sessionSubmitting}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {sessionSubmitting ? 'Ouverture…' : 'Confirmer l’ouverture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODALE : CLÔTURER LA CAISSE */}
      {closeSessionModalOpen && activeSession && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-[#0B2239] flex items-center gap-2">
                <Lock className="w-4 h-4 text-teal-700" />
                <span>Clôturer la session {activeSession.sessionCode}</span>
              </h2>
              <button
                type="button"
                onClick={() => setCloseSessionModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCloseSession(e)} className="p-5 space-y-4">
              {sessionError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {sessionError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] text-xs">
                <div>
                  <p className="text-slate-500">Fond initial</p>
                  <p className="font-mono font-bold text-[#0B2239]">
                    {formatFcfa(activeSession.openingFloatFcfa)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Espèces attendues (calculées)</p>
                  <p className="font-mono font-bold text-emerald-800">
                    {formatFcfa(activeSession.expectedCashFcfa)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Mobile Money encaissé</p>
                  <p className="font-mono font-bold text-sky-800">
                    {formatFcfa(activeSession.mobileMoneyInFcfa)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Carte bancaire encaissée</p>
                  <p className="font-mono font-bold text-indigo-800">
                    {formatFcfa(activeSession.cardInFcfa)}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Montant physique compté en tiroir (FCFA) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={500000000}
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                />
              </div>

              <div
                className={`p-3 rounded-lg border text-xs flex items-center justify-between ${
                  closingVariancePreview === 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : closingVariancePreview > 0
                      ? 'bg-sky-50 border-sky-200 text-sky-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <span className="font-semibold">Écart de caisse constaté :</span>
                <span className="font-mono tabular-nums font-bold text-sm">
                  {closingVariancePreview === 0
                    ? '0 FCFA (Caisse conforme)'
                    : `${closingVariancePreview > 0 ? '+' : ''}${formatFcfa(closingVariancePreview)}`}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Justification de l’écart / Observations de clôture
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={closingNotesInput}
                  onChange={(e) => setClosingNotesInput(e.target.value)}
                  placeholder="Remise de caisse au coffre ou à la direction…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setCloseSessionModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={sessionSubmitting}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0B2239] hover:bg-slate-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {sessionSubmitting ? 'Clôture…' : 'Valider la clôture définitive'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODALE : ENCAISSER UNE FACTURE EXISTANTE */}
      {settlingFacture && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h2 className="text-base font-bold text-[#0B2239] flex items-center gap-2">
                <Banknote className="w-4 h-4 text-emerald-700" />
                <span>Encaisser {settlingFacture.invoiceNumber}</span>
              </h2>
              <button
                type="button"
                onClick={() => setSettlingFacture(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSettleFacture(e)} className="p-5 space-y-4">
              {settleError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {settleError}
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] text-xs space-y-1">
                <p className="font-bold text-[#0B2239]">
                  {settlingFacture.patientName} ({settlingFacture.patientCode})
                </p>
                <p className="text-slate-600 font-mono tabular-nums">
                  Part patient : {formatFcfa(settlingFacture.patientShareFcfa)} · Déjà payé :{' '}
                  {formatFcfa(settlingFacture.amountPaidFcfa)} ·{' '}
                  <strong className="text-amber-800">
                    Reste dû : {formatFcfa(settlingFacture.balanceDueFcfa)}
                  </strong>
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Montant encaissé maintenant (FCFA) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={settlingFacture.balanceDueFcfa}
                    value={settleAmountInput}
                    onChange={(e) => setSettleAmountInput(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mode de règlement *
                  </label>
                  <select
                    value={settleMethod}
                    onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {PAYMENT_METHOD_LABELS[pm]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {settleMethod === 'especes' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-emerald-50/40 border border-emerald-200 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Espèces remises par le payeur (FCFA)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={settleTenderedInput}
                      onChange={(e) => setSettleTenderedInput(e.target.value)}
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col justify-center">
                    <span className="text-slate-600">Monnaie à rendre :</span>
                    <span className="text-base font-bold font-mono tabular-nums text-teal-800">
                      {formatFcfa(settleChangeDue)}
                    </span>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Référence Mobile Money / Carte / Bon assurance
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={settleReference}
                    onChange={(e) => setSettleReference(e.target.value)}
                    placeholder="Ex. : TX-MTN-883421 ou N° bon"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom du payeur / déposant *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={settlePayerName}
                  onChange={(e) => setSettlePayerName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observations de caisse
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder="Complément d’information pour le reçu…"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setSettlingFacture(null)}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={settleSaving}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {settleSaving ? 'Encaissement…' : 'Valider & Émettre le Reçu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODALE : SORTIE DE CAISSE / REMBOURSEMENT */}
      {outflowModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h2 className="text-base font-bold text-[#0B2239] flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-amber-700" />
                <span>Sortie de caisse ou Remboursement</span>
              </h2>
              <button
                type="button"
                onClick={() => setOutflowModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveOutflow(e)} className="p-5 space-y-4">
              {outflowError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {outflowError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Type d’opération *
                  </label>
                  <select
                    value={outflowType}
                    onChange={(e) =>
                      setOutflowType(e.target.value as 'decaissement' | 'remboursement')
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="decaissement">Sortie de caisse / Dépense</option>
                    <option value="remboursement">Remboursement patient</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mode *
                  </label>
                  <select
                    value={outflowMethod}
                    onChange={(e) => setOutflowMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="especes">Espèces FCFA</option>
                    <option value="mobile_money">Mobile Money (MTN / Airtel)</option>
                  </select>
                </div>
              </div>

              {outflowType === 'remboursement' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Patient concerné
                    </label>
                    <select
                      value={outflowPatientId}
                      onChange={(e) => {
                        const p = patientsMap.get(e.target.value);
                        setOutflowPatientId(e.target.value);
                        if (p) setOutflowPayerName(p.fullName);
                      }}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Sélectionner…</option>
                      {patients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName} ({p.patientCode})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Facture liée (optionnel)
                    </label>
                    <select
                      value={outflowFactureId}
                      onChange={(e) => setOutflowFactureId(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Aucune</option>
                      {facturesList.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.invoiceNumber} · {f.patientName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bénéficiaire *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={outflowPayerName}
                    onChange={(e) => setOutflowPayerName(e.target.value)}
                    placeholder="Nom du bénéficiaire ou fournisseur"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Montant (FCFA) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={50000000}
                    value={outflowAmountInput}
                    onChange={(e) => setOutflowAmountInput(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motif / Justificatif de l’opération *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={240}
                  value={outflowDescription}
                  onChange={(e) => setOutflowDescription(e.target.value)}
                  placeholder="Ex. : Remboursement trop-perçu ou Achat petit matériel urgence"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Référence pièce / Notes
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={outflowNotes}
                  onChange={(e) => setOutflowNotes(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setOutflowModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={outflowSaving}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {outflowSaving ? 'Enregistrement…' : 'Enregistrer la sortie'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODALE : ANNULATION TRAÇABLE D'UN REÇU */}
      {cancellingTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-xl border border-slate-200">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-red-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-700" />
                <span>Annuler le reçu {cancellingTx.receiptNumber}</span>
              </h2>
              <button
                type="button"
                onClick={() => setCancellingTx(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleConfirmCancelTx(e)} className="p-5 space-y-4">
              {cancelError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {cancelError}
                </div>
              )}
              <div className="p-3 rounded-lg bg-red-50/70 border border-red-200 text-xs text-red-900 space-y-1">
                <p className="font-semibold">
                  Montant : {formatFcfa(cancellingTx.amountFcfa)} · {cancellingTx.payerName}
                </p>
                <p>
                  Par transparence, le reçu reste conservé dans le journal avec le statut{' '}
                  <strong>ANNULÉ</strong> et les totaux de session / facture sont recalculés.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motif obligatoire de l’annulation *
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  maxLength={300}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Ex. : Erreur de saisie sur le mode de paiement ou doublon…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setCancellingTx(null)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Retour
                </button>
                <button
                  type="submit"
                  disabled={cancelSaving}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {cancelSaving ? 'Annulation…' : 'Confirmer l’annulation'}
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
        onAfterExport={(actionType, payload) => logCaisseExportAudit(actionType, payload)}
      />
    </div>
  );
}
