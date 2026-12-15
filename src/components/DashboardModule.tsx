import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BedDouble,
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  DoorOpen,
  FileHeart,
  FileText,
  FlaskConical,
  Pill,
  ReceiptText,
  Search,
  Stethoscope,
  TrendingUp,
  UserCog,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateFr, formatFcfa } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import { CreateClinicModal } from './CreateClinicModal';
import {
  CreateStaffAccountModal,
  CreatedStaffAccountSummary,
} from './CreateStaffAccountModal';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  Appointment,
  AppointmentStatus,
  CashSession,
  CashTransaction,
  Doctor,
  Facture,
  GateEntry,
  HOSPITAL_WARDS,
  Hospitalization,
  LAB_STATUS_LABELS,
  LabExam,
  PHARMACY_CATEGORY_LABELS,
  Patient,
  PharmacyItem,
  ROLE_LABELS,
} from '../types/clinic';

export type DashboardTargetTab =
  | 'guerite'
  | 'patients'
  | 'dossier_medical'
  | 'rendez_vous'
  | 'laboratoire'
  | 'pharmacie'
  | 'hospitalisation'
  | 'caisse'
  | 'documents'
  | 'medecins'
  | 'roles'
  | 'audit';

interface DashboardModuleProps {
  patients: Patient[];
  doctors: Doctor[];
  gateEntriesList: GateEntry[];
  appointmentsList: Appointment[];
  labExamsList: LabExam[];
  pharmacyItemsList: PharmacyItem[];
  hospitalizationsList: Hospitalization[];
  facturesList: Facture[];
  cashSessions?: CashSession[];
  cashTransactions?: CashTransaction[];
  loading: boolean;
  allowedTabs: DashboardTargetTab[];
  onNavigate: (tab: DashboardTargetTab) => void;
  onSelectPatient?: (patient: Patient) => void;
}

interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

function MultiDonutChart({
  slices,
  centerValue,
  centerLabel,
  emptyLabel = 'Aucune donnée',
}: {
  slices: DonutSlice[];
  centerValue: string;
  centerLabel: string;
  emptyLabel?: string;
}) {
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const size = 148;
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="relative w-[148px] h-[148px] shrink-0 mx-auto sm:mx-0">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={`${centerLabel} : ${centerValue}`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E8EFF2"
          strokeWidth={strokeWidth}
        />
        {total > 0 &&
          slices.map((slice) => {
            if (slice.value <= 0) return null;
            const fraction = slice.value / total;
            const dashLength = fraction * circumference;
            const dashOffset = -cumulativeOffset;
            cumulativeOffset += dashLength;
            return (
              <circle
                key={slice.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dashLength} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
              />
            );
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
        <span className="font-mono tabular-nums text-2xl font-bold text-[#0B2239] leading-none">
          {total === 0 && centerValue === '0%' ? '0%' : centerValue}
        </span>
        <span className="mt-1 text-[11px] font-medium text-slate-500 leading-tight truncate max-w-[92px]">
          {total === 0 && !centerValue ? emptyLabel : centerLabel}
        </span>
      </div>
    </div>
  );
}

const DEPARTMENT_COLORS = ['#4F46E5', '#0EA5E9', '#14B8A6', '#F59E0B', '#EC4899'];

function toIsoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getAppointmentStatusMeta(status: AppointmentStatus): {
  label: string;
  textClass: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  switch (status) {
    case 'termine':
      return {
        label: APPOINTMENT_STATUS_LABELS[status],
        textClass: 'text-emerald-700',
        icon: CheckCircle2,
      };
    case 'en_salle':
      return {
        label: APPOINTMENT_STATUS_LABELS[status],
        textClass: 'text-amber-700',
        icon: Clock,
      };
    case 'confirme':
      return {
        label: APPOINTMENT_STATUS_LABELS[status],
        textClass: 'text-sky-700',
        icon: CheckCircle2,
      };
    case 'planifie':
      return {
        label: APPOINTMENT_STATUS_LABELS[status],
        textClass: 'text-indigo-700',
        icon: CalendarClock,
      };
    case 'annule':
      return {
        label: APPOINTMENT_STATUS_LABELS[status],
        textClass: 'text-red-700',
        icon: XCircle,
      };
  }
}

export function DashboardModule({
  patients,
  doctors,
  gateEntriesList,
  appointmentsList,
  labExamsList,
  pharmacyItemsList,
  hospitalizationsList,
  facturesList,
  cashSessions = [],
  cashTransactions = [],
  loading,
  allowedTabs,
  onNavigate,
  onSelectPatient,
}: DashboardModuleProps) {
  const {
    clinic,
    userAccount,
    effectiveRole,
    canCreateClinic,
    postAuthIntent,
    setPostAuthIntent,
  } = useAuth();
  const todayIso = toIsoDay(new Date());

  const [searchQuery, setSearchQuery] = useState('');
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [apptScope, setApptScope] = useState<'today' | 'all'>('today');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [createClinicOpen, setCreateClinicOpen] = useState(false);
  const [createdClinicNotice, setCreatedClinicNotice] = useState<string | null>(null);
  const [createStaffOpen, setCreateStaffOpen] = useState(false);
  const [createdStaffNotice, setCreatedStaffNotice] = useState<string | null>(null);

  useEffect(() => {
    if (canCreateClinic && postAuthIntent === 'create_clinic') {
      setCreateClinicOpen(true);
      setPostAuthIntent('signin');
    }
  }, [canCreateClinic, postAuthIntent, setPostAuthIntent]);

  const isAdmin = effectiveRole === 'admin';
  const isDirectorGeneral = effectiveRole === 'directeur_general';

  const canSeeMedical =
    effectiveRole === 'admin' ||
    isDirectorGeneral ||
    effectiveRole === 'medecin' ||
    effectiveRole === 'infirmier';
  const canSeePatients = allowedTabs.includes('patients');
  const canSeeDoctors = allowedTabs.includes('medecins');
  const canSeeAppointments = allowedTabs.includes('rendez_vous');
  const canSeePharmacy = allowedTabs.includes('pharmacie');
  const canSeeLabs =
    (allowedTabs.includes('laboratoire') || allowedTabs.includes('dossier_medical')) &&
    (effectiveRole === 'admin' ||
      isDirectorGeneral ||
      effectiveRole === 'medecin' ||
      effectiveRole === 'infirmier' ||
      effectiveRole === 'laborantin');
  const canSeeHosp =
    (allowedTabs.includes('hospitalisation') || allowedTabs.includes('dossier_medical')) &&
    canSeeMedical;
  const canSeeCaisse =
    allowedTabs.includes('caisse') &&
    (effectiveRole === 'admin' || isDirectorGeneral || effectiveRole === 'caissier');
  const canSeeBilling =
    (allowedTabs.includes('documents') || allowedTabs.includes('caisse')) &&
    (effectiveRole === 'admin' ||
      isDirectorGeneral ||
      effectiveRole === 'accueil' ||
      effectiveRole === 'caissier');

  const stats = useMemo(() => {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysAgoMs = sevenDaysAgo.getTime();

    const recentPatientsCount = patients.filter((p) => {
      const ms = p.createdAt?.toMillis?.() ?? 0;
      return ms >= sevenDaysAgoMs;
    }).length;

    const todayAppointments = appointmentsList.filter((a) => a.appointmentDate === todayIso);
    const activeTodayAppointments = todayAppointments.filter((a) => a.status !== 'annule');
    const waitingRoom = todayAppointments.filter((a) => a.status === 'en_salle').length;
    const confirmedToday = todayAppointments.filter((a) => a.status === 'confirme').length;

    const availableDoctors = doctors.filter((d) => d.availability === 'disponible').length;

    const hospitalizedOnly = hospitalizationsList.filter((h) => h.status === 'hospitalise').length;
    const observationOnly = hospitalizationsList.filter((h) => h.status === 'observation').length;
    const occupiedBeds = hospitalizedOnly + observationOnly;
    const nominalCapacity = Math.max(HOSPITAL_WARDS.length * 5, occupiedBeds);
    const availableBeds = Math.max(0, nominalCapacity - occupiedBeds);
    const bedOccupancyPct =
      nominalCapacity > 0 ? Math.round((occupiedBeds / nominalCapacity) * 100) : 0;

    const pendingLabs = labExamsList.filter(
      (e) => e.status === 'demande' || e.status === 'preleve' || e.status === 'en_cours',
    );
    const criticalLabs = labExamsList.filter((e) => e.interpretation === 'critique');

    const lowStockItems = pharmacyItemsList.filter((p) => p.stockQuantity <= p.minThreshold);
    const outOfStockItems = pharmacyItemsList.filter((p) => p.stockQuantity === 0);
    const healthyStockItems = pharmacyItemsList.filter((p) => p.stockQuantity > p.minThreshold);

    const presentGate = gateEntriesList.filter((g) => g.status === 'present').length;

    const openCashSession = cashSessions.find((s) => s.status === 'ouverte') ?? null;
    const validReceiptsCount = cashTransactions.filter((t) => t.status === 'valide').length;
    const pendingInvoices = facturesList.filter(
      (f) => f.paymentStatus !== 'annulee' && f.balanceDueFcfa > 0,
    );

    const totalCollectedFcfa = facturesList
      .filter((f) => f.paymentStatus !== 'annulee')
      .reduce((sum, f) => sum + (Number(f.amountPaidFcfa) || 0), 0);
    const totalBalanceDueFcfa = pendingInvoices.reduce(
      (sum, f) => sum + (Number(f.balanceDueFcfa) || 0),
      0,
    );

    return {
      recentPatientsCount,
      todayAppointments,
      activeTodayAppointments,
      waitingRoom,
      confirmedToday,
      availableDoctors,
      hospitalizedOnly,
      observationOnly,
      occupiedBeds,
      nominalCapacity,
      availableBeds,
      bedOccupancyPct,
      pendingLabs,
      criticalLabs,
      lowStockItems,
      outOfStockItems,
      healthyStockItems,
      presentGate,
      openCashSession,
      validReceiptsCount,
      pendingInvoices,
      totalCollectedFcfa,
      totalBalanceDueFcfa,
    };
  }, [
    patients,
    appointmentsList,
    doctors,
    hospitalizationsList,
    labExamsList,
    pharmacyItemsList,
    gateEntriesList,
    facturesList,
    cashSessions,
    cashTransactions,
    todayIso,
  ]);

  // Répartition par spécialité médicale (ou catégorie pharmacie pour le pharmacien)
  const departmentBreakdown = useMemo(() => {
    if (doctors.length > 0 && patients.length > 0) {
      const doctorSpecialtyById = new Map<string, string>();
      for (const doc of doctors) {
        doctorSpecialtyById.set(doc.id, doc.specialty || 'Médecine générale');
      }
      const counts = new Map<string, number>();
      for (const p of patients) {
        const spec = doctorSpecialtyById.get(p.primaryDoctorId) || 'Médecine générale';
        counts.set(spec, (counts.get(spec) ?? 0) + 1);
      }
      return {
        title: 'Patients par spécialité',
        items: Array.from(counts.entries())
          .map(([label, value]) => ({ label, value }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 5),
      };
    }

    if (canSeeHosp && hospitalizationsList.length > 0) {
      const counts = new Map<string, number>();
      for (const h of hospitalizationsList) {
        const ward = h.ward || 'Hospitalisation';
        counts.set(ward, (counts.get(ward) ?? 0) + 1);
      }
      return {
        title: 'Séjours par unité',
        items: Array.from(counts.entries())
          .map(([label, value]) => ({ label, value }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 5),
      };
    }

    if (canSeePharmacy && pharmacyItemsList.length > 0) {
      const counts = new Map<string, number>();
      for (const item of pharmacyItemsList) {
        const cat = PHARMACY_CATEGORY_LABELS[item.category] ?? 'Autres';
        counts.set(cat, (counts.get(cat) ?? 0) + item.stockQuantity);
      }
      return {
        title: 'Unités en stock par catégorie',
        items: Array.from(counts.entries())
          .map(([label, value]) => ({ label, value }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 5),
      };
    }

    return { title: 'Patients par spécialité', items: [] as Array<{ label: string; value: number }> };
  }, [doctors, patients, canSeeHosp, hospitalizationsList, canSeePharmacy, pharmacyItemsList]);

  // Tendance réelle sur les 7 derniers jours (RDV + passages guérite + examens labo + nouveaux dossiers)
  const weeklyTrend = useMemo(() => {
    const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
    const days: Array<{ iso: string; shortLabel: string; fullDate: string; count: number }> = [];

    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      const iso = toIsoDay(d);
      days.push({
        iso,
        shortLabel: dayNames[d.getDay()],
        fullDate: formatDateFr(iso),
        count: 0,
      });
    }

    const indexByIso = new Map(days.map((day, idx) => [day.iso, idx]));

    for (const appt of appointmentsList) {
      if (appt.status === 'annule') continue;
      const idx = indexByIso.get(appt.appointmentDate);
      if (idx !== undefined) days[idx].count += 1;
    }

    for (const entry of gateEntriesList) {
      const d = entry.entryAt?.toDate?.();
      if (!d) continue;
      const idx = indexByIso.get(toIsoDay(d));
      if (idx !== undefined) days[idx].count += 1;
    }

    for (const lab of labExamsList) {
      const idx = indexByIso.get(lab.requestedDate);
      if (idx !== undefined) days[idx].count += 1;
    }

    for (const pat of patients) {
      const d = pat.createdAt?.toDate?.();
      if (!d) continue;
      const idx = indexByIso.get(toIsoDay(d));
      if (idx !== undefined) days[idx].count += 1;
    }

    return days;
  }, [appointmentsList, gateEntriesList, labExamsList, patients]);

  const weeklyTrendTotal = useMemo(
    () => weeklyTrend.reduce((sum, d) => sum + d.count, 0),
    [weeklyTrend],
  );

  // Donut Statut des rendez-vous (ou statut examens labo si le rôle n'a pas RDV)
  const statusBreakdown = useMemo(() => {
    if (canSeeAppointments) {
      const source = apptScope === 'today' ? stats.todayAppointments : appointmentsList;
      const termine = source.filter((a) => a.status === 'termine').length;
      const confirme = source.filter((a) => a.status === 'confirme').length;
      const planifie = source.filter((a) => a.status === 'planifie').length;
      const enSalle = source.filter((a) => a.status === 'en_salle').length;
      const annule = source.filter((a) => a.status === 'annule').length;

      return {
        title: 'Statut des rendez-vous',
        isAppointments: true,
        total: source.length,
        centerLabel: apptScope === 'today' ? 'Aujourd’hui' : 'Total',
        slices: [
          { label: 'Terminés', value: termine, color: '#10B981' },
          { label: 'Confirmés', value: confirme, color: '#0EA5E9' },
          { label: 'Planifiés', value: planifie, color: '#6366F1' },
          { label: 'En salle', value: enSalle, color: '#F59E0B' },
          { label: 'Annulés', value: annule, color: '#F43F5E' },
        ],
      };
    }

    if (canSeeLabs) {
      const demande = labExamsList.filter((e) => e.status === 'demande').length;
      const enCours = labExamsList.filter(
        (e) => e.status === 'preleve' || e.status === 'en_cours',
      ).length;
      const resultat = labExamsList.filter((e) => e.status === 'resultat_disponible').length;
      const valide = labExamsList.filter((e) => e.status === 'valide').length;
      return {
        title: 'Statut des examens labo',
        isAppointments: false,
        total: labExamsList.length,
        centerLabel: 'Analyses',
        slices: [
          { label: 'Validés', value: valide, color: '#10B981' },
          { label: 'Résultats saisis', value: resultat, color: '#0EA5E9' },
          { label: 'En cours / Prélevés', value: enCours, color: '#F59E0B' },
          { label: 'Demandés', value: demande, color: '#6366F1' },
        ],
      };
    }

    const factPayees = facturesList.filter((f) => f.paymentStatus === 'payee').length;
    const factPartielles = facturesList.filter((f) => f.paymentStatus === 'partielle').length;
    const factEmises = facturesList.filter((f) => f.paymentStatus === 'emise').length;
    return {
      title: 'Statut de facturation',
      isAppointments: false,
      total: facturesList.length,
      centerLabel: 'Factures',
      slices: [
        { label: 'Payées', value: factPayees, color: '#10B981' },
        { label: 'Partielles', value: factPartielles, color: '#F59E0B' },
        { label: 'Émises', value: factEmises, color: '#0EA5E9' },
      ],
    };
  }, [canSeeAppointments, apptScope, stats.todayAppointments, appointmentsList, canSeeLabs, labExamsList, facturesList]);

  // Liste filtrée des rendez-vous pour le tableau bas
  const displayedAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      apptScope === 'today' && stats.todayAppointments.length > 0
        ? stats.todayAppointments
        : appointmentsList;
    const filtered = !q
      ? base
      : base.filter(
          (a) =>
            a.patientName.toLowerCase().includes(q) ||
            a.patientCode.toLowerCase().includes(q) ||
            a.doctorName.toLowerCase().includes(q) ||
            a.reason.toLowerCase().includes(q),
        );
    return filtered.slice(0, 6);
  }, [apptScope, stats.todayAppointments, appointmentsList, searchQuery]);

  // Recherche globale rapide (patients, médecins, rendez-vous)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return null;
    const matchedPatients = patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.patientCode.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q),
      )
      .slice(0, 4);
    const matchedDoctors = doctors
      .filter(
        (d) =>
          d.fullName.toLowerCase().includes(q) || d.specialty.toLowerCase().includes(q),
      )
      .slice(0, 3);
    const matchedAppointments = appointmentsList
      .filter(
        (a) =>
          a.patientName.toLowerCase().includes(q) ||
          a.doctorName.toLowerCase().includes(q) ||
          a.reason.toLowerCase().includes(q),
      )
      .slice(0, 3);
    return {
      patients: matchedPatients,
      doctors: matchedDoctors,
      appointments: matchedAppointments,
      total: matchedPatients.length + matchedDoctors.length + matchedAppointments.length,
    };
  }, [searchQuery, patients, doctors, appointmentsList]);

  // Alertes réelles cliquables
  const activeAlerts = useMemo(() => {
    const alerts: Array<{
      id: string;
      title: string;
      detail: string;
      targetTab: DashboardTargetTab;
      severity: 'critical' | 'warning' | 'info';
    }> = [];

    if (canSeePharmacy && stats.outOfStockItems.length > 0) {
      alerts.push({
        id: 'rupture-stock',
        title: `${stats.outOfStockItems.length} rupture(s) de stock en pharmacie`,
        detail: stats.outOfStockItems
          .slice(0, 2)
          .map((i) => i.name)
          .join(', '),
        targetTab: 'pharmacie',
        severity: 'critical',
      });
    } else if (canSeePharmacy && stats.lowStockItems.length > 0) {
      alerts.push({
        id: 'bas-stock',
        title: `${stats.lowStockItems.length} article(s) sous le seuil d’alerte`,
        detail: stats.lowStockItems
          .slice(0, 2)
          .map((i) => i.name)
          .join(', '),
        targetTab: 'pharmacie',
        severity: 'warning',
      });
    }

    if (canSeeLabs && stats.criticalLabs.length > 0) {
      alerts.push({
        id: 'lab-critique',
        title: `${stats.criticalLabs.length} résultat(s) biologique(s) critique(s)`,
        detail: 'Vérifier les bulletins du laboratoire',
        targetTab: 'laboratoire',
        severity: 'critical',
      });
    } else if (canSeeLabs && stats.pendingLabs.length > 0) {
      alerts.push({
        id: 'lab-attente',
        title: `${stats.pendingLabs.length} examen(s) de laboratoire en attente`,
        detail: 'Demandes ou prélèvements à traiter',
        targetTab: 'laboratoire',
        severity: 'info',
      });
    }

    if (canSeeAppointments && stats.waitingRoom > 0) {
      alerts.push({
        id: 'salle-attente',
        title: `${stats.waitingRoom} patient(s) en salle d’attente`,
        detail: 'File d’attente du jour',
        targetTab: 'rendez_vous',
        severity: 'warning',
      });
    }

    if (canSeeCaisse && !stats.openCashSession && !isDirectorGeneral) {
      alerts.push({
        id: 'caisse-fermee',
        title: 'Aucune session de caisse ouverte',
        detail: 'Ouvrez la caisse du jour pour encaisser les règlements',
        targetTab: 'caisse',
        severity: 'warning',
      });
    }

    if (canSeeCaisse && stats.pendingInvoices.length > 0) {
      alerts.push({
        id: 'factures-a-encaisser',
        title: `${stats.pendingInvoices.length} facture(s) en attente d’encaissement`,
        detail: `Reste à encaisser : ${formatFcfa(stats.totalBalanceDueFcfa)}`,
        targetTab: 'caisse',
        severity: 'info',
      });
    }

    return alerts;
  }, [canSeePharmacy, canSeeLabs, canSeeAppointments, canSeeCaisse, isDirectorGeneral, stats]);

  // Actions rapides 2x2 adaptées aux services autorisés
  const quickActionPool: Array<{
    tab: DashboardTargetTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    cardClass: string;
    iconClass: string;
  }> = [
    {
      tab: 'patients',
      label: isDirectorGeneral ? 'Consulter patients' : 'Nouveau patient',
      subtitle: `${patients.length} dossier(s)`,
      icon: UserPlus,
      cardClass: 'bg-indigo-50/80 hover:bg-indigo-100/80 border-indigo-200/70 text-indigo-950',
      iconClass: 'text-indigo-600',
    },
    {
      tab: 'rendez_vous',
      label: isDirectorGeneral ? 'Rendez-vous' : 'Planifier RDV',
      subtitle: `${stats.activeTodayAppointments.length} aujourd’hui`,
      icon: CalendarClock,
      cardClass: 'bg-sky-50/80 hover:bg-sky-100/80 border-sky-200/70 text-sky-950',
      iconClass: 'text-sky-600',
    },
    {
      tab: 'hospitalisation',
      label: isDirectorGeneral ? 'Hospitalisation' : 'Gérer les lits',
      subtitle: `${stats.occupiedBeds}/${stats.nominalCapacity} occupés`,
      icon: BedDouble,
      cardClass: 'bg-emerald-50/80 hover:bg-emerald-100/80 border-emerald-200/70 text-emerald-950',
      iconClass: 'text-emerald-600',
    },
    {
      tab: 'pharmacie',
      label: 'Stock pharmacie',
      subtitle: `${stats.lowStockItems.length} alerte(s)`,
      icon: Pill,
      cardClass: 'bg-rose-50/80 hover:bg-rose-100/80 border-rose-200/70 text-rose-950',
      iconClass: 'text-rose-600',
    },
    {
      tab: 'laboratoire',
      label: 'Laboratoire',
      subtitle: `${stats.pendingLabs.length} en cours`,
      icon: FlaskConical,
      cardClass: 'bg-teal-50/80 hover:bg-teal-100/80 border-teal-200/70 text-teal-950',
      iconClass: 'text-teal-700',
    },
    {
      tab: 'caisse',
      label: 'Caisse & Reçus',
      subtitle: stats.openCashSession
        ? `Ouverte · ${stats.pendingInvoices.length} à encaisser`
        : `${stats.pendingInvoices.length} facture(s) en attente`,
      icon: Banknote,
      cardClass: 'bg-emerald-50/80 hover:bg-emerald-100/80 border-emerald-200/70 text-emerald-950',
      iconClass: 'text-emerald-700',
    },
    {
      tab: 'documents',
      label: 'Devis & Factures',
      subtitle: 'FCFA & Ordonnances',
      icon: FileText,
      cardClass: 'bg-amber-50/80 hover:bg-amber-100/80 border-amber-200/70 text-amber-950',
      iconClass: 'text-amber-700',
    },
    {
      tab: 'dossier_medical',
      label: 'Dossier médical',
      subtitle: 'Entrée à sortie',
      icon: FileHeart,
      cardClass: 'bg-cyan-50/80 hover:bg-cyan-100/80 border-cyan-200/70 text-cyan-950',
      iconClass: 'text-cyan-700',
    },
    {
      tab: 'medecins',
      label: 'Médecins',
      subtitle: `${stats.availableDoctors} disponible(s)`,
      icon: Stethoscope,
      cardClass: 'bg-slate-100/90 hover:bg-slate-200/70 border-slate-200 text-slate-900',
      iconClass: 'text-slate-700',
    },
    {
      tab: 'guerite',
      label: 'Guérite',
      subtitle: `${stats.presentGate} présent(s)`,
      icon: DoorOpen,
      cardClass: 'bg-slate-100/90 hover:bg-slate-200/70 border-slate-200 text-slate-900',
      iconClass: 'text-slate-700',
    },
    {
      tab: 'roles',
      label: 'Équipe & Rôles',
      subtitle: 'Droits par service',
      icon: UserCog,
      cardClass: 'bg-indigo-50/80 hover:bg-indigo-100/80 border-indigo-200/70 text-indigo-950',
      iconClass: 'text-indigo-700',
    },
  ];

  const quickActions = quickActionPool
    .filter((item) => allowedTabs.includes(item.tab))
    .slice(0, 4);

  // Calcul géométrie SVG du graphique de tendance 7 jours
  const trendChart = useMemo(() => {
    const width = 560;
    const height = 176;
    const padLeft = 36;
    const padRight = 18;
    const padTop = 16;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const rawMax = Math.max(...weeklyTrend.map((d) => d.count), 0);
    const yMax = Math.max(4, Math.ceil(rawMax / 4) * 4);
    const yTicks = [0, Math.round(yMax * 0.25), Math.round(yMax * 0.5), Math.round(yMax * 0.75), yMax];

    const points = weeklyTrend.map((d, idx) => {
      const x = padLeft + (weeklyTrend.length > 1 ? (idx / (weeklyTrend.length - 1)) * plotW : plotW / 2);
      const y = padTop + plotH - (d.count / yMax) * plotH;
      return { ...d, x, y };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    return { width, height, padLeft, padTop, plotH, plotW, yMax, yTicks, points, linePath, areaPath };
  }, [weeklyTrend]);

  const maxDeptCount = useMemo(
    () => Math.max(1, ...departmentBreakdown.items.map((i) => i.value)),
    [departmentBreakdown],
  );

  // Carte Donut milieu gauche : Occupation des lits (ou équivalent métier selon rôle)
  const leftDonut = useMemo(() => {
    if (canSeeHosp) {
      return {
        title: 'Occupation des lits',
        centerValue: `${stats.bedOccupancyPct}%`,
        centerLabel: 'Occupés',
        targetTab: 'hospitalisation' as DashboardTargetTab,
        actionLabel: isDirectorGeneral ? 'Voir les lits' : 'Gérer les lits',
        slices: [
          { label: 'Hospitalisés', value: stats.hospitalizedOnly, color: '#4F46E5' },
          { label: 'En observation', value: stats.observationOnly, color: '#0EA5E9' },
          { label: 'Disponibles', value: stats.availableBeds, color: '#CBD5E1' },
        ],
        footnote: `Capacité de référence : ${stats.nominalCapacity} lits`,
      };
    }

    if (canSeePharmacy) {
      const totalItems = pharmacyItemsList.length;
      const pctOk = totalItems > 0 ? Math.round((stats.healthyStockItems.length / totalItems) * 100) : 100;
      return {
        title: 'Disponibilité du stock',
        centerValue: `${pctOk}%`,
        centerLabel: 'Conforme',
        targetTab: 'pharmacie' as DashboardTargetTab,
        actionLabel: 'Ouvrir pharmacie',
        slices: [
          { label: 'Stock normal', value: stats.healthyStockItems.length, color: '#10B981' },
          {
            label: 'Stock bas',
            value: Math.max(0, stats.lowStockItems.length - stats.outOfStockItems.length),
            color: '#F59E0B',
          },
          { label: 'En rupture', value: stats.outOfStockItems.length, color: '#F43F5E' },
        ],
        footnote: `${totalItems} référence(s) en inventaire`,
      };
    }

    if (canSeeLabs) {
      const done = labExamsList.filter(
        (e) => e.status === 'valide' || e.status === 'resultat_disponible',
      ).length;
      const pctDone = labExamsList.length > 0 ? Math.round((done / labExamsList.length) * 100) : 0;
      return {
        title: 'Avancement laboratoire',
        centerValue: `${pctDone}%`,
        centerLabel: 'Traités',
        targetTab: 'laboratoire' as DashboardTargetTab,
        actionLabel: 'Ouvrir labo',
        slices: [
          { label: 'Traités / Validés', value: done, color: '#0F766E' },
          { label: 'En attente', value: stats.pendingLabs.length, color: '#F59E0B' },
        ],
        footnote: `${labExamsList.length} demande(s) enregistrée(s)`,
      };
    }

    const totalFactureAmount = stats.totalCollectedFcfa + stats.totalBalanceDueFcfa;
    const pctPaid =
      totalFactureAmount > 0 ? Math.round((stats.totalCollectedFcfa / totalFactureAmount) * 100) : 0;
    return {
      title: 'Taux d’encaissement FCFA',
      centerValue: `${pctPaid}%`,
      centerLabel: 'Encaissé',
      targetTab: (canSeeCaisse ? 'caisse' : 'documents') as DashboardTargetTab,
      actionLabel: canSeeCaisse ? 'Ouvrir la caisse' : 'Voir factures',
      slices: [
        { label: 'Encaissé', value: stats.totalCollectedFcfa, color: '#10B981' },
        { label: 'Reste dû', value: stats.totalBalanceDueFcfa, color: '#F59E0B' },
      ],
      footnote: stats.openCashSession
        ? `Caisse ${stats.openCashSession.sessionCode} ouverte · ${stats.validReceiptsCount} reçu(s)`
        : `Encaissé : ${formatFcfa(stats.totalCollectedFcfa)}`,
    };
  }, [
    canSeeHosp,
    canSeePharmacy,
    canSeeLabs,
    canSeeCaisse,
    stats,
    pharmacyItemsList.length,
    labExamsList,
  ]);

  return (
    <div className="space-y-5">
      {/* En-tête + Barre de recherche globale + Alertes réelles */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B2239] truncate">
              Tableau de bord · {clinic?.name || 'Centre de Santé'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{formatDateFr(todayIso)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-teal-800">{ROLE_LABELS[effectiveRole]}</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500">{userAccount?.displayName || 'Opérateur'}</span>
              {isDirectorGeneral && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-violet-800 font-medium">
                    Vue globale en lecture seule
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto relative">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setCreateStaffOpen(true)}
                className="min-h-[42px] px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-xs"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>Créer les accès</span>
              </button>
            )}
            {canCreateClinic && (
              <button
                type="button"
                onClick={() => setCreateClinicOpen(true)}
                className="min-h-[42px] px-3.5 py-2 bg-[#0B2239] hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-xs"
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>Créer un établissement</span>
              </button>
            )}
            <div className="relative flex-1 min-w-[220px] lg:min-w-[320px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher patient, médecin ou rendez-vous…"
                aria-label="Rechercher patient, médecin ou rendez-vous"
                className="w-full min-h-[42px] pl-9 pr-8 py-2 text-sm bg-[#F8FAFB] border border-[#DDE7EA] rounded-lg text-[#0B2239] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {/* Résultats de recherche instantanés */}
              {searchResults && (
                <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-white border border-[#DDE7EA] rounded-xl shadow-lg p-3 space-y-2.5 max-h-80 overflow-y-auto">
                  {searchResults.total === 0 ? (
                    <p className="text-xs text-slate-500 py-2 text-center">
                      Aucun résultat pour « {searchQuery} ».
                    </p>
                  ) : (
                    <>
                      {searchResults.patients.length > 0 && canSeePatients && (
                        <div>
                          <p className="text-[11px] font-semibold text-slate-400 px-2 mb-1">
                            Patients
                          </p>
                          {searchResults.patients.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                if (onSelectPatient) {
                                  onSelectPatient(p);
                                } else {
                                  onNavigate('patients');
                                }
                              }}
                              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#F3F7F8] text-left flex items-center justify-between gap-2 text-xs cursor-pointer"
                            >
                              <span className="font-semibold text-[#0B2239] truncate">
                                {p.fullName}
                              </span>
                              <span className="font-mono text-slate-500 shrink-0">
                                {p.patientCode}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.doctors.length > 0 && canSeeDoctors && (
                        <div>
                          <p className="text-[11px] font-semibold text-slate-400 px-2 mb-1">
                            Médecins
                          </p>
                          {searchResults.doctors.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                onNavigate('medecins');
                              }}
                              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#F3F7F8] text-left flex items-center justify-between gap-2 text-xs cursor-pointer"
                            >
                              <span className="font-semibold text-[#0B2239] truncate">
                                {d.fullName}
                              </span>
                              <span className="text-teal-800 shrink-0">{d.specialty}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.appointments.length > 0 && canSeeAppointments && (
                        <div>
                          <p className="text-[11px] font-semibold text-slate-400 px-2 mb-1">
                            Rendez-vous
                          </p>
                          {searchResults.appointments.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                onNavigate('rendez_vous');
                              }}
                              className="w-full px-2.5 py-2 rounded-lg hover:bg-[#F3F7F8] text-left flex items-center justify-between gap-2 text-xs cursor-pointer"
                            >
                              <span className="font-semibold text-[#0B2239] truncate">
                                {a.patientName} · {a.doctorName}
                              </span>
                              <span className="font-mono text-slate-500 shrink-0">
                                {formatDateFr(a.appointmentDate)} {a.appointmentTime}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Bouton Alertes opérationnelles */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setAlertsOpen((v) => !v)}
                aria-label="Afficher les alertes du centre"
                aria-expanded={alertsOpen}
                className="min-h-[42px] min-w-[42px] px-3 bg-[#F8FAFB] hover:bg-slate-100 border border-[#DDE7EA] rounded-lg flex items-center justify-center gap-1.5 text-[#0B2239] cursor-pointer relative"
              >
                <Bell className="w-4 h-4 text-slate-700" />
                {activeAlerts.length > 0 && (
                  <span className="font-mono tabular-nums text-xs font-bold text-red-700">
                    {activeAlerts.length}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-72 sm:w-80 bg-white border border-[#DDE7EA] rounded-xl shadow-lg p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-[#0B2239]">Alertes opérationnelles</p>
                    <button
                      type="button"
                      onClick={() => setAlertsOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Fermer les alertes"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {activeAlerts.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      Aucune alerte urgente en attente pour votre service.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeAlerts.map((alert) => (
                        <button
                          key={alert.id}
                          type="button"
                          onClick={() => {
                            setAlertsOpen(false);
                            onNavigate(alert.targetTab);
                          }}
                          className="w-full p-2.5 rounded-lg border border-[#DDE7EA] hover:bg-[#F3F7F8] text-left flex items-start gap-2.5 cursor-pointer"
                        >
                          <AlertTriangle
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              alert.severity === 'critical'
                                ? 'text-red-600'
                                : alert.severity === 'warning'
                                  ? 'text-amber-600'
                                  : 'text-sky-600'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0B2239]">{alert.title}</p>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {alert.detail}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {createdClinicNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
            <span>
              Nouvel établissement <strong>{createdClinicNotice}</strong> créé et activé avec
              son espace isolé. Vous pouvez maintenant cliquer sur « Créer les accès » pour
              ajouter votre personnel.
            </span>
            <button
              type="button"
              onClick={() => setCreatedClinicNotice(null)}
              className="text-emerald-800 hover:text-emerald-950 font-semibold cursor-pointer shrink-0"
            >
              OK
            </button>
          </div>
        )}

        {createdStaffNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-3">
            <span>{createdStaffNotice}</span>
            <div className="flex items-center gap-3 shrink-0">
              {allowedTabs.includes('roles') && (
                <button
                  type="button"
                  onClick={() => onNavigate('roles')}
                  className="text-teal-900 hover:underline font-semibold cursor-pointer"
                >
                  Voir Utilisateurs &amp; Rôles
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreatedStaffNotice(null)}
                className="text-emerald-800 hover:text-emerald-950 font-semibold cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Ligne 1 : 4 KPI principales (style épuré avec icônes colorées et valeurs tabulaires) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1 : Patients */}
        <button
          type="button"
          disabled={!canSeePatients}
          onClick={() => canSeePatients && onNavigate('patients')}
          className={`bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 text-left transition-colors ${
            canSeePatients ? 'hover:border-indigo-300 cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-500 truncate">Patients enregistrés</p>
              <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                <span className="text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
                  {loading ? '—' : patients.length.toLocaleString('fr-FR')}
                </span>
                {!loading && stats.recentPatientsCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 font-mono tabular-nums">
                    <TrendingUp className="w-3 h-3" />+{stats.recentPatientsCount} (7 j)
                  </span>
                )}
              </div>
            </div>
          </div>
        </button>

        {/* KPI 2 : Rendez-vous du jour (ou Examens Labo / Factures selon service) */}
        {canSeeAppointments ? (
          <button
            type="button"
            onClick={() => onNavigate('rendez_vous')}
            className="bg-white border border-[#DDE7EA] hover:border-rose-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Rendez-vous du jour</p>
                <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
                    {loading ? '—' : stats.activeTodayAppointments.length}
                  </span>
                  <span className="text-xs font-medium text-teal-800">
                    {stats.waitingRoom} en salle
                  </span>
                </div>
              </div>
            </div>
          </button>
        ) : canSeeLabs ? (
          <button
            type="button"
            onClick={() => onNavigate('laboratoire')}
            className="bg-white border border-[#DDE7EA] hover:border-teal-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <FlaskConical className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Examens labo en cours</p>
                <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
                    {loading ? '—' : stats.pendingLabs.length}
                  </span>
                  <span className="text-xs text-slate-500">sur {labExamsList.length}</span>
                </div>
              </div>
            </div>
          </button>
        ) : (
          <button
            type="button"
            disabled={!canSeePharmacy}
            onClick={() => canSeePharmacy && onNavigate('pharmacie')}
            className="bg-white border border-[#DDE7EA] hover:border-amber-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <Pill className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Alertes stock</p>
                <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                  <span className="text-2xl font-bold font-mono tabular-nums text-amber-800">
                    {loading ? '—' : stats.lowStockItems.length}
                  </span>
                  <span className="text-xs text-slate-500">
                    sur {pharmacyItemsList.length} réf.
                  </span>
                </div>
              </div>
            </div>
          </button>
        )}

        {/* KPI 3 : Médecins actifs (ou Références pharmacie si pharmacien sans accès médecins) */}
        {canSeeDoctors ? (
          <button
            type="button"
            onClick={() => onNavigate('medecins')}
            className="bg-white border border-[#DDE7EA] hover:border-sky-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Médecins disponibles</p>
                <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
                    {loading ? '—' : stats.availableDoctors}
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    / {doctors.length} au total
                  </span>
                </div>
              </div>
            </div>
          </button>
        ) : (
          <button
            type="button"
            disabled={!canSeePharmacy}
            onClick={() => canSeePharmacy && onNavigate('pharmacie')}
            className="bg-white border border-[#DDE7EA] hover:border-sky-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                <Pill className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Produits en stock</p>
                <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
                    {loading ? '—' : pharmacyItemsList.length}
                  </span>
                  <span className="text-xs text-emerald-700 font-medium">
                    {stats.healthyStockItems.length} OK
                  </span>
                </div>
              </div>
            </div>
          </button>
        )}

        {/* KPI 4 : Lits disponibles (ou Recettes FCFA / Examens labo selon service) */}
        {canSeeHosp ? (
          <button
            type="button"
            onClick={() => onNavigate('hospitalisation')}
            className="bg-white border border-[#DDE7EA] hover:border-emerald-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
                <BedDouble className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Lits disponibles</p>
                <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-emerald-700">
                    {loading ? '—' : stats.availableBeds}
                  </span>
                  <span className="text-base font-semibold text-slate-500">
                    /{stats.nominalCapacity}
                  </span>
                </div>
              </div>
            </div>
          </button>
        ) : canSeeBilling ? (
          <button
            type="button"
            onClick={() => onNavigate(canSeeCaisse ? 'caisse' : 'documents')}
            className="bg-white border border-[#DDE7EA] hover:border-emerald-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <ReceiptText className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">Recettes encaissées</p>
                <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-emerald-800 truncate">
                  {loading ? '—' : formatFcfa(stats.totalCollectedFcfa)}
                </p>
              </div>
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              canSeeLabs ? onNavigate('laboratoire') : canSeePharmacy && onNavigate('pharmacie')
            }
            className="bg-white border border-[#DDE7EA] hover:border-teal-300 rounded-xl p-4 sm:p-5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500 truncate">
                  {canSeeLabs ? 'Examens validés' : 'Ruptures de stock'}
                </p>
                <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B2239]">
                  {loading
                    ? '—'
                    : canSeeLabs
                      ? labExamsList.filter((e) => e.status === 'valide').length
                      : stats.outOfStockItems.length}
                </p>
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Ligne 2 : Occupation des lits (Donut) + Patients par spécialité (Barres horizontales) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Donut Occupation des lits */}
        <div className="lg:col-span-5 bg-white border border-[#DDE7EA] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B2239]">{leftDonut.title}</h2>
            {allowedTabs.includes(leftDonut.targetTab) && (
              <button
                type="button"
                onClick={() => onNavigate(leftDonut.targetTab)}
                className="text-xs font-medium text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{leftDonut.actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6 py-1">
            <MultiDonutChart
              slices={leftDonut.slices}
              centerValue={leftDonut.centerValue}
              centerLabel={leftDonut.centerLabel}
            />

            <div className="flex-1 w-full space-y-2.5">
              {leftDonut.slices.map((slice) => (
                <div key={slice.label} className="flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span className="text-slate-600 truncate">{slice.label}</span>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-[#0B2239]">
                    {canSeeHosp || canSeePharmacy || canSeeLabs
                      ? slice.value.toLocaleString('fr-FR')
                      : formatFcfa(slice.value)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            {leftDonut.footnote}
          </p>
        </div>

        {/* Barres horizontales : Patients par spécialité */}
        <div className="lg:col-span-7 bg-white border border-[#DDE7EA] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B2239]">{departmentBreakdown.title}</h2>
            <span className="text-xs text-slate-500">
              {departmentBreakdown.items.length} pôle(s)
            </span>
          </div>

          {loading ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-5 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : departmentBreakdown.items.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-xs text-slate-500">
                Ajoutez des patients et médecins pour afficher la répartition par spécialité.
              </p>
              {canSeePatients && (
                <button
                  type="button"
                  onClick={() => onNavigate('patients')}
                  className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  Ouvrir les dossiers patients
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3.5 py-1">
              {departmentBreakdown.items.map((dept, idx) => {
                const widthPct = Math.max(8, Math.round((dept.value / maxDeptCount) * 100));
                const barColor = DEPARTMENT_COLORS[idx % DEPARTMENT_COLORS.length];
                return (
                  <div
                    key={dept.label}
                    className="grid grid-cols-12 items-center gap-3 text-xs"
                  >
                    <span
                      className="col-span-5 sm:col-span-4 font-medium text-slate-700 truncate"
                      title={dept.label}
                    >
                      {dept.label}
                    </span>
                    <div className="col-span-5 sm:col-span-6 h-3.5 bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className="h-full rounded-sm transition-all duration-300"
                        style={{ width: `${widthPct}%`, backgroundColor: barColor }}
                      />
                    </div>
                    <span className="col-span-2 text-right font-mono tabular-nums font-bold text-[#0B2239]">
                      {dept.value.toLocaleString('fr-FR')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Ligne 3 : Évolution des passages (7 jours) + Statut des rendez-vous (Donut) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Graphique courbe 7 derniers jours */}
        <div className="lg:col-span-7 bg-white border border-[#DDE7EA] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0B2239]">
                Évolution de l’activité (7 derniers jours)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {hoveredTrendIdx !== null
                  ? `${weeklyTrend[hoveredTrendIdx].fullDate} : ${weeklyTrend[hoveredTrendIdx].count} passage(s)`
                  : `Total sur la semaine : ${weeklyTrendTotal} mouvement(s) enregistré(s)`}
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-indigo-700">
              {weeklyTrendTotal} / 7 j
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${trendChart.width} ${trendChart.height}`}
              className="w-full min-w-[320px] h-44"
              role="img"
              aria-label="Courbe d'évolution de l'activité sur les 7 derniers jours"
            >
              <defs>
                <linearGradient id="patientTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6366F1" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#6366F1" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {trendChart.yTicks.map((tick) => {
                const y =
                  trendChart.padTop +
                  trendChart.plotH -
                  (tick / trendChart.yMax) * trendChart.plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={trendChart.padLeft}
                      x2={trendChart.width - 18}
                      y1={y}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={trendChart.padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {trendChart.areaPath && (
                <path d={trendChart.areaPath} fill="url(#patientTrendFill)" />
              )}
              {trendChart.linePath && (
                <path
                  d={trendChart.linePath}
                  fill="none"
                  stroke="#4F46E5"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {trendChart.points.map((pt, idx) => {
                const active = hoveredTrendIdx === idx;
                return (
                  <g
                    key={pt.iso}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredTrendIdx(idx)}
                    onMouseLeave={() => setHoveredTrendIdx(null)}
                    onClick={() => setHoveredTrendIdx(active ? null : idx)}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={active ? 6 : 4}
                      fill="#FFFFFF"
                      stroke="#4F46E5"
                      strokeWidth={active ? 3 : 2}
                    />
                    <text
                      x={pt.x}
                      y={trendChart.height - 6}
                      textAnchor="middle"
                      className={`text-[10px] font-medium ${
                        active ? 'fill-[#0B2239] font-bold' : 'fill-slate-500'
                      }`}
                    >
                      {pt.shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Donut Statut des rendez-vous */}
        <div className="lg:col-span-5 bg-white border border-[#DDE7EA] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B2239]">{statusBreakdown.title}</h2>
            {statusBreakdown.isAppointments && (
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setApptScope('today')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    apptScope === 'today'
                      ? 'bg-white text-[#0B2239] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Aujourd’hui
                </button>
                <button
                  type="button"
                  onClick={() => setApptScope('all')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    apptScope === 'all'
                      ? 'bg-white text-[#0B2239] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tous
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6 py-1">
            <MultiDonutChart
              slices={statusBreakdown.slices}
              centerValue={String(statusBreakdown.total)}
              centerLabel={statusBreakdown.centerLabel}
            />

            <div className="flex-1 w-full space-y-2">
              {statusBreakdown.slices.map((slice) => (
                <div key={slice.label} className="flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span className="text-slate-600 truncate">{slice.label}</span>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-[#0B2239]">
                    {slice.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Ligne 4 : Rendez-vous du jour (8 cols) + Actions rapides 2x2 (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Tableau / Liste Rendez-vous ou File d'activité du service */}
        <div className="lg:col-span-8 bg-white border border-[#DDE7EA] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#DDE7EA] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0B2239]">
                {canSeeAppointments
                  ? apptScope === 'today' && stats.todayAppointments.length > 0
                    ? 'Rendez-vous du jour'
                    : 'Rendez-vous récents'
                  : canSeeLabs
                    ? 'Demandes de laboratoire récentes'
                    : canSeePharmacy
                      ? 'Produits sous surveillance stock'
                      : 'Disponibilité des médecins'}
              </h2>
            </div>

            <button
              type="button"
              onClick={() =>
                onNavigate(
                  canSeeAppointments
                    ? 'rendez_vous'
                    : canSeeLabs
                      ? 'laboratoire'
                      : canSeePharmacy
                        ? 'pharmacie'
                        : 'medecins',
                )
              }
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Voir tout</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-5 space-y-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : canSeeAppointments ? (
            displayedAppointments.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <CalendarClock className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-xs font-medium text-slate-600">
                  {searchQuery
                    ? 'Aucun rendez-vous ne correspond à votre recherche.'
                    : 'Aucun rendez-vous programmé pour le moment.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('rendez_vous')}
                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  {isDirectorGeneral ? 'Voir les rendez-vous' : 'Planifier un rendez-vous'}
                </button>
              </div>
            ) : (
              <>
                {/* Vue Mobile */}
                <div className="md:hidden divide-y divide-slate-100">
                  {displayedAppointments.map((a) => {
                    const st = getAppointmentStatusMeta(a.status);
                    const StatusIcon = st.icon;
                    return (
                      <div key={a.id} className="p-4 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-bold text-[#0B2239] truncate">
                            {a.patientName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {a.doctorName} · {APPOINTMENT_TYPE_LABELS[a.visitType]}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono tabular-nums text-xs font-semibold text-[#0B2239]">
                            {a.appointmentTime}
                          </p>
                          <p
                            className={`text-[11px] font-semibold inline-flex items-center gap-1 mt-0.5 ${st.textClass}`}
                          >
                            <StatusIcon className="w-3 h-3" />
                            <span>{st.label}</span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tableau Desktop */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F9FCFC] border-b border-[#DDE7EA] text-slate-500">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Patient</th>
                        <th className="py-2.5 px-4 font-semibold">Médecin</th>
                        <th className="py-2.5 px-4 font-semibold">Type &amp; Motif</th>
                        <th className="py-2.5 px-4 font-semibold">Heure</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedAppointments.map((a) => {
                        const st = getAppointmentStatusMeta(a.status);
                        const StatusIcon = st.icon;
                        const initials = a.patientName
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((part) => part[0]?.toUpperCase() ?? '')
                          .join('');
                        const matchedPatient = patients.find((p) => p.id === a.patientId);

                        return (
                          <tr key={a.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4">
                              <button
                                type="button"
                                onClick={() => {
                                  if (matchedPatient && onSelectPatient && canSeePatients) {
                                    onSelectPatient(matchedPatient);
                                  } else {
                                    onNavigate('rendez_vous');
                                  }
                                }}
                                className="flex items-center gap-2.5 text-left group cursor-pointer"
                              >
                                <span className="w-7 h-7 rounded-full bg-slate-100 text-[#0B2239] font-semibold text-[11px] flex items-center justify-center shrink-0">
                                  {initials || 'PT'}
                                </span>
                                <span className="font-semibold text-[#0B2239] group-hover:text-teal-700 truncate max-w-[160px]">
                                  {a.patientName}
                                </span>
                              </button>
                            </td>
                            <td className="py-2.5 px-4 text-slate-700 truncate max-w-[150px]">
                              {a.doctorName}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 truncate max-w-[170px]">
                              {a.reason || APPOINTMENT_TYPE_LABELS[a.visitType]}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-[#0B2239] whitespace-nowrap">
                              {a.appointmentDate !== todayIso && (
                                <span className="text-slate-400 mr-1.5">
                                  {formatDateFr(a.appointmentDate)}
                                </span>
                              )}
                              <span className="font-semibold">{a.appointmentTime}</span>
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex items-center justify-end gap-1 font-semibold ${st.textClass}`}
                              >
                                <StatusIcon className="w-3.5 h-3.5" />
                                <span>{st.label}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          ) : canSeeLabs ? (
            labExamsList.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Aucun examen de laboratoire enregistré.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {labExamsList.slice(0, 6).map((exam) => (
                  <div
                    key={exam.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B2239] truncate">
                        {exam.examName} · {exam.patientName}
                      </p>
                      <p className="text-slate-500 truncate mt-0.5">
                        {exam.examCode} · {exam.doctorName}
                      </p>
                    </div>
                    <span className="font-semibold text-teal-800 shrink-0">
                      {LAB_STATUS_LABELS[exam.status]}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : canSeePharmacy ? (
            stats.lowStockItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tous les produits en pharmacie dépassent le seuil minimal.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {stats.lowStockItems.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B2239] truncate">{item.name}</p>
                      <p className="text-slate-500 truncate mt-0.5">
                        Seuil min : {item.minThreshold} {item.unit}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-red-700 shrink-0">
                      Reste {item.stockQuantity}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="divide-y divide-slate-100">
              {doctors.slice(0, 6).map((d) => (
                <div
                  key={d.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B2239] truncate">{d.fullName}</p>
                    <p className="text-slate-500 truncate mt-0.5">{d.specialty}</p>
                  </div>
                  <span className="font-medium text-teal-800 shrink-0">
                    {d.availability === 'disponible'
                      ? 'Disponible'
                      : d.availability === 'en_consultation'
                        ? 'En consultation'
                        : 'Absent'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Actions rapides (grille 2x2) */}
        <div className="lg:col-span-4 bg-white border border-[#DDE7EA] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0B2239]">Actions rapides</h2>
            <span className="text-[11px] text-slate-500">
              {allowedTabs.length} service(s)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 flex-1">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.tab}
                  type="button"
                  onClick={() => onNavigate(action.tab)}
                  className={`min-h-[96px] p-3.5 rounded-xl border transition-colors flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer ${action.cardClass}`}
                >
                  <Icon className={`w-6 h-6 ${action.iconClass}`} />
                  <span className="text-xs font-bold leading-tight">{action.label}</span>
                  <span className="text-[11px] opacity-75 leading-tight truncate max-w-full">
                    {action.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {canCreateClinic && (
        <CreateClinicModal
          open={createClinicOpen}
          onClose={() => setCreateClinicOpen(false)}
          onCreated={(name) => setCreatedClinicNotice(name)}
        />
      )}
      {isAdmin && (
        <CreateStaffAccountModal
          open={createStaffOpen}
          doctors={doctors}
          onClose={() => setCreateStaffOpen(false)}
          onCreated={(summary: CreatedStaffAccountSummary) =>
            setCreatedStaffNotice(
              summary.verificationSent
                ? `Accès créés pour ${summary.fullName} (${summary.email}) · rôle « ${ROLE_LABELS[summary.role]} ». E-mail de confirmation envoyé.`
                : `Accès créés pour ${summary.fullName} (${summary.email}) · rôle « ${ROLE_LABELS[summary.role]} ».`,
            )
          }
        />
      )}
    </div>
  );
}
