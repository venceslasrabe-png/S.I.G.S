import { Timestamp } from 'firebase/firestore';
import {
  DEVIS_STATUS_LABELS,
  Devis,
  Facture,
  GateEntry,
  MedicalConsultation,
  MedicalOperation,
  OPERATION_STAGE_LABELS,
  OPERATION_STATUS_LABELS,
  Ordonnance,
  PAYMENT_STATUS_LABELS,
  Patient,
  VISITOR_TYPE_LABELS,
} from '../types/clinic';
import {
  formatDateFr,
  formatDurationMinutes,
  formatFcfa,
  formatTimestampTime,
} from './formatters';

export type ParcoursCategory =
  | 'entree_sortie'
  | 'operation'
  | 'consultation'
  | 'ordonnance'
  | 'facturation';

export type ParcoursTone = 'emerald' | 'sky' | 'teal' | 'amber' | 'red' | 'slate';

export interface ParcoursEvent {
  id: string;
  sortKey: number;
  dateLabel: string;
  timeLabel: string;
  category: ParcoursCategory;
  stageLabel: string;
  title: string;
  actorLabel: string;
  details: string;
  outcomeOrAmount: string;
  statusText: string;
  statusTone: ParcoursTone;
  sourceOperation?: MedicalOperation;
  sourceOrdonnance?: Ordonnance;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizePhone(value: string): string {
  return value.replace(/\D/g, '');
}

function dateAndTimeToMs(dateStr: string, timeStr = '09:00', fallbackTs?: Timestamp | null): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = /^\d{2}:\d{2}$/.test(timeStr)
      ? timeStr.split(':').map(Number)
      : [9, 0];
    return new Date(y, m - 1, d, hh, mm, 0).getTime();
  }
  if (fallbackTs) return fallbackTs.toMillis();
  return 0;
}

function formatTsDateFr(ts: Timestamp | null): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function matchPatientGateEntries(patient: Patient, gateEntries: GateEntry[]): GateEntry[] {
  const targetName = normalizeName(patient.fullName);
  const targetPhone = normalizePhone(patient.phone);

  return gateEntries
    .filter((entry) => {
      const entryName = normalizeName(entry.visitorName);
      if (entryName && entryName === targetName) return true;
      if (targetPhone.length >= 8) {
        const entryPhone = normalizePhone(entry.phone);
        if (entryPhone.length >= 8 && entryPhone === targetPhone) return true;
      }
      return false;
    })
    .sort((a, b) => (b.entryAt?.toMillis() ?? 0) - (a.entryAt?.toMillis() ?? 0));
}

export function buildPatientParcours(params: {
  patient: Patient;
  gateEntries: GateEntry[];
  operations: MedicalOperation[];
  consultations: MedicalConsultation[];
  ordonnances: Ordonnance[];
  devis: Devis[];
  factures: Facture[];
}): {
  events: ParcoursEvent[];
  matchedGateEntries: GateEntry[];
  latestGateEntry: GateEntry | null;
  latestDischargeOp: MedicalOperation | null;
} {
  const { patient, gateEntries, operations, consultations, ordonnances, devis, factures } = params;

  const matchedGateEntries = matchPatientGateEntries(patient, gateEntries);
  const patientOps = operations.filter((op) => op.patientId === patient.id);
  const patientConsults = consultations.filter((c) => c.patientId === patient.id);
  const patientOrdos = ordonnances.filter((o) => o.patientId === patient.id);
  const patientDevis = devis.filter((d) => d.patientId === patient.id);
  const patientFactures = factures.filter((f) => f.patientId === patient.id);

  const events: ParcoursEvent[] = [];

  // 1. Passages guérite : Entrée & Sortie
  matchedGateEntries.forEach((g) => {
    const entryMs = g.entryAt?.toMillis() ?? g.createdAt?.toMillis() ?? 0;
    events.push({
      id: `gate-in-${g.id}`,
      sortKey: entryMs,
      dateLabel: formatTsDateFr(g.entryAt),
      timeLabel: formatTimestampTime(g.entryAt),
      category: 'entree_sortie',
      stageLabel: 'Entrée guérite',
      title: `Arrivée enregistrée · ${g.destination}`,
      actorLabel: `Guérite (${g.recordedByName})`,
      details: [
        VISITOR_TYPE_LABELS[g.visitorType],
        g.badgeNumber ? `Badge ${g.badgeNumber}` : '',
        g.idNumber ? `Pièce ${g.idNumber}` : '',
        g.notes || '',
      ]
        .filter(Boolean)
        .join(' · '),
      outcomeOrAmount: g.status === 'present' ? 'Présent dans l’enceinte' : 'Passage clôturé',
      statusText: g.status === 'present' ? 'Présent' : 'Entrée validée',
      statusTone: g.status === 'present' ? 'emerald' : 'sky',
    });

    if (g.status === 'sorti' && g.exitAt) {
      events.push({
        id: `gate-out-${g.id}`,
        sortKey: g.exitAt.toMillis(),
        dateLabel: formatTsDateFr(g.exitAt),
        timeLabel: formatTimestampTime(g.exitAt),
        category: 'entree_sortie',
        stageLabel: 'Sortie guérite',
        title: `Sortie de l’établissement`,
        actorLabel: 'Contrôle guérite',
        details: g.badgeNumber
          ? `Restitution badge ${g.badgeNumber} · Destination initiale : ${g.destination}`
          : `Destination initiale : ${g.destination}`,
        outcomeOrAmount: `Durée totale : ${formatDurationMinutes(g.durationMinutes)}`,
        statusText: 'Sorti',
        statusTone: 'slate',
      });
    }
  });

  // 2. Opérations cliniques structurées (Triage, Examens, Soins, Interventions, Sortie médicale)
  patientOps.forEach((op) => {
    const toneMap: Record<MedicalOperation['status'], ParcoursTone> = {
      planifie: 'amber',
      en_cours: 'sky',
      termine: op.stage === 'sortie' ? 'emerald' : 'teal',
      annule: 'red',
    };
    events.push({
      id: `op-${op.id}`,
      sortKey: dateAndTimeToMs(op.operationDate, op.operationTime, op.createdAt),
      dateLabel: formatDateFr(op.operationDate),
      timeLabel: op.operationTime || '—',
      category: op.stage === 'sortie' ? 'entree_sortie' : 'operation',
      stageLabel: OPERATION_STAGE_LABELS[op.stage],
      title: op.title,
      actorLabel: op.serviceUnit ? `${op.performerName} · ${op.serviceUnit}` : op.performerName,
      details: op.details || 'Aucune observation complémentaire.',
      outcomeOrAmount: op.outcome || '',
      statusText: OPERATION_STATUS_LABELS[op.status],
      statusTone: toneMap[op.status],
      sourceOperation: op,
    });
  });

  // 3. Consultations médicales & Constantes
  patientConsults.forEach((c) => {
    const vitalsSummary = `T° ${c.vitals.temperatureC} °C · TA ${c.vitals.bloodPressure || '—'} · FC ${c.vitals.heartRateBpm} bpm · SpO2 ${c.vitals.spo2Percent} %`;
    const detailsParts = [
      vitalsSummary,
      c.diagnosis ? `Diagnostic : ${c.diagnosis}` : '',
      c.examsRequested ? `Examens : ${c.examsRequested}` : '',
      c.treatmentPlan ? `Conduite : ${c.treatmentPlan}` : '',
    ].filter(Boolean);

    events.push({
      id: `consult-${c.id}`,
      sortKey: dateAndTimeToMs(c.consultationDate, '09:30', c.createdAt),
      dateLabel: formatDateFr(c.consultationDate),
      timeLabel: c.createdAt ? formatTimestampTime(c.createdAt) : '09:30',
      category: 'consultation',
      stageLabel: 'Consultation médicale',
      title: c.chiefComplaint,
      actorLabel: c.doctorName,
      details: detailsParts.join(' · '),
      outcomeOrAmount: c.nextAppointmentDate
        ? `Prochain RDV : ${formatDateFr(c.nextAppointmentDate)}`
        : '',
      statusText: 'Réalisée',
      statusTone: 'sky',
    });
  });

  // 4. Ordonnances médicales
  patientOrdos.forEach((o) => {
    const medsSummary = o.medications
      .map((m) => `${m.drugName} (${m.dosage})`)
      .join(', ');
    events.push({
      id: `ordo-${o.id}`,
      sortKey: dateAndTimeToMs(o.prescribedDate, '10:15', o.createdAt),
      dateLabel: formatDateFr(o.prescribedDate),
      timeLabel: o.createdAt ? formatTimestampTime(o.createdAt) : '10:15',
      category: 'ordonnance',
      stageLabel: 'Ordonnance médicale',
      title: `${o.prescriptionNumber} · ${o.medications.length} médicament(s)`,
      actorLabel: o.doctorName,
      details: medsSummary || 'Prescription enregistrée',
      outcomeOrAmount: o.recommendations || '',
      statusText: 'Prescrite',
      statusTone: 'teal',
      sourceOrdonnance: o,
    });
  });

  // 5. Devis & Factures (Prestations estimées et encaissées en FCFA)
  patientDevis.forEach((d) => {
    const labels = d.items.map((i) => `${i.label} (x${i.quantity})`).join(', ');
    const createdDateStr = d.createdAt
      ? d.createdAt.toDate().toISOString().slice(0, 10)
      : d.validUntil;
    events.push({
      id: `devis-${d.id}`,
      sortKey: d.createdAt?.toMillis() ?? dateAndTimeToMs(createdDateStr, '09:45'),
      dateLabel: d.createdAt ? formatTsDateFr(d.createdAt) : formatDateFr(d.validUntil),
      timeLabel: d.createdAt ? formatTimestampTime(d.createdAt) : '09:45',
      category: 'facturation',
      stageLabel: 'Devis estimatif',
      title: `${d.quoteNumber} · ${d.items.length} prestation(s)`,
      actorLabel: `Accueil / Caisse (${d.createdByName})`,
      details: labels,
      outcomeOrAmount: `Brut : ${formatFcfa(d.subtotalFcfa)} · À charge : ${formatFcfa(d.patientShareFcfa)}`,
      statusText: DEVIS_STATUS_LABELS[d.status],
      statusTone: 'amber',
    });
  });

  patientFactures.forEach((f) => {
    const labels = f.items.map((i) => `${i.label} (x${i.quantity})`).join(', ');
    events.push({
      id: `facture-${f.id}`,
      sortKey: dateAndTimeToMs(f.issuedDate, '10:45', f.createdAt),
      dateLabel: formatDateFr(f.issuedDate),
      timeLabel: f.createdAt ? formatTimestampTime(f.createdAt) : '10:45',
      category: 'facturation',
      stageLabel: 'Facturation & Caisse',
      title: `${f.invoiceNumber} · ${f.items.length} acte(s) facturé(s)`,
      actorLabel: `Caisse (${f.createdByName})`,
      details: labels,
      outcomeOrAmount: `Total : ${formatFcfa(f.subtotalFcfa)} · Encaissé : ${formatFcfa(f.amountPaidFcfa)}`,
      statusText: PAYMENT_STATUS_LABELS[f.paymentStatus],
      statusTone: f.paymentStatus === 'payee' ? 'emerald' : f.paymentStatus === 'annulee' ? 'red' : 'amber',
    });
  });

  // Tri chronologique de l'entrée jusqu'à la sortie
  events.sort((a, b) => a.sortKey - b.sortKey);

  const latestDischargeOp =
    [...patientOps]
      .filter((op) => op.stage === 'sortie')
      .sort((a, b) =>
        `${b.operationDate}T${b.operationTime}`.localeCompare(`${a.operationDate}T${a.operationTime}`),
      )[0] ?? null;

  return {
    events,
    matchedGateEntries,
    latestGateEntry: matchedGateEntries[0] ?? null,
    latestDischargeOp,
  };
}
