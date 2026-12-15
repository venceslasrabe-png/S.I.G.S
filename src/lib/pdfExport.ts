import { jsPDF } from 'jspdf';
import { computeAge, formatDateFr, formatDurationMinutes, formatFcfa, formatTimestampDateTime } from './formatters';
import { buildPatientParcours } from './patientParcours';
import {
  BILLING_CATEGORY_LABELS,
  CASH_SESSION_STATUS_LABELS,
  CASH_SOURCE_TYPE_LABELS,
  CASH_TRANSACTION_TYPE_LABELS,
  CashSession,
  CashTransaction,
  Clinic,
  DEVIS_STATUS_LABELS,
  Devis,
  Doctor,
  Facture,
  GateEntry,
  HOSPITALIZATION_STATUS_LABELS,
  Hospitalization,
  LAB_CATEGORY_LABELS,
  LAB_INTERPRETATION_LABELS,
  LAB_STATUS_LABELS,
  LabExam,
  MedicalConsultation,
  MedicalOperation,
  Ordonnance,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  Patient,
  PatientMedical,
  VISITOR_TYPE_LABELS,
} from '../types/clinic';

export interface PdfClinicMeta {
  clinicName: string;
  clinicCity?: string;
  clinicLocation?: string;
  clinicPhone?: string;
  clinicEmail?: string;
  clinicBusinessRegNumber?: string;
  clinicLogoDataUrl?: string;
}

export function buildPdfClinicMeta(
  clinic: Clinic | null,
  fallbackName = 'Centre de Santé',
): PdfClinicMeta {
  return {
    clinicName: clinic?.name || fallbackName,
    clinicCity: clinic?.city || '',
    clinicLocation: clinic?.location || '',
    clinicPhone: clinic?.phone || '',
    clinicEmail: clinic?.email || '',
    clinicBusinessRegNumber: clinic?.businessRegNumber || '',
    clinicLogoDataUrl: clinic?.logoDataUrl || '',
  };
}

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;

export function safePdfText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u202f\u00a0]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[—–]/g, '-');
}

function pdfFcfa(amount: number): string {
  return safePdfText(formatFcfa(amount));
}

function pdfDate(dateStr: string): string {
  return safePdfText(formatDateFr(dateStr));
}

function todayFr(): string {
  return safePdfText(
    new Date().toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }),
  );
}

interface PdfContinuationMeta {
  meta: PdfClinicMeta;
  docTitle: string;
  docCode: string;
  accentRgb: [number, number, number];
}

const pdfContinuationRegistry = new WeakMap<jsPDF, PdfContinuationMeta>();

function drawLogoInBox(
  doc: jsPDF,
  meta: PdfClinicMeta,
  x: number,
  y: number,
  boxSize: number,
  accentRgb: [number, number, number],
  drawFrameOnCustomLogo = true,
): boolean {
  if (meta.clinicLogoDataUrl) {
    try {
      if (drawFrameOnCustomLogo) {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(x, y, boxSize, boxSize, Math.min(2, boxSize * 0.14), Math.min(2, boxSize * 0.14), 'F');
      }
      const props = doc.getImageProperties(meta.clinicLogoDataUrl);
      const imgFormat = meta.clinicLogoDataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
      const pad = drawFrameOnCustomLogo ? boxSize * 0.12 : 0;
      const innerMax = Math.max(1, boxSize - pad * 2);
      const aspect = props.width && props.height ? props.width / props.height : 1;
      const drawW = aspect >= 1 ? innerMax : innerMax * aspect;
      const drawH = aspect >= 1 ? innerMax / aspect : innerMax;
      const drawX = x + (boxSize - drawW) / 2;
      const drawY = y + (boxSize - drawH) / 2;

      doc.addImage(meta.clinicLogoDataUrl, imgFormat, drawX, drawY, drawW, drawH);
      return true;
    } catch {
      // fallback to medical cross below
    }
  }

  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.roundedRect(x, y, boxSize, boxSize, Math.min(2, boxSize * 0.15), Math.min(2, boxSize * 0.15), 'F');
  doc.setFillColor(255, 255, 255);
  const armThick = boxSize * 0.2;
  const armLong = boxSize * 0.62;
  doc.rect(x + (boxSize - armThick) / 2, y + (boxSize - armLong) / 2, armThick, armLong, 'F');
  doc.rect(x + (boxSize - armLong) / 2, y + (boxSize - armThick) / 2, armLong, armThick, 'F');
  return false;
}

function drawClinicHeader(
  doc: jsPDF,
  meta: PdfClinicMeta,
  docCategory: string,
  docTitle: string,
  docCode: string,
  accentRgb: [number, number, number] = [15, 118, 110],
): number {
  pdfContinuationRegistry.set(doc, { meta, docTitle, docCode, accentRgb });

  const hasContactLine = Boolean(meta.clinicPhone || meta.clinicEmail);
  const hasRegLine = Boolean(meta.clinicBusinessRegNumber);
  const headerH = hasContactLine && hasRegLine ? 38 : hasContactLine || hasRegLine ? 34 : 30;

  // Bande supérieure Bleu Nuit Chirurgical (#0B2239)
  doc.setFillColor(11, 34, 57);
  doc.rect(0, 0, PAGE_W, headerH, 'F');

  // Liseré couleur clinique (#0F766E ou couleur thématique)
  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.rect(0, headerH, PAGE_W, 2.2, 'F');

  // Logo personnalisé ou Croix médicale stylisée
  const logoSize = 18;
  const logoY = Math.max(5.5, (headerH - logoSize) / 2);
  drawLogoInBox(doc, meta, MARGIN, logoY, logoSize, accentRgb, true);

  const textX = MARGIN + logoSize + 4;

  // Établissement à gauche
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(safePdfText(meta.clinicName || 'Centre de Santé'), textX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(186, 230, 224);
  const placeParts = [
    meta.clinicLocation || '',
    meta.clinicCity ? `${meta.clinicCity}, République du Congo` : 'République du Congo',
  ].filter(Boolean);
  doc.text(safePdfText(`${placeParts.join(' · ')} · FCFA`), textX, 17);

  let nextY = 22;
  if (hasContactLine) {
    const contactParts = [
      meta.clinicPhone ? `Tél. : ${meta.clinicPhone}` : '',
      meta.clinicEmail ? `Mail : ${meta.clinicEmail}` : '',
    ].filter(Boolean);
    doc.setTextColor(226, 232, 240);
    doc.text(safePdfText(contactParts.join(' · ')), textX, nextY);
    nextY += 4.8;
  }

  if (hasRegLine) {
    doc.setTextColor(203, 213, 225);
    doc.text(safePdfText(`Registre entreprise : ${meta.clinicBusinessRegNumber}`), textX, nextY);
    nextY += 4.8;
  }

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(7.5);
  doc.text(safePdfText(`Édité le ${todayFr()}`), textX, nextY);

  // Type & numéro à droite
  doc.setTextColor(153, 246, 228);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(safePdfText(docCategory.toUpperCase()), PAGE_W - MARGIN, 11, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.text(safePdfText(docTitle), PAGE_W - MARGIN, 17.5, { align: 'right' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.text(safePdfText(docCode), PAGE_W - MARGIN, 23.5, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  return headerH + 9;
}

function drawContinuationHeader(doc: jsPDF, ctx: PdfContinuationMeta): number {
  doc.setFillColor(11, 34, 57);
  doc.rect(0, 0, PAGE_W, 14, 'F');
  doc.setFillColor(ctx.accentRgb[0], ctx.accentRgb[1], ctx.accentRgb[2]);
  doc.rect(0, 14, PAGE_W, 1.4, 'F');

  drawLogoInBox(doc, ctx.meta, MARGIN, 2.5, 9, ctx.accentRgb, true);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(safePdfText(ctx.meta.clinicName || 'Centre de Santé'), MARGIN + 12, 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(186, 230, 224);
  doc.text(
    safePdfText(`${ctx.docTitle} · ${ctx.docCode}`),
    PAGE_W - MARGIN,
    8.5,
    { align: 'right' },
  );

  doc.setTextColor(15, 23, 42);
  return 22;
}

function drawFooter(doc: jsPDF, meta: PdfClinicMeta, note: string) {
  const pageCount = doc.getNumberOfPages();
  const footerParts = [
    meta.clinicName || 'Centre de Santé',
    meta.clinicPhone ? `Tél. ${meta.clinicPhone}` : '',
    meta.clinicBusinessRegNumber ? `Reg. ${meta.clinicBusinessRegNumber}` : '',
    note,
  ].filter(Boolean);
  const ctx = pdfContinuationRegistry.get(doc);
  const accentRgb = ctx?.accentRgb ?? [15, 118, 110];

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(221, 231, 234);
    doc.line(MARGIN, PAGE_H - 16, PAGE_W - MARGIN, PAGE_H - 16);

    drawLogoInBox(doc, meta, MARGIN, PAGE_H - 14.2, 6, accentRgb, false);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safePdfText(footerParts.join(' · ')), MARGIN + 8.5, PAGE_H - 10);
    doc.text(`Page ${i} / ${pageCount}`, PAGE_W - MARGIN, PAGE_H - 10, { align: 'right' });
  }
}

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed <= PAGE_H - 24) return y;
  doc.addPage();
  const ctx = pdfContinuationRegistry.get(doc);
  if (ctx) {
    return drawContinuationHeader(doc, ctx);
  }
  return 18;
}

function drawSectionHeading(doc: jsPDF, y: number, title: string, accentRgb: [number, number, number] = [15, 118, 110]): number {
  y = ensureSpace(doc, y, 12);
  doc.setFillColor(243, 247, 248);
  doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.rect(MARGIN, y, 2, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(11, 34, 57);
  doc.text(safePdfText(title), MARGIN + 5, y + 4.8);
  doc.setTextColor(15, 23, 42);
  return y + 10;
}

function drawKeyValueRow(
  doc: jsPDF,
  y: number,
  leftLabel: string,
  leftValue: string,
  rightLabel?: string,
  rightValue?: string,
): number {
  y = ensureSpace(doc, y, 12);
  const colW = rightLabel ? CONTENT_W / 2 - 3 : CONTENT_W;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(safePdfText(leftLabel), MARGIN, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const leftLines = doc.splitTextToSize(safePdfText(leftValue || '—'), colW);
  doc.text(leftLines, MARGIN, y + 4.2);

  let rightLinesCount = 1;
  if (rightLabel) {
    const rx = MARGIN + CONTENT_W / 2 + 3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safePdfText(rightLabel), rx, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    const rLines = doc.splitTextToSize(safePdfText(rightValue || '—'), colW);
    rightLinesCount = rLines.length;
    doc.text(rLines, rx, y + 4.2);
  }

  const maxLines = Math.max(leftLines.length, rightLinesCount);
  return y + 5 + maxLines * 4.5;
}

function drawParagraphBox(doc: jsPDF, y: number, label: string, body: string, alertBox = false): number {
  const lines = doc.splitTextToSize(safePdfText(body || '—'), CONTENT_W - 8);
  const boxH = Math.max(14, 9 + lines.length * 4.4);
  y = ensureSpace(doc, y, boxH + 4);

  if (alertBox) {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(254, 202, 202);
  } else {
    doc.setFillColor(249, 252, 252);
    doc.setDrawColor(221, 231, 234);
  }
  doc.roundedRect(MARGIN, y, CONTENT_W, boxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(alertBox ? 185 : 71, alertBox ? 28 : 85, alertBox ? 28 : 105);
  doc.text(safePdfText(label), MARGIN + 4, y + 5);

  doc.setFont('helvetica', alertBox ? 'bold' : 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(alertBox ? 153 : 15, alertBox ? 27 : 23, alertBox ? 27 : 42);
  doc.text(lines, MARGIN + 4, y + 10);

  return y + boxH + 4;
}

function drawBillingTable(
  doc: jsPDF,
  startY: number,
  items: Devis['items'],
  subtotalFcfa: number,
  coverageRate: number,
  insuranceShareFcfa: number,
  patientShareFcfa: number,
  paidFcfa?: number,
  balanceDueFcfa?: number,
): number {
  let y = ensureSpace(doc, startY, 22);

  // En-tête du tableau
  doc.setFillColor(11, 34, 57);
  doc.rect(MARGIN, y, CONTENT_W, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('Désignation', MARGIN + 3, y + 5);
  doc.text('Catégorie', MARGIN + 88, y + 5);
  doc.text('Qté', MARGIN + 125, y + 5, { align: 'right' });
  doc.text('P.U. (FCFA)', MARGIN + 153, y + 5, { align: 'right' });
  doc.text('Total (FCFA)', PAGE_W - MARGIN - 3, y + 5, { align: 'right' });
  y += 7.5;

  items.forEach((item, index) => {
    const labelLines = doc.splitTextToSize(safePdfText(item.label), 80);
    const rowH = Math.max(7.5, labelLines.length * 4.2 + 3.5);
    y = ensureSpace(doc, y, rowH);

    if (index % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(MARGIN, y, CONTENT_W, rowH, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(MARGIN, y + rowH, PAGE_W - MARGIN, y + rowH);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(labelLines, MARGIN + 3, y + 4.8);
    doc.setTextColor(71, 85, 105);
    doc.text(safePdfText(BILLING_CATEGORY_LABELS[item.category]), MARGIN + 88, y + 4.8);

    doc.setFont('courier', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(String(item.quantity), MARGIN + 125, y + 4.8, { align: 'right' });
    doc.text(safePdfText(Math.round(item.unitPriceFcfa).toLocaleString('fr-FR')), MARGIN + 153, y + 4.8, {
      align: 'right',
    });
    doc.setFont('courier', 'bold');
    doc.text(safePdfText(Math.round(item.totalFcfa).toLocaleString('fr-FR')), PAGE_W - MARGIN - 3, y + 4.8, {
      align: 'right',
    });

    y += rowH;
  });

  // Bloc totaux
  const boxH = paidFcfa !== undefined ? 36 : 23;
  y = ensureSpace(doc, y + 4, boxH + 4);
  const sumW = 92;
  const sumX = PAGE_W - MARGIN - sumW;
  doc.setFillColor(249, 252, 252);
  doc.setDrawColor(221, 231, 234);
  doc.roundedRect(sumX, y, sumW, boxH, 1.5, 1.5, 'FD');

  let sy = y + 5.5;
  const line = (label: string, val: string, bold = false, rgb: [number, number, number] = [15, 23, 42]) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(safePdfText(label), sumX + 4, sy);
    doc.setFont('courier', 'bold');
    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
    doc.text(safePdfText(val), sumX + sumW - 4, sy, { align: 'right' });
    sy += 5.8;
  };

  line('Sous-total brut :', pdfFcfa(subtotalFcfa));
  line(`Part assurance (${coverageRate} %) :`, `- ${pdfFcfa(insuranceShareFcfa)}`, false, [4, 120, 87]);
  line('Part à charge patient :', pdfFcfa(patientShareFcfa), true, [11, 34, 57]);

  if (paidFcfa !== undefined && balanceDueFcfa !== undefined) {
    doc.setDrawColor(221, 231, 234);
    doc.line(sumX + 4, sy - 3, sumX + sumW - 4, sy - 3);
    sy += 1.5;
    line('Montant encaissé :', pdfFcfa(paidFcfa), false, [4, 120, 87]);
    line('Reste dû :', pdfFcfa(balanceDueFcfa), true, balanceDueFcfa > 0 ? [180, 83, 9] : [4, 120, 87]);
  }

  return y + boxH + 6;
}

// 1. PDF Dossier Patient (Administratif + Couverture FCFA, sans diagnostic)
export function downloadPatientDossierPdf(params: {
  meta: PdfClinicMeta;
  patient: Patient;
  doctor?: Doctor;
  actorName: string;
}): void {
  const { meta, patient, doctor, actorName } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Fiche Administrative',
    'Dossier Patient',
    patient.patientCode,
    [3, 105, 161], // Bleu Admissions
  );

  y = drawSectionHeading(doc, y, 'Identité et coordonnées', [3, 105, 161]);
  const age = computeAge(patient.dateOfBirth);
  const birthText = `${pdfDate(patient.dateOfBirth)}${age !== null ? ` (${age} ans)` : ''} · Sexe : ${patient.gender}`;
  y = drawKeyValueRow(doc, y, 'Nom complet', patient.fullName, 'Naissance & Sexe', birthText);
  y = drawKeyValueRow(doc, y, 'Téléphone', patient.phone || 'Non renseigné', 'Adresse', patient.address || 'Non renseignée');
  y = drawKeyValueRow(
    doc,
    y,
    'Personne à prévenir',
    patient.emergencyContactName || 'Non renseignée',
    "Téléphone d'urgence",
    patient.emergencyContactPhone || '—',
  );

  y += 2;
  y = drawSectionHeading(doc, y, 'Assurance & Prise en charge', [15, 118, 110]);
  y = drawKeyValueRow(
    doc,
    y,
    'Organisme / Mutuelle',
    patient.insuranceProvider || 'Aucune',
    'Numéro de police',
    patient.insurancePolicyNumber || '—',
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Taux de couverture',
    `${patient.coverageRate} %`,
    'Médecin traitant',
    doctor ? `${doctor.fullName} (${doctor.specialty})` : patient.primaryDoctorName,
  );

  if (doctor) {
    const fee = doctor.consultationFeeFcfa;
    const covered = Math.round((fee * patient.coverageRate) / 100);
    const due = Math.max(0, fee - covered);
    y = drawKeyValueRow(
      doc,
      y,
      'Tarif consultation médecin',
      pdfFcfa(fee),
      'Part assurance / Reste patient',
      `${pdfFcfa(covered)} / ${pdfFcfa(due)}`,
    );
  }

  y += 2;
  y = drawSectionHeading(doc, y, 'Allergies déclarées (sécurité soins)', [185, 28, 28]);
  y = drawParagraphBox(
    doc,
    y,
    'Allergies connues',
    patient.allergies.length > 0 ? patient.allergies.join(', ') : 'Aucune allergie connue déclarée',
    patient.allergies.length > 0,
  );

  y = ensureSpace(doc, y + 6, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    safePdfText(`Document administratif édité par ${actorName}. Aucun diagnostic confidentiel inclus.`),
    MARGIN,
    y,
  );

  drawFooter(doc, meta, 'Dossier administratif patient · République du Congo');
  doc.save(`dossier-patient-${safePdfText(patient.patientCode)}.pdf`);
}

// 2. PDF Dossier Médical Confidentiel Complet (Admin / Médecin / Infirmier uniquement)
export function downloadMedicalDossierPdf(params: {
  meta: PdfClinicMeta;
  patient: Patient;
  medical: PatientMedical | null;
  doctor?: Doctor;
  actorName: string;
  consultations?: MedicalConsultation[];
  operations?: MedicalOperation[];
  gateEntries?: GateEntry[];
  ordonnances?: Ordonnance[];
  devis?: Devis[];
  factures?: Facture[];
}): void {
  const {
    meta,
    patient,
    medical,
    doctor,
    actorName,
    consultations = [],
    operations = [],
    gateEntries = [],
    ordonnances = [],
    devis = [],
    factures = [],
  } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Secret Médical',
    'Dossier Médical Complet',
    patient.patientCode,
    [15, 118, 110],
  );

  y = drawSectionHeading(doc, y, 'Identification patient & Médecin référent', [15, 118, 110]);
  const age = computeAge(patient.dateOfBirth);
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${patient.fullName} (${patient.patientCode})`,
    'Âge & Sexe',
    `${age !== null ? `${age} ans` : pdfDate(patient.dateOfBirth)} · ${patient.gender}`,
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Groupe sanguin',
    medical?.bloodGroup || 'Non renseigné',
    'Médecin traitant',
    doctor ? `${doctor.fullName} (${doctor.registrationNumber})` : patient.primaryDoctorName,
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Dernière consultation',
    medical?.lastConsultationDate ? pdfDate(medical.lastConsultationDate) : 'Non renseignée',
    'Dernière mise à jour clinique',
    medical?.updatedByName || actorName,
  );

  y += 2;
  y = drawSectionHeading(doc, y, 'Allergies & Vigilances', [185, 28, 28]);
  y = drawParagraphBox(
    doc,
    y,
    'Allergies déclarées',
    patient.allergies.length > 0 ? patient.allergies.join(', ') : 'Aucune allergie connue',
    patient.allergies.length > 0,
  );

  y = drawSectionHeading(doc, y, 'Synthèse clinique confidentielle', [15, 118, 110]);
  y = drawParagraphBox(
    doc,
    y,
    'Antécédents / Pathologies chroniques',
    medical?.chronicConditions || 'Aucun antécédent chronique renseigné.',
  );
  y = drawParagraphBox(
    doc,
    y,
    'Diagnostic actuel',
    medical?.currentDiagnosis || 'Aucun diagnostic saisi à ce jour.',
  );
  y = drawParagraphBox(
    doc,
    y,
    'Notes cliniques & conduite à tenir',
    medical?.clinicalNotes || 'Aucune note clinique enregistrée.',
  );

  const parcours = buildPatientParcours({
    patient,
    gateEntries,
    operations,
    consultations,
    ordonnances,
    devis,
    factures,
  });

  if (parcours.events.length > 0) {
    y += 2;
    y = drawSectionHeading(
      doc,
      y,
      `Parcours complet de l'entrée à la sortie (${parcours.events.length})`,
      [11, 34, 57],
    );
    parcours.events.slice(0, 25).forEach((ev) => {
      const bodyParts = [
        ev.title,
        ev.details ? `Détails : ${ev.details}` : '',
        ev.outcomeOrAmount ? `Résultat / Montant : ${ev.outcomeOrAmount}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      y = drawParagraphBox(
        doc,
        y,
        `${ev.dateLabel} ${ev.timeLabel} · ${ev.stageLabel} · ${ev.actorLabel} (${ev.statusText})`,
        bodyParts,
      );
    });
  }

  if (consultations.length > 0) {
    y += 2;
    y = drawSectionHeading(
      doc,
      y,
      `Détail des consultations & constantes (${consultations.length})`,
      [3, 105, 161],
    );
    consultations.slice(0, 10).forEach((c) => {
      const vitalsLine = `Temp: ${c.vitals.temperatureC} °C | TA: ${c.vitals.bloodPressure || '-'} | FC: ${c.vitals.heartRateBpm} bpm | Poids: ${c.vitals.weightKg} kg | SpO2: ${c.vitals.spo2Percent} %`;
      const summaryParts = [
        `Motif : ${c.chiefComplaint}`,
        `Constantes : ${vitalsLine}`,
        c.clinicalExam ? `Examen : ${c.clinicalExam}` : '',
        c.diagnosis ? `Diagnostic : ${c.diagnosis}` : '',
        c.examsRequested ? `Examens : ${c.examsRequested}` : '',
        c.treatmentPlan ? `Conduite : ${c.treatmentPlan}` : '',
        c.nextAppointmentDate ? `Prochain RDV : ${pdfDate(c.nextAppointmentDate)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      y = drawParagraphBox(
        doc,
        y,
        `${pdfDate(c.consultationDate)} - ${c.doctorName}`,
        summaryParts,
      );
    });
  }

  if (ordonnances.length > 0) {
    y += 2;
    y = drawSectionHeading(doc, y, `Ordonnances médicales (${ordonnances.length})`, [15, 118, 110]);
    ordonnances.slice(0, 8).forEach((o) => {
      const medsText = o.medications
        .map((m, idx) => `${idx + 1}. ${m.drugName} (${m.dosage}) - ${m.frequency}, ${m.duration}`)
        .join('\n');
      const fullText = o.recommendations ? `${medsText}\nRecommandations : ${o.recommendations}` : medsText;
      y = drawParagraphBox(
        doc,
        y,
        `${o.prescriptionNumber} (${pdfDate(o.prescribedDate)}) - ${o.doctorName}`,
        fullText,
      );
    });
  }

  y = ensureSpace(doc, y + 6, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text("Visa médical / Cachet de l'établissement", PAGE_W - MARGIN, y + 4, { align: 'right' });
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 60, y + 7, 60, 14);

  drawFooter(doc, meta, 'Dossier médical complet confidentiel · Accès restreint');
  doc.save(`dossier-medical-${safePdfText(patient.patientCode)}.pdf`);
}

// 3. PDF Devis
export function downloadDevisPdf(params: {
  meta: PdfClinicMeta;
  devis: Devis;
  patient?: Patient;
}): void {
  const { meta, devis, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Estimation Financière',
    'Devis Médical',
    devis.quoteNumber,
    [180, 83, 9], // Ambre Caisse
  );

  y = drawSectionHeading(doc, y, 'Informations patient & validité', [180, 83, 9]);
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${devis.patientName} (${devis.patientCode})`,
    'Statut du devis',
    DEVIS_STATUS_LABELS[devis.status],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Assurance & Couverture',
    `${devis.insuranceProvider || 'Aucune'} (${devis.coverageRate} %)`,
    'Valable jusqu\'au',
    pdfDate(devis.validUntil),
  );
  if (patient?.phone) {
    y = drawKeyValueRow(doc, y, 'Téléphone patient', patient.phone, 'Établi par', devis.createdByName);
  } else {
    y = drawKeyValueRow(doc, y, 'Établi par', devis.createdByName);
  }

  y += 2;
  y = drawSectionHeading(doc, y, 'Détail des prestations estimées (FCFA)', [11, 34, 57]);
  y = drawBillingTable(
    doc,
    y,
    devis.items,
    devis.subtotalFcfa,
    devis.coverageRate,
    devis.insuranceShareFcfa,
    devis.patientShareFcfa,
  );

  if (devis.notes) {
    y = drawParagraphBox(doc, y, 'Observations / Conditions', devis.notes);
  }

  y = ensureSpace(doc, y + 4, 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Bon pour accord (Signature patient / tuteur) :', MARGIN, y + 4);
  doc.text('Cachet Caisse / Accueil :', PAGE_W - MARGIN, y + 4, { align: 'right' });
  doc.setDrawColor(203, 213, 225);
  doc.rect(MARGIN, y + 7, 65, 15);
  doc.rect(PAGE_W - MARGIN - 65, y + 7, 65, 15);

  drawFooter(doc, meta, 'Devis estimatif en FCFA · Sans mention de diagnostic');
  doc.save(`devis-${safePdfText(devis.quoteNumber)}.pdf`);
}

// 4. PDF Facture
export function downloadFacturePdf(params: {
  meta: PdfClinicMeta;
  facture: Facture;
  patient?: Patient;
}): void {
  const { meta, facture, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Pièce Comptable',
    'Facture / Reçu',
    facture.invoiceNumber,
    [4, 120, 87], // Émeraude Validation
  );

  y = drawSectionHeading(doc, y, 'Identification & Règlement', [4, 120, 87]);
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${facture.patientName} (${facture.patientCode})`,
    'Date d\'émission',
    pdfDate(facture.issuedDate),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Assurance & Couverture',
    `${facture.insuranceProvider || 'Aucune'} (${facture.coverageRate} %)`,
    'Statut paiement',
    PAYMENT_STATUS_LABELS[facture.paymentStatus],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Mode de règlement',
    PAYMENT_METHOD_LABELS[facture.paymentMethod],
    'Émise par',
    facture.createdByName,
  );
  if (patient?.phone) {
    y = drawKeyValueRow(doc, y, 'Téléphone patient', patient.phone);
  }

  y += 2;
  y = drawSectionHeading(doc, y, 'Prestations facturées (FCFA)', [11, 34, 57]);
  y = drawBillingTable(
    doc,
    y,
    facture.items,
    facture.subtotalFcfa,
    facture.coverageRate,
    facture.insuranceShareFcfa,
    facture.patientShareFcfa,
    facture.amountPaidFcfa,
    facture.balanceDueFcfa,
  );

  if (facture.notes) {
    y = drawParagraphBox(doc, y, 'Notes de caisse', facture.notes);
  }

  y = ensureSpace(doc, y + 4, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text('Cachet Caisse & Signature Caissier :', PAGE_W - MARGIN, y + 4, { align: 'right' });
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 65, y + 7, 65, 14);

  drawFooter(doc, meta, 'Facture acquittable en FCFA · Sans mention médicale');
  doc.save(`facture-${safePdfText(facture.invoiceNumber)}.pdf`);
}

// 5. PDF Ordonnance Médicale (Admin / Médecin / Infirmier uniquement)
export function downloadOrdonnancePdf(params: {
  meta: PdfClinicMeta;
  ordonnance: Ordonnance;
  patient?: Patient;
}): void {
  const { meta, ordonnance, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Prescription Médicale',
    'Ordonnance',
    ordonnance.prescriptionNumber,
    [15, 118, 110],
  );

  y = drawSectionHeading(doc, y, 'Prescripteur & Patient', [15, 118, 110]);
  y = drawKeyValueRow(
    doc,
    y,
    'Médecin prescripteur',
    ordonnance.doctorName,
    'N° Ordre / Enregistrement',
    ordonnance.doctorRegNumber,
  );
  const age = patient ? computeAge(patient.dateOfBirth) : null;
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${ordonnance.patientName} (${ordonnance.patientCode})${age !== null ? ` · ${age} ans` : ''}`,
    'Date de prescription',
    pdfDate(ordonnance.prescribedDate),
  );

  if (patient && patient.allergies.length > 0) {
    y = drawParagraphBox(
      doc,
      y,
      'Vigilance Allergies Patient',
      patient.allergies.join(', '),
      true,
    );
  }

  y += 2;
  y = drawSectionHeading(doc, y, 'Médicaments prescrits & Posologie', [11, 34, 57]);

  ordonnance.medications.forEach((med, idx) => {
    const instrLines = med.instructions
      ? doc.splitTextToSize(safePdfText(`Instructions : ${med.instructions}`), CONTENT_W - 14)
      : [];
    const cardH = 16 + instrLines.length * 4.2;
    y = ensureSpace(doc, y, cardH + 3);

    doc.setFillColor(249, 252, 252);
    doc.setDrawColor(221, 231, 234);
    doc.roundedRect(MARGIN, y, CONTENT_W, cardH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(11, 34, 57);
    doc.text(safePdfText(`${idx + 1}. ${med.drugName}`), MARGIN + 4, y + 5.5);

    doc.setFont('courier', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 118, 110);
    doc.text(safePdfText(med.dosage), PAGE_W - MARGIN - 4, y + 5.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(51, 65, 85);
    doc.text(
      safePdfText(`Posologie : ${med.frequency}   ·   Durée : ${med.duration}`),
      MARGIN + 8,
      y + 11.2,
    );

    if (instrLines.length > 0) {
      doc.setFontSize(8.2);
      doc.setTextColor(71, 85, 105);
      doc.text(instrLines, MARGIN + 8, y + 15.8);
    }

    y += cardH + 3;
  });

  if (ordonnance.recommendations) {
    y += 2;
    y = drawParagraphBox(doc, y, 'Recommandations & Conduite à tenir', ordonnance.recommendations);
  }

  y = ensureSpace(doc, y + 8, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text(safePdfText(`Signature & Cachet : ${ordonnance.doctorName}`), PAGE_W - MARGIN, y + 4, {
    align: 'right',
  });
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 65, y + 7, 65, 16);

  drawFooter(doc, meta, 'Ordonnance médicale · République du Congo');
  doc.save(`ordonnance-${safePdfText(ordonnance.prescriptionNumber)}.pdf`);
}

// 6. PDF Compte-rendu de Consultation Médicale (Admin / Médecin / Infirmier)
export function downloadConsultationPdf(params: {
  meta: PdfClinicMeta;
  consultation: MedicalConsultation;
  patient?: Patient;
}): void {
  const { meta, consultation, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Acte Clinique',
    'Compte-rendu Consultation',
    consultation.patientCode,
    [3, 105, 161],
  );

  y = drawSectionHeading(doc, y, 'Identification & Constantes Vitales', [3, 105, 161]);
  const age = patient ? computeAge(patient.dateOfBirth) : null;
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${consultation.patientName} (${consultation.patientCode})${age !== null ? ` · ${age} ans` : ''}`,
    'Date de consultation',
    pdfDate(consultation.consultationDate),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Praticien référent',
    consultation.doctorName,
    'Saisie clinique',
    consultation.recordedByName,
  );
  const v = consultation.vitals;
  y = drawParagraphBox(
    doc,
    y,
    'Constantes vitales mesurées',
    `Température : ${v.temperatureC} °C   ·   Tension artérielle : ${v.bloodPressure || '-'}   ·   Fréquence cardiaque : ${v.heartRateBpm} bpm   ·   Poids : ${v.weightKg} kg   ·   Taille : ${v.heightCm} cm   ·   SpO2 : ${v.spo2Percent} %`,
  );

  y = drawSectionHeading(doc, y, 'Motif, Examen & Conduite Médicale', [15, 118, 110]);
  y = drawParagraphBox(doc, y, 'Motif de consultation', consultation.chiefComplaint);
  if (consultation.clinicalExam) {
    y = drawParagraphBox(doc, y, 'Examen clinique', consultation.clinicalExam);
  }
  if (consultation.diagnosis) {
    y = drawParagraphBox(doc, y, 'Diagnostic retenu', consultation.diagnosis);
  }
  if (consultation.examsRequested) {
    y = drawParagraphBox(doc, y, 'Examens complémentaires demandés', consultation.examsRequested);
  }
  if (consultation.treatmentPlan) {
    y = drawParagraphBox(doc, y, 'Traitement & Conduite à tenir', consultation.treatmentPlan);
  }
  if (consultation.nextAppointmentDate) {
    y = drawKeyValueRow(
      doc,
      y,
      'Prochain rendez-vous conseillé',
      pdfDate(consultation.nextAppointmentDate),
    );
  }

  y = ensureSpace(doc, y + 6, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text(safePdfText(`Signature & Cachet : ${consultation.doctorName}`), PAGE_W - MARGIN, y + 4, {
    align: 'right',
  });
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 65, y + 7, 65, 14);

  drawFooter(doc, meta, 'Compte-rendu de consultation · Secret médical');
  doc.save(
    `consultation-${safePdfText(consultation.patientCode)}-${safePdfText(consultation.consultationDate)}.pdf`,
  );
}

// 7. PDF Billet de Passage Guérite (Non médical)
export function downloadGatePassPdf(params: {
  meta: PdfClinicMeta;
  entry: GateEntry;
}): void {
  const { meta, entry } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const badgeCode = entry.badgeNumber ? `BADGE ${entry.badgeNumber}` : 'PASSAGE GUÉRITE';

  let y = drawClinicHeader(
    doc,
    meta,
    'Contrôle Accès',
    'Billet de Passage Guérite',
    badgeCode,
    [71, 85, 105],
  );

  y = drawSectionHeading(doc, y, 'Identité & Orientation (Sans donnée médicale)', [71, 85, 105]);
  y = drawKeyValueRow(
    doc,
    y,
    'Nom complet',
    entry.visitorName,
    'Catégorie',
    VISITOR_TYPE_LABELS[entry.visitorType],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Téléphone',
    entry.phone || 'Non renseigné',
    'Pièce d’identité',
    entry.idNumber || 'Non renseignée',
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Service / Destination',
    entry.destination,
    'Badge remis',
    entry.badgeNumber || 'Aucun',
  );

  y += 2;
  y = drawSectionHeading(doc, y, 'Horodatage Entrée / Sortie', [11, 34, 57]);
  y = drawKeyValueRow(
    doc,
    y,
    'Heure d’entrée',
    formatTimestampDateTime(entry.entryAt),
    'Heure de sortie',
    entry.status === 'sorti' ? formatTimestampDateTime(entry.exitAt) : 'Présent dans l’enceinte',
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Durée de présence',
    entry.status === 'sorti' ? formatDurationMinutes(entry.durationMinutes) : 'En cours',
    'Agent guérite',
    entry.recordedByName,
  );

  if (entry.notes) {
    y = drawParagraphBox(doc, y, 'Observations guérite', entry.notes);
  }

  y = ensureSpace(doc, y + 6, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text('Visa poste de guérite :', PAGE_W - MARGIN, y + 4, { align: 'right' });
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 55, y + 7, 55, 14);

  drawFooter(doc, meta, 'Billet de passage guérite · Aucune donnée médicale');
  doc.save(`passage-guerite-${safePdfText(entry.badgeNumber || entry.id)}.pdf`);
}

// 8. PDF Bulletin d'Examen / Laboratoire (Confidentiel médical)
export function downloadLabExamPdf(params: {
  meta: PdfClinicMeta;
  exam: LabExam;
  patient?: Patient;
}): void {
  const { meta, exam, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Laboratoire & Examens',
    "Bulletin d'Analyse Médicale",
    exam.examCode,
    [15, 118, 110],
  );

  y = drawSectionHeading(doc, y, 'Patient & Prescripteur', [11, 34, 57]);
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${exam.patientName} (${exam.patientCode})`,
    'Date demande',
    pdfDate(exam.requestedDate),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Téléphone / Âge',
    patient ? `${patient.phone || 'Non renseigné'} (${computeAge(patient.dateOfBirth)})` : '—',
    'Médecin prescripteur',
    exam.doctorName,
  );

  y += 2;
  y = drawSectionHeading(doc, y, 'Examen Réalisé & Résultats', [15, 118, 110]);
  y = drawKeyValueRow(
    doc,
    y,
    'Examen demandé',
    exam.examName,
    'Catégorie',
    LAB_CATEGORY_LABELS[exam.category],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Prélèvement',
    exam.sampleType || 'Standard',
    'Statut / Tarif',
    `${LAB_STATUS_LABELS[exam.status]} · ${pdfFcfa(exam.priceFcfa)}`,
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Interprétation',
    LAB_INTERPRETATION_LABELS[exam.interpretation],
    'Date résultat',
    exam.completedDate ? pdfDate(exam.completedDate) : 'En attente',
  );

  if (exam.resultSummary) {
    y = drawParagraphBox(doc, y, 'Résultats & Observations biologiques', exam.resultSummary);
  }
  if (exam.referenceRange) {
    y = drawParagraphBox(doc, y, 'Valeurs de référence', exam.referenceRange);
  }

  y = ensureSpace(doc, y + 6, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text(
    safePdfText(`Validation technique : ${exam.performedByName || exam.recordedByName}`),
    PAGE_W - MARGIN,
    y + 4,
    { align: 'right' },
  );
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 65, y + 7, 65, 14);

  drawFooter(doc, meta, 'Bulletin de laboratoire · Secret médical');
  doc.save(`laboratoire-${safePdfText(exam.examCode)}.pdf`);
}

// 9. PDF Billet d'Hospitalisation & Sortie (Confidentiel médical)
export function downloadHospitalizationPdf(params: {
  meta: PdfClinicMeta;
  stay: Hospitalization;
  patient?: Patient;
}): void {
  const { meta, stay, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Hospitalisation & Lits',
    "Billet d'Hospitalisation & Séjour",
    stay.stayCode,
    [14, 116, 144],
  );

  y = drawSectionHeading(doc, y, 'Patient & Affectation Lit', [11, 34, 57]);
  y = drawKeyValueRow(
    doc,
    y,
    'Patient',
    `${stay.patientName} (${stay.patientCode})`,
    'Statut séjour',
    HOSPITALIZATION_STATUS_LABELS[stay.status],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Service / Unité',
    stay.ward,
    'Chambre / Lit',
    `Chambre ${stay.roomNumber} · Lit ${stay.bedNumber}`,
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Médecin responsable',
    stay.doctorName,
    'Tarif journalier',
    `${pdfFcfa(stay.dailyRateFcfa)} / jour`,
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Date d’entrée',
    pdfDate(stay.admissionDate),
    'Sortie prévue / effective',
    stay.dischargeDate
      ? pdfDate(stay.dischargeDate)
      : stay.expectedDischargeDate
        ? `Prévue le ${pdfDate(stay.expectedDischargeDate)}`
        : 'Séjour en cours',
  );
  if (patient?.insuranceProvider) {
    y = drawKeyValueRow(
      doc,
      y,
      'Assurance / Couverture',
      `${patient.insuranceProvider} (${patient.coverageRate}%)`,
      'Contact urgence',
      patient.emergencyContactPhone || patient.emergencyContactName || '—',
    );
  }

  y += 2;
  y = drawSectionHeading(doc, y, 'Motif & Résumé de Séjour', [15, 118, 110]);
  y = drawParagraphBox(doc, y, 'Motif d’hospitalisation', stay.admissionReason);
  if (stay.dischargeSummary) {
    y = drawParagraphBox(doc, y, 'Résumé clinique & Décision de sortie', stay.dischargeSummary);
  }

  y = ensureSpace(doc, y + 6, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text(safePdfText(`Visa médical : ${stay.doctorName}`), PAGE_W - MARGIN, y + 4, {
    align: 'right',
  });
  doc.setDrawColor(203, 213, 225);
  doc.rect(PAGE_W - MARGIN - 65, y + 7, 65, 14);

  drawFooter(doc, meta, "Billet d'hospitalisation · Secret médical");
  doc.save(`hospitalisation-${safePdfText(stay.stayCode)}.pdf`);
}

// 10. PDF Reçu de Caisse FCFA
export function downloadCashReceiptPdf(params: {
  meta: PdfClinicMeta;
  transaction: CashTransaction;
  facture?: Facture;
  patient?: Patient;
}): void {
  const { meta, transaction, facture, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const isCancelled = transaction.status === 'annule';
  const accent: [number, number, number] = isCancelled ? [185, 28, 28] : [5, 150, 105];

  let y = drawClinicHeader(
    doc,
    meta,
    'Caisse & Encaissements',
    isCancelled ? 'Reçu de Caisse (ANNULÉ)' : 'Reçu Officiel de Caisse',
    transaction.receiptNumber,
    accent,
  );

  y = drawSectionHeading(doc, y, 'Identification du Règlement', [11, 34, 57]);
  y = drawKeyValueRow(
    doc,
    y,
    'Patient / Bénéficiaire',
    transaction.patientName
      ? `${transaction.patientName}${transaction.patientCode ? ` (${transaction.patientCode})` : ''}`
      : transaction.payerName,
    'Payeur / Déposant',
    transaction.payerName,
  );
  if (patient?.phone) {
    y = drawKeyValueRow(
      doc,
      y,
      'Téléphone patient',
      patient.phone,
      'Assurance patient',
      patient.insuranceProvider ? `${patient.insuranceProvider} (${patient.coverageRate}%)` : 'Aucune',
    );
  }
  y = drawKeyValueRow(
    doc,
    y,
    'Type d’opération',
    CASH_TRANSACTION_TYPE_LABELS[transaction.transactionType],
    'Origine prestation',
    CASH_SOURCE_TYPE_LABELS[transaction.sourceType],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Mode de règlement',
    PAYMENT_METHOD_LABELS[transaction.paymentMethod],
    'Référence paiement',
    transaction.referenceNumber || 'Paiement direct guichet',
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Horodatage caisse',
    transaction.createdAt ? formatTimestampDateTime(transaction.createdAt) : pdfDate(transaction.sessionDate),
    'Caissier(ère)',
    transaction.cashierName,
  );

  y += 2;
  y = drawSectionHeading(doc, y, 'Détail & Montant FCFA', accent);
  y = drawParagraphBox(doc, y, 'Libellé de la prestation / opération', transaction.description);

  y = ensureSpace(doc, y, 22);
  doc.setFillColor(isCancelled ? 254 : 240, isCancelled ? 242 : 253, isCancelled ? 242 : 244);
  doc.setDrawColor(isCancelled ? 252 : 167, isCancelled ? 165 : 243, isCancelled ? 165 : 208);
  doc.roundedRect(MARGIN, y, CONTENT_W, 18, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    safePdfText(
      isCancelled
        ? 'Montant initial du reçu (ANNULÉ — non comptabilisé)'
        : transaction.transactionType === 'encaissement'
          ? 'Montant net encaissé en caisse (FCFA)'
          : 'Montant décaissé / remboursé (FCFA)',
    ),
    MARGIN + 5,
    y + 6.5,
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(isCancelled ? 185 : 5, isCancelled ? 28 : 120, isCancelled ? 28 : 87);
  doc.text(pdfFcfa(transaction.amountFcfa), PAGE_W - MARGIN - 5, y + 12, { align: 'right' });
  y += 23;

  if (facture) {
    y = drawKeyValueRow(
      doc,
      y,
      'Facture associée',
      `${facture.invoiceNumber} (${PAYMENT_STATUS_LABELS[facture.paymentStatus]})`,
      'Part à charge patient',
      pdfFcfa(facture.patientShareFcfa),
    );
    y = drawKeyValueRow(
      doc,
      y,
      'Total encaissé sur facture',
      pdfFcfa(facture.amountPaidFcfa),
      'Reste dû sur facture',
      pdfFcfa(facture.balanceDueFcfa),
    );
  } else if (transaction.invoiceNumber) {
    y = drawKeyValueRow(doc, y, 'Facture associée', transaction.invoiceNumber);
  }

  if (transaction.notes) {
    y = drawParagraphBox(doc, y, 'Observations de caisse', transaction.notes);
  }

  if (isCancelled) {
    y = drawParagraphBox(
      doc,
      y,
      'REÇU ANNULÉ — Motif de l’annulation',
      transaction.cancelledReason || 'Annulation enregistrée au journal de caisse.',
      true,
    );
  }

  y = ensureSpace(doc, y + 6, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text('Visa Payeur / Patient :', MARGIN, y + 4);
  doc.text(safePdfText(`Visa Caissier : ${transaction.cashierName}`), PAGE_W - MARGIN, y + 4, {
    align: 'right',
  });
  doc.setDrawColor(203, 213, 225);
  doc.rect(MARGIN, y + 7, 58, 14);
  doc.rect(PAGE_W - MARGIN - 58, y + 7, 58, 14);

  drawFooter(doc, meta, 'Reçu de caisse officiel FCFA · Aucune donnée médicale');
  doc.save(`recu-caisse-${safePdfText(transaction.receiptNumber)}.pdf`);
}

// 11. PDF Bordereau de Clôture / Session de Caisse FCFA
export function downloadCashSessionReportPdf(params: {
  meta: PdfClinicMeta;
  session: CashSession;
  transactions: CashTransaction[];
}): void {
  const { meta, session, transactions } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawClinicHeader(
    doc,
    meta,
    'Contrôle de Caisse',
    session.status === 'cloturee' ? 'Bordereau de Clôture de Caisse' : 'État Provisoire de Caisse',
    session.sessionCode,
    [11, 34, 57],
  );

  y = drawSectionHeading(doc, y, 'Identification de la Session', [11, 34, 57]);
  y = drawKeyValueRow(
    doc,
    y,
    'Date comptable',
    pdfDate(session.sessionDate),
    'Statut session',
    CASH_SESSION_STATUS_LABELS[session.status],
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Caissier d’ouverture',
    session.cashierName,
    'Ouverture de caisse',
    formatTimestampDateTime(session.openedAt),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Clôture de caisse',
    session.closedAt ? formatTimestampDateTime(session.closedAt) : 'Session en cours',
    'Validée par',
    session.closedByName || '—',
  );

  y += 2;
  y = drawSectionHeading(doc, y, 'Synthèse Financière (FCFA)', [15, 118, 110]);
  y = drawKeyValueRow(
    doc,
    y,
    'Fond de caisse initial',
    pdfFcfa(session.openingFloatFcfa),
    'Encaissements Espèces',
    pdfFcfa(session.cashInFcfa),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Encaissements Mobile Money',
    pdfFcfa(session.mobileMoneyInFcfa),
    'Encaissements Carte bancaire',
    pdfFcfa(session.cardInFcfa),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Prises en charge Assurance',
    pdfFcfa(session.insuranceBilledFcfa),
    'Sorties / Remboursements espèces',
    pdfFcfa(session.cashOutFcfa),
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Espèces attendues en tiroir',
    pdfFcfa(session.expectedCashFcfa),
    'Espèces comptées (clôture)',
    session.status === 'cloturee' ? pdfFcfa(session.countedCashFcfa) : 'En attente de clôture',
  );
  y = drawKeyValueRow(
    doc,
    y,
    'Écart de caisse constaté',
    session.status === 'cloturee'
      ? `${session.varianceFcfa > 0 ? '+' : ''}${pdfFcfa(session.varianceFcfa)}`
      : '—',
    'Mouvements validés',
    `${session.transactionCount} opération(s)`,
  );

  if (session.openingNotes) {
    y = drawParagraphBox(doc, y, 'Notes d’ouverture', session.openingNotes);
  }
  if (session.closingNotes) {
    y = drawParagraphBox(doc, y, 'Observations de clôture', session.closingNotes);
  }

  y += 2;
  y = drawSectionHeading(
    doc,
    y,
    `Journal des Mouvements de la Session (${transactions.length})`,
    [11, 34, 57],
  );

  if (transactions.length === 0) {
    y = drawParagraphBox(doc, y, 'Mouvements', 'Aucune opération enregistrée sur cette session.');
  } else {
    const colWidths = [28, 24, 62, 26, 26, 16];
    const headers = ['N° Reçu', 'Type', 'Payeur / Prestation', 'Mode', 'Montant FCFA', 'État'];

    const drawTxHeader = (startY: number): number => {
      doc.setFillColor(11, 34, 57);
      doc.rect(MARGIN, startY, CONTENT_W, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      let cx = MARGIN + 2;
      headers.forEach((h, idx) => {
        if (idx === 4) {
          doc.text(safePdfText(h), cx + colWidths[idx] - 2, startY + 5, { align: 'right' });
        } else {
          doc.text(safePdfText(h), cx, startY + 5);
        }
        cx += colWidths[idx];
      });
      return startY + 7.5;
    };

    y = ensureSpace(doc, y, 16);
    y = drawTxHeader(y);

    transactions.forEach((tx, idx) => {
      const desc = `${tx.payerName} - ${tx.description}`;
      const descLines = doc.splitTextToSize(safePdfText(desc), colWidths[2] - 3);
      const rowH = Math.max(7.5, descLines.length * 3.8 + 2.5);
      if (y + rowH > PAGE_H - 24) {
        doc.addPage();
        const ctx = pdfContinuationRegistry.get(doc);
        y = ctx ? drawContinuationHeader(doc, ctx) : 18;
        y = drawTxHeader(y);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(MARGIN, y, CONTENT_W, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(MARGIN, y + rowH, PAGE_W - MARGIN, y + rowH);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(tx.status === 'annule' ? 148 : 15, tx.status === 'annule' ? 163 : 23, tx.status === 'annule' ? 184 : 42);

      let cx = MARGIN + 2;
      doc.text(safePdfText(tx.receiptNumber), cx, y + 4.8);
      cx += colWidths[0];

      doc.text(
        safePdfText(
          tx.transactionType === 'encaissement'
            ? 'Encaiss.'
            : tx.transactionType === 'remboursement'
              ? 'Rembours.'
              : 'Sortie',
        ),
        cx,
        y + 4.8,
      );
      cx += colWidths[1];

      doc.text(descLines, cx, y + 4.5);
      cx += colWidths[2];

      const modeShort =
        tx.paymentMethod === 'especes'
          ? 'Espèces'
          : tx.paymentMethod === 'mobile_money'
            ? 'MoMo'
            : tx.paymentMethod === 'carte'
              ? 'Carte'
              : 'Assurance';
      doc.text(safePdfText(modeShort), cx, y + 4.8);
      cx += colWidths[3];

      const signedPrefix = tx.transactionType === 'encaissement' ? '+' : '-';
      doc.setFont('helvetica', 'bold');
      doc.text(
        safePdfText(`${signedPrefix}${Math.round(tx.amountFcfa).toLocaleString('fr-FR')}`),
        cx + colWidths[4] - 2,
        y + 4.8,
        { align: 'right' },
      );
      cx += colWidths[4];

      doc.setFont('helvetica', 'normal');
      doc.text(tx.status === 'annule' ? 'Annulé' : 'Valide', cx, y + 4.8);

      y += rowH;
    });
  }

  y = ensureSpace(doc, y + 8, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 34, 57);
  doc.text('Signature Caissier(ère) :', MARGIN, y + 4);
  doc.text('Visa Direction / Contrôle :', PAGE_W - MARGIN, y + 4, { align: 'right' });
  doc.setDrawColor(203, 213, 225);
  doc.rect(MARGIN, y + 7, 58, 14);
  doc.rect(PAGE_W - MARGIN - 58, y + 7, 58, 14);

  drawFooter(doc, meta, 'Bordereau de contrôle de caisse FCFA');
  doc.save(`cloture-caisse-${safePdfText(session.sessionCode)}.pdf`);
}


