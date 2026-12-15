import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, X } from 'lucide-react';
import { computeAge, formatDateFr, formatDurationMinutes, formatFcfa, formatTimestampDateTime } from '../lib/formatters';
import {
  PdfClinicMeta,
  downloadCashReceiptPdf,
  downloadCashSessionReportPdf,
  downloadConsultationPdf,
  downloadDevisPdf,
  downloadFacturePdf,
  downloadGatePassPdf,
  downloadHospitalizationPdf,
  downloadLabExamPdf,
  downloadMedicalDossierPdf,
  downloadOrdonnancePdf,
  downloadPatientDossierPdf,
} from '../lib/pdfExport';
import { buildPatientParcours } from '../lib/patientParcours';
import {
  BILLING_CATEGORY_LABELS,
  CASH_SESSION_STATUS_LABELS,
  CASH_SOURCE_TYPE_LABELS,
  CASH_TRANSACTION_TYPE_LABELS,
  CashSession,
  CashTransaction,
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
import { ClinicLogoMark } from './MedicalBrand';

export type PrintableDocumentPayload =
  | {
      type: 'patient';
      patient: Patient;
      doctor?: Doctor;
      actorName: string;
    }
  | {
      type: 'medical';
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
    }
  | {
      type: 'devis';
      devis: Devis;
      patient?: Patient;
    }
  | {
      type: 'facture';
      facture: Facture;
      patient?: Patient;
    }
  | {
      type: 'ordonnance';
      ordonnance: Ordonnance;
      patient?: Patient;
    }
  | {
      type: 'consultation';
      consultation: MedicalConsultation;
      patient?: Patient;
    }
  | {
      type: 'guerite';
      entry: GateEntry;
    }
  | {
      type: 'laboratoire';
      exam: LabExam;
      patient?: Patient;
    }
  | {
      type: 'hospitalisation';
      stay: Hospitalization;
      patient?: Patient;
    }
  | {
      type: 'caisse_recu';
      transaction: CashTransaction;
      facture?: Facture;
      patient?: Patient;
    }
  | {
      type: 'caisse_cloture';
      session: CashSession;
      transactions: CashTransaction[];
    };

interface PrintableDocumentModalProps {
  payload: PrintableDocumentPayload | null;
  clinicMeta: PdfClinicMeta;
  onClose: () => void;
  onAfterExport?: (actionType: 'pdf' | 'print', payload: PrintableDocumentPayload) => void;
}

export function triggerDirectPdfDownload(
  payload: PrintableDocumentPayload,
  clinicMeta: PdfClinicMeta,
): void {
  switch (payload.type) {
    case 'patient':
      downloadPatientDossierPdf({
        meta: clinicMeta,
        patient: payload.patient,
        doctor: payload.doctor,
        actorName: payload.actorName,
      });
      break;
    case 'medical':
      downloadMedicalDossierPdf({
        meta: clinicMeta,
        patient: payload.patient,
        medical: payload.medical,
        doctor: payload.doctor,
        actorName: payload.actorName,
        consultations: payload.consultations,
        operations: payload.operations,
        gateEntries: payload.gateEntries,
        ordonnances: payload.ordonnances,
        devis: payload.devis,
        factures: payload.factures,
      });
      break;
    case 'devis':
      downloadDevisPdf({
        meta: clinicMeta,
        devis: payload.devis,
        patient: payload.patient,
      });
      break;
    case 'facture':
      downloadFacturePdf({
        meta: clinicMeta,
        facture: payload.facture,
        patient: payload.patient,
      });
      break;
    case 'ordonnance':
      downloadOrdonnancePdf({
        meta: clinicMeta,
        ordonnance: payload.ordonnance,
        patient: payload.patient,
      });
      break;
    case 'consultation':
      downloadConsultationPdf({
        meta: clinicMeta,
        consultation: payload.consultation,
        patient: payload.patient,
      });
      break;
    case 'guerite':
      downloadGatePassPdf({
        meta: clinicMeta,
        entry: payload.entry,
      });
      break;
    case 'laboratoire':
      downloadLabExamPdf({
        meta: clinicMeta,
        exam: payload.exam,
        patient: payload.patient,
      });
      break;
    case 'hospitalisation':
      downloadHospitalizationPdf({
        meta: clinicMeta,
        stay: payload.stay,
        patient: payload.patient,
      });
      break;
    case 'caisse_recu':
      downloadCashReceiptPdf({
        meta: clinicMeta,
        transaction: payload.transaction,
        facture: payload.facture,
        patient: payload.patient,
      });
      break;
    case 'caisse_cloture':
      downloadCashSessionReportPdf({
        meta: clinicMeta,
        session: payload.session,
        transactions: payload.transactions,
      });
      break;
  }
}

export function PrintableDocumentModal({
  payload,
  clinicMeta,
  onClose,
  onAfterExport,
}: PrintableDocumentModalProps) {
  useEffect(() => {
    if (!payload) return;
    document.body.classList.add('printing-document');
    return () => {
      document.body.classList.remove('printing-document');
    };
  }, [payload]);

  if (!payload) return null;

  const handlePrint = () => {
    onAfterExport?.('print', payload);
    window.print();
  };

  const handleDownloadPdf = () => {
    triggerDirectPdfDownload(payload, clinicMeta);
    onAfterExport?.('pdf', payload);
  };

  const docMeta = (() => {
    switch (payload.type) {
      case 'patient':
        return {
          category: 'Fiche Administrative',
          title: 'Dossier Patient',
          code: payload.patient.patientCode,
          accentBg: 'bg-sky-700',
        };
      case 'medical':
        return {
          category: 'Secret Médical',
          title: 'Dossier Médical',
          code: payload.patient.patientCode,
          accentBg: 'bg-teal-700',
        };
      case 'devis':
        return {
          category: 'Estimation Financière',
          title: 'Devis Médical',
          code: payload.devis.quoteNumber,
          accentBg: 'bg-amber-700',
        };
      case 'facture':
        return {
          category: 'Pièce Comptable',
          title: 'Facture / Reçu',
          code: payload.facture.invoiceNumber,
          accentBg: 'bg-emerald-700',
        };
      case 'ordonnance':
        return {
          category: 'Prescription Médicale',
          title: 'Ordonnance',
          code: payload.ordonnance.prescriptionNumber,
          accentBg: 'bg-teal-700',
        };
      case 'consultation':
        return {
          category: 'Acte Clinique',
          title: 'Compte-rendu Consultation',
          code: payload.consultation.patientCode,
          accentBg: 'bg-sky-700',
        };
      case 'guerite':
        return {
          category: 'Contrôle Accès',
          title: 'Billet de Passage Guérite',
          code: payload.entry.badgeNumber ? `BADGE ${payload.entry.badgeNumber}` : 'GUÉRITE',
          accentBg: 'bg-slate-600',
        };
      case 'laboratoire':
        return {
          category: 'Laboratoire & Examens',
          title: 'Bulletin d’Analyse',
          code: payload.exam.examCode,
          accentBg: 'bg-teal-700',
        };
      case 'hospitalisation':
        return {
          category: 'Hospitalisation & Lits',
          title: 'Billet d’Hospitalisation',
          code: payload.stay.stayCode,
          accentBg: 'bg-cyan-700',
        };
      case 'caisse_recu':
        return {
          category: 'Caisse & Encaissements',
          title: payload.transaction.status === 'annule' ? 'Reçu de Caisse (Annulé)' : 'Reçu de Caisse',
          code: payload.transaction.receiptNumber,
          accentBg: payload.transaction.status === 'annule' ? 'bg-red-700' : 'bg-emerald-700',
        };
      case 'caisse_cloture':
        return {
          category: 'Contrôle de Caisse',
          title:
            payload.session.status === 'cloturee'
              ? 'Bordereau de Clôture de Caisse'
              : 'État Provisoire de Caisse',
          code: payload.session.sessionCode,
          accentBg: 'bg-[#0B2239]',
        };
    }
  })();

  const todayFormatted = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const modalContent = (
    <div
      className="print-portal-root fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-xs overflow-y-auto p-0 sm:p-6 flex flex-col items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Aperçu ${docMeta.title}`}
    >
      {/* Barre d'actions — Masquée à l'impression */}
      <div className="no-print w-full max-w-[820px] bg-[#0B2239] text-white sm:rounded-t-xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20 shadow-md">
        <div className="min-w-0">
          <p className="text-xs text-teal-300 font-medium">{docMeta.category}</p>
          <p className="text-sm font-bold truncate">
            {docMeta.title} · <span className="font-mono">{docMeta.code}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="min-h-[40px] px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Télécharger PDF</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[40px] px-3.5 py-2 bg-white text-[#0B2239] hover:bg-slate-100 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimer</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'aperçu"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Feuille A4 */}
      <div className="print-sheet w-full max-w-[820px] bg-white border border-t-0 border-[#DDE7EA] sm:rounded-b-xl shadow-xl overflow-hidden text-slate-900">
        {/* En-tête document */}
        <div className="bg-[#0B2239] text-white px-6 sm:px-8 py-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <ClinicLogoMark
                logoDataUrl={clinicMeta.clinicLogoDataUrl}
                clinicName={clinicMeta.clinicName || 'Centre de Santé'}
                className="w-14 h-14"
              />
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold leading-tight">
                  {clinicMeta.clinicName || 'Centre de Santé'}
                </h2>
                <p className="text-xs text-teal-200 mt-0.5">
                  {[
                    clinicMeta.clinicLocation,
                    clinicMeta.clinicCity
                      ? `${clinicMeta.clinicCity}, République du Congo`
                      : 'République du Congo',
                    'FCFA',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {(clinicMeta.clinicPhone || clinicMeta.clinicEmail) && (
                  <p className="text-[11px] text-slate-200 mt-0.5">
                    {[
                      clinicMeta.clinicPhone ? `Tél. : ${clinicMeta.clinicPhone}` : '',
                      clinicMeta.clinicEmail ? `Mail : ${clinicMeta.clinicEmail}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {clinicMeta.clinicBusinessRegNumber && (
                  <p className="text-[11px] font-mono text-teal-100/90 mt-0.5">
                    Registre entreprise : {clinicMeta.clinicBusinessRegNumber}
                  </p>
                )}
                <p className="text-[11px] text-slate-300 mt-0.5">Édité le {todayFormatted}</p>
              </div>
            </div>

            <div className="sm:text-right">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-teal-300">
                {docMeta.category}
              </p>
              <p className="font-display text-xl font-bold mt-0.5">{docMeta.title}</p>
              <p className="font-mono text-sm font-semibold text-white mt-0.5">{docMeta.code}</p>
            </div>
          </div>
        </div>
        <div className={`h-1 w-full ${docMeta.accentBg}`} />

        {/* Corps spécifique */}
        <div className="p-6 sm:p-8 space-y-6 text-sm">
          {payload.type === 'patient' && (
            <PatientSheetBody
              patient={payload.patient}
              doctor={payload.doctor}
              actorName={payload.actorName}
            />
          )}

          {payload.type === 'medical' && (
            <MedicalSheetBody
              patient={payload.patient}
              medical={payload.medical}
              doctor={payload.doctor}
              actorName={payload.actorName}
              consultations={payload.consultations}
              operations={payload.operations}
              gateEntries={payload.gateEntries}
              ordonnances={payload.ordonnances}
              devis={payload.devis}
              factures={payload.factures}
            />
          )}

          {payload.type === 'devis' && (
            <DevisSheetBody devis={payload.devis} patient={payload.patient} />
          )}

          {payload.type === 'facture' && (
            <FactureSheetBody facture={payload.facture} patient={payload.patient} />
          )}

          {payload.type === 'ordonnance' && (
            <OrdonnanceSheetBody ordonnance={payload.ordonnance} patient={payload.patient} />
          )}

          {payload.type === 'consultation' && (
            <ConsultationSheetBody
              consultation={payload.consultation}
              patient={payload.patient}
            />
          )}

          {payload.type === 'guerite' && <GatePassSheetBody entry={payload.entry} />}

          {payload.type === 'laboratoire' && (
            <LabExamSheetBody exam={payload.exam} patient={payload.patient} />
          )}

          {payload.type === 'hospitalisation' && (
            <HospitalizationSheetBody stay={payload.stay} patient={payload.patient} />
          )}

          {payload.type === 'caisse_recu' && (
            <CashReceiptSheetBody
              transaction={payload.transaction}
              facture={payload.facture}
              patient={payload.patient}
            />
          )}

          {payload.type === 'caisse_cloture' && (
            <CashSessionSheetBody
              session={payload.session}
              transactions={payload.transactions}
            />
          )}
        </div>

        {/* Pied de page A4 avec rappel logo établissement */}
        <div className="px-6 sm:px-8 py-4 border-t border-[#DDE7EA] bg-[#F9FCFC] flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
          <div className="flex items-center gap-2.5 min-w-0">
            <ClinicLogoMark
              logoDataUrl={clinicMeta.clinicLogoDataUrl}
              clinicName={clinicMeta.clinicName || 'Centre de Santé'}
              className="w-7 h-7"
            />
            <span className="truncate">
              {[
                clinicMeta.clinicName,
                clinicMeta.clinicCity ? `${clinicMeta.clinicCity}, République du Congo` : 'République du Congo',
                clinicMeta.clinicPhone ? `Tél. : ${clinicMeta.clinicPhone}` : '',
                clinicMeta.clinicBusinessRegNumber ? `Reg. : ${clinicMeta.clinicBusinessRegNumber}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <span className="shrink-0">Document généré via S.I.G.S · FCFA</span>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}

function SheetSectionTitle({ title }: { title: string }) {
  return (
    <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B2239] bg-[#F3F7F8] px-3 py-2 border-l-2 border-teal-700">
      {title}
    </h3>
  );
}

function PatientSheetBody({
  patient,
  doctor,
  actorName,
}: {
  patient: Patient;
  doctor?: Doctor;
  actorName: string;
}) {
  const age = computeAge(patient.dateOfBirth);
  const fee = doctor?.consultationFeeFcfa ?? 0;
  const covered = Math.round((fee * patient.coverageRate) / 100);
  const due = Math.max(0, fee - covered);

  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identité et coordonnées" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Nom complet</p>
            <p className="font-semibold text-[#0B2239]">{patient.fullName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Naissance &amp; Sexe</p>
            <p className="font-medium text-slate-900">
              {formatDateFr(patient.dateOfBirth)}
              {age !== null ? ` (${age} ans)` : ''} · {patient.gender}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Téléphone</p>
            <p className="font-medium text-slate-900">{patient.phone || 'Non renseigné'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Adresse / Quartier</p>
            <p className="font-medium text-slate-900">{patient.address || 'Non renseignée'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Personne à prévenir</p>
            <p className="font-medium text-slate-900">
              {patient.emergencyContactName || 'Non renseignée'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Téléphone d’urgence</p>
            <p className="font-medium text-slate-900">{patient.emergencyContactPhone || '—'}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Assurance, couverture & médecin traitant" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Assurance / Mutuelle</p>
            <p className="font-semibold text-[#0B2239]">
              {patient.insuranceProvider || 'Aucune'}{' '}
              <span className="font-mono tabular-nums text-teal-700">
                ({patient.coverageRate} %)
              </span>
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Numéro de police</p>
            <p className="font-mono text-slate-900">{patient.insurancePolicyNumber || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Médecin traitant</p>
            <p className="font-semibold text-teal-800">
              {doctor ? `${doctor.fullName} (${doctor.specialty})` : patient.primaryDoctorName}
            </p>
          </div>
          {doctor && (
            <div>
              <p className="text-xs text-slate-500">Estimation consultation (FCFA)</p>
              <p className="font-mono tabular-nums text-xs text-slate-800">
                Brut : {formatFcfa(fee)} · Assurance : {formatFcfa(covered)} · Reste :{' '}
                <strong className="text-[#0B2239]">{formatFcfa(due)}</strong>
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Allergies déclarées" />
        <div
          className={`rounded-lg border p-4 ${
            patient.allergies.length > 0
              ? 'bg-red-50/70 border-red-200 text-red-900'
              : 'bg-[#F9FCFC] border-[#DDE7EA] text-slate-600'
          }`}
        >
          <p className="font-semibold">
            {patient.allergies.length > 0
              ? patient.allergies.join(', ')
              : 'Aucune allergie connue déclarée'}
          </p>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Fiche administrative imprimée par {actorName}. Aucun diagnostic médical confidentiel n’y
        figure.
      </p>
    </>
  );
}

function MedicalSheetBody({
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
}: {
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
}) {
  const age = computeAge(patient.dateOfBirth);
  const parcours = buildPatientParcours({
    patient,
    gateEntries,
    operations,
    consultations,
    ordonnances,
    devis,
    factures,
  });

  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identification clinique" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {patient.fullName} · <span className="font-mono">{patient.patientCode}</span>
            </p>
            <p className="text-xs text-slate-600">
              {age !== null ? `${age} ans` : formatDateFr(patient.dateOfBirth)} · Sexe{' '}
              {patient.gender}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Médecin traitant</p>
            <p className="font-semibold text-teal-800">
              {doctor ? `${doctor.fullName} (${doctor.registrationNumber})` : patient.primaryDoctorName}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Groupe sanguin</p>
            <p className="font-mono font-bold text-red-800">
              {medical?.bloodGroup || 'Non renseigné'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Dernière consultation</p>
            <p className="font-medium text-slate-900">
              {medical?.lastConsultationDate
                ? formatDateFr(medical.lastConsultationDate)
                : 'Non renseignée'}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Allergies & Vigilances" />
        <div
          className={`rounded-lg border p-4 ${
            patient.allergies.length > 0
              ? 'bg-red-50/70 border-red-200 text-red-900 font-semibold'
              : 'bg-[#F9FCFC] border-[#DDE7EA] text-slate-600'
          }`}
        >
          {patient.allergies.length > 0 ? patient.allergies.join(', ') : 'Aucune allergie connue'}
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Antécédents, diagnostic & notes cliniques" />
        <div className="space-y-3 border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
          <div>
            <p className="text-xs text-slate-500">Antécédents / Pathologies chroniques</p>
            <p className="mt-0.5 text-slate-900">
              {medical?.chronicConditions || 'Aucun antécédent chronique renseigné.'}
            </p>
          </div>
          <div className="pt-2 border-t border-[#DDE7EA]">
            <p className="text-xs text-slate-500">Diagnostic actuel</p>
            <p className="mt-0.5 font-semibold text-[#0B2239]">
              {medical?.currentDiagnosis || 'Aucun diagnostic saisi à ce jour.'}
            </p>
          </div>
          <div className="pt-2 border-t border-[#DDE7EA]">
            <p className="text-xs text-slate-500">Notes cliniques &amp; conduite à tenir</p>
            <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
              {medical?.clinicalNotes || 'Aucune note clinique enregistrée.'}
            </p>
          </div>
        </div>
      </div>

      {parcours.events.length > 0 && (
        <div className="space-y-3">
          <SheetSectionTitle
            title={`Parcours complet de l'entrée à la sortie (${parcours.events.length})`}
          />
          <div className="divide-y divide-slate-200 border border-[#DDE7EA] rounded-lg overflow-hidden">
            {parcours.events.slice(0, 25).map((ev) => (
              <div key={ev.id} className="p-3 bg-[#F9FCFC] text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#0B2239]">
                    {ev.dateLabel} · {ev.timeLabel} · {ev.stageLabel}
                  </span>
                  <span className="font-semibold text-teal-800">
                    {ev.actorLabel} · {ev.statusText}
                  </span>
                </div>
                <p className="font-bold text-[#0B2239]">{ev.title}</p>
                {ev.details && <p className="text-slate-700">{ev.details}</p>}
                {ev.outcomeOrAmount && (
                  <p className="font-mono text-slate-900">{ev.outcomeOrAmount}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {consultations.length > 0 && (
        <div className="space-y-3">
          <SheetSectionTitle title={`Consultations & constantes (${consultations.length})`} />
          <div className="space-y-2.5">
            {consultations.slice(0, 10).map((c) => (
              <div
                key={c.id}
                className="border border-[#DDE7EA] rounded-lg p-3.5 bg-[#F9FCFC] space-y-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#0B2239]">
                  <span>
                    {formatDateFr(c.consultationDate)} · {c.chiefComplaint}
                  </span>
                  <span className="text-teal-800">{c.doctorName}</span>
                </div>
                <p className="font-mono tabular-nums text-slate-600">
                  Temp : {c.vitals.temperatureC} °C · TA : {c.vitals.bloodPressure || '—'} · FC :{' '}
                  {c.vitals.heartRateBpm} bpm · Poids : {c.vitals.weightKg} kg · SpO2 :{' '}
                  {c.vitals.spo2Percent} %
                </p>
                {c.diagnosis && (
                  <p className="text-slate-900">
                    <strong>Diagnostic :</strong> {c.diagnosis}
                  </p>
                )}
                {c.treatmentPlan && (
                  <p className="text-slate-700">
                    <strong>Conduite :</strong> {c.treatmentPlan}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {ordonnances.length > 0 && (
        <div className="space-y-3">
          <SheetSectionTitle title={`Ordonnances liées (${ordonnances.length})`} />
          <div className="space-y-2">
            {ordonnances.slice(0, 8).map((o) => (
              <div
                key={o.id}
                className="border border-[#DDE7EA] rounded-lg p-3 bg-white text-xs space-y-1"
              >
                <p className="font-semibold text-[#0B2239]">
                  <span className="font-mono">{o.prescriptionNumber}</span> ·{' '}
                  {formatDateFr(o.prescribedDate)} · {o.doctorName}
                </p>
                <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                  {o.medications.map((m, idx) => (
                    <li key={idx}>
                      <strong>{m.drugName}</strong> ({m.dosage}) — {m.frequency}, {m.duration}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="pt-2 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs text-slate-600">
        <span>Dernière saisie clinique : {medical?.updatedByName || actorName}</span>
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">Visa médical &amp; Cachet</p>
          <div className="mt-1.5 w-full sm:w-48 h-14 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function BillingSheetTable({
  items,
  subtotalFcfa,
  coverageRate,
  insuranceShareFcfa,
  patientShareFcfa,
  amountPaidFcfa,
  balanceDueFcfa,
}: {
  items: Devis['items'];
  subtotalFcfa: number;
  coverageRate: number;
  insuranceShareFcfa: number;
  patientShareFcfa: number;
  amountPaidFcfa?: number;
  balanceDueFcfa?: number;
}) {
  return (
    <div className="space-y-4">
      <div className="border border-[#DDE7EA] rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#0B2239] text-white text-xs">
              <th className="py-2.5 px-3">Désignation</th>
              <th className="py-2.5 px-3">Catégorie</th>
              <th className="py-2.5 px-3 text-right">Qté</th>
              <th className="py-2.5 px-3 text-right">P.U. (FCFA)</th>
              <th className="py-2.5 px-3 text-right">Total (FCFA)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
            {items.map((item, idx) => (
              <tr key={`${item.label}-${idx}`} className={idx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                <td className="py-2.5 px-3 font-medium text-slate-900">{item.label}</td>
                <td className="py-2.5 px-3 text-slate-600">
                  {BILLING_CATEGORY_LABELS[item.category]}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums">{item.quantity}</td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                  {Math.round(item.unitPriceFcfa).toLocaleString('fr-FR')}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0B2239]">
                  {Math.round(item.totalFcfa).toLocaleString('fr-FR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        <div className="w-full sm:w-80 border border-[#DDE7EA] rounded-lg bg-[#F9FCFC] p-4 space-y-2 text-xs sm:text-sm">
          <div className="flex justify-between">
            <span className="text-slate-600">Sous-total brut :</span>
            <span className="font-mono tabular-nums font-semibold">
              {formatFcfa(subtotalFcfa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Part assurance ({coverageRate} %) :</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-700">
              - {formatFcfa(insuranceShareFcfa)}
            </span>
          </div>
          <div className="flex justify-between pt-2 border-t border-[#DDE7EA] font-bold text-[#0B2239]">
            <span>Part à charge patient :</span>
            <span className="font-mono tabular-nums">{formatFcfa(patientShareFcfa)}</span>
          </div>
          {amountPaidFcfa !== undefined && balanceDueFcfa !== undefined && (
            <>
              <div className="flex justify-between pt-2 border-t border-[#DDE7EA]">
                <span className="text-slate-600">Montant encaissé :</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {formatFcfa(amountPaidFcfa)}
                </span>
              </div>
              <div className="flex justify-between font-bold">
                <span className="text-slate-700">Reste dû :</span>
                <span
                  className={`font-mono tabular-nums ${
                    balanceDueFcfa > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatFcfa(balanceDueFcfa)}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DevisSheetBody({ devis, patient }: { devis: Devis; patient?: Patient }) {
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Informations patient & validité du devis" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {devis.patientName} · <span className="font-mono">{devis.patientCode}</span>
            </p>
            {patient?.phone && <p className="text-xs text-slate-600">{patient.phone}</p>}
          </div>
          <div>
            <p className="text-xs text-slate-500">Statut &amp; Validité</p>
            <p className="font-semibold text-amber-800">
              {DEVIS_STATUS_LABELS[devis.status]} · Valable jusqu’au {formatDateFr(devis.validUntil)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Assurance</p>
            <p className="font-medium text-slate-900">
              {devis.insuranceProvider || 'Aucune'} ({devis.coverageRate} %)
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Établi par</p>
            <p className="font-medium text-slate-900">{devis.createdByName}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Détail des prestations estimées (FCFA)" />
        <BillingSheetTable
          items={devis.items}
          subtotalFcfa={devis.subtotalFcfa}
          coverageRate={devis.coverageRate}
          insuranceShareFcfa={devis.insuranceShareFcfa}
          patientShareFcfa={devis.patientShareFcfa}
        />
      </div>

      {devis.notes && (
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
          <p className="text-xs font-semibold text-slate-600">Observations</p>
          <p className="mt-1 text-slate-800 whitespace-pre-wrap">{devis.notes}</p>
        </div>
      )}

      <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 text-xs text-slate-600">
        <div>
          <p className="font-semibold text-[#0B2239]">Bon pour accord (Patient / Tuteur)</p>
          <div className="mt-1.5 h-16 border border-slate-300 rounded-md" />
        </div>
        <div className="sm:text-right">
          <p className="font-semibold text-[#0B2239]">Cachet Accueil / Caisse</p>
          <div className="mt-1.5 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function FactureSheetBody({ facture, patient }: { facture: Facture; patient?: Patient }) {
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identification & Règlement" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {facture.patientName} · <span className="font-mono">{facture.patientCode}</span>
            </p>
            {patient?.phone && <p className="text-xs text-slate-600">{patient.phone}</p>}
          </div>
          <div>
            <p className="text-xs text-slate-500">Date d’émission &amp; Statut</p>
            <p className="font-semibold text-emerald-800">
              {formatDateFr(facture.issuedDate)} · {PAYMENT_STATUS_LABELS[facture.paymentStatus]}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Assurance</p>
            <p className="font-medium text-slate-900">
              {facture.insuranceProvider || 'Aucune'} ({facture.coverageRate} %)
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Mode de règlement</p>
            <p className="font-medium text-slate-900">
              {PAYMENT_METHOD_LABELS[facture.paymentMethod]}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Prestations facturées (FCFA)" />
        <BillingSheetTable
          items={facture.items}
          subtotalFcfa={facture.subtotalFcfa}
          coverageRate={facture.coverageRate}
          insuranceShareFcfa={facture.insuranceShareFcfa}
          patientShareFcfa={facture.patientShareFcfa}
          amountPaidFcfa={facture.amountPaidFcfa}
          balanceDueFcfa={facture.balanceDueFcfa}
        />
      </div>

      {facture.notes && (
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
          <p className="text-xs font-semibold text-slate-600">Notes de caisse</p>
          <p className="mt-1 text-slate-800 whitespace-pre-wrap">{facture.notes}</p>
        </div>
      )}

      <div className="pt-2 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs text-slate-600">
        <span>Émise par : {facture.createdByName}</span>
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">Cachet Caisse &amp; Signature</p>
          <div className="mt-1.5 w-full sm:w-52 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function OrdonnanceSheetBody({
  ordonnance,
  patient,
}: {
  ordonnance: Ordonnance;
  patient?: Patient;
}) {
  const age = patient ? computeAge(patient.dateOfBirth) : null;

  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Prescripteur & Patient" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Médecin prescripteur</p>
            <p className="font-semibold text-teal-800">{ordonnance.doctorName}</p>
            <p className="text-xs font-mono text-slate-500">
              N° Ordre : {ordonnance.doctorRegNumber}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Date de prescription</p>
            <p className="font-medium text-slate-900">
              {formatDateFr(ordonnance.prescribedDate)}
            </p>
          </div>
          <div className="sm:col-span-2 pt-2 border-t border-[#DDE7EA]">
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {ordonnance.patientName} ·{' '}
              <span className="font-mono">{ordonnance.patientCode}</span>
              {age !== null ? ` · ${age} ans` : ''}
            </p>
          </div>
        </div>
      </div>

      {patient && patient.allergies.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-900">
          <span className="font-bold">Vigilance allergies :</span> {patient.allergies.join(', ')}
        </div>
      )}

      <div className="space-y-3">
        <SheetSectionTitle title="Médicaments prescrits & Posologie" />
        <div className="space-y-2.5">
          {ordonnance.medications.map((med, idx) => (
            <div
              key={`${med.drugName}-${idx}`}
              className="border border-[#DDE7EA] rounded-lg p-3.5 bg-[#F9FCFC]"
            >
              <div className="flex items-start justify-between gap-4">
                <p className="font-bold text-[#0B2239]">
                  {idx + 1}. {med.drugName}
                </p>
                <span className="font-mono text-xs font-bold text-teal-800 shrink-0">
                  {med.dosage}
                </span>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-slate-700">
                Posologie : <strong>{med.frequency}</strong> · Durée :{' '}
                <strong>{med.duration}</strong>
              </p>
              {med.instructions && (
                <p className="mt-1 text-xs text-slate-600">Instructions : {med.instructions}</p>
              )}
            </div>
          ))}
        </div>
      </div>

      {ordonnance.recommendations && (
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-white">
          <p className="text-xs font-semibold text-slate-600">
            Recommandations &amp; Conduite à tenir
          </p>
          <p className="mt-1 text-slate-800 whitespace-pre-wrap">{ordonnance.recommendations}</p>
        </div>
      )}

      <div className="pt-2 flex items-end justify-end text-xs text-slate-600">
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">
            Signature &amp; Cachet : {ordonnance.doctorName}
          </p>
          <div className="mt-1.5 w-full sm:w-56 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function ConsultationSheetBody({
  consultation,
  patient,
}: {
  consultation: MedicalConsultation;
  patient?: Patient;
}) {
  const age = patient ? computeAge(patient.dateOfBirth) : null;
  const v = consultation.vitals;

  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identification & Praticien" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {consultation.patientName} ·{' '}
              <span className="font-mono">{consultation.patientCode}</span>
              {age !== null ? ` · ${age} ans` : ''}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Date de consultation</p>
            <p className="font-medium text-slate-900">
              {formatDateFr(consultation.consultationDate)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Praticien référent</p>
            <p className="font-semibold text-teal-800">{consultation.doctorName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Saisie clinique</p>
            <p className="font-medium text-slate-900">{consultation.recordedByName}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Constantes vitales mesurées" />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC] text-xs font-mono tabular-nums">
          <div>
            <p className="text-slate-500 font-sans">Température</p>
            <p className="font-bold text-[#0B2239] mt-0.5">{v.temperatureC} °C</p>
          </div>
          <div>
            <p className="text-slate-500 font-sans">Tension artérielle</p>
            <p className="font-bold text-[#0B2239] mt-0.5">{v.bloodPressure || '—'}</p>
          </div>
          <div>
            <p className="text-slate-500 font-sans">Fréquence cardiaque</p>
            <p className="font-bold text-[#0B2239] mt-0.5">{v.heartRateBpm} bpm</p>
          </div>
          <div>
            <p className="text-slate-500 font-sans">Poids</p>
            <p className="font-bold text-[#0B2239] mt-0.5">{v.weightKg} kg</p>
          </div>
          <div>
            <p className="text-slate-500 font-sans">Taille</p>
            <p className="font-bold text-[#0B2239] mt-0.5">{v.heightCm} cm</p>
          </div>
          <div>
            <p className="text-slate-500 font-sans">Saturation SpO2</p>
            <p className="font-bold text-[#0B2239] mt-0.5">{v.spo2Percent} %</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Motif, Examen & Conduite Médicale" />
        <div className="space-y-3 border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
          <div>
            <p className="text-xs text-slate-500">Motif de consultation</p>
            <p className="mt-0.5 font-semibold text-[#0B2239]">{consultation.chiefComplaint}</p>
          </div>
          {consultation.clinicalExam && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Examen clinique</p>
              <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
                {consultation.clinicalExam}
              </p>
            </div>
          )}
          {consultation.diagnosis && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Diagnostic retenu</p>
              <p className="mt-0.5 font-semibold text-[#0B2239] whitespace-pre-wrap">
                {consultation.diagnosis}
              </p>
            </div>
          )}
          {consultation.examsRequested && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Examens complémentaires demandés</p>
              <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
                {consultation.examsRequested}
              </p>
            </div>
          )}
          {consultation.treatmentPlan && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Traitement &amp; Conduite à tenir</p>
              <p className="mt-0.5 text-slate-800 whitespace-pre-wrap">
                {consultation.treatmentPlan}
              </p>
            </div>
          )}
          {consultation.nextAppointmentDate && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Prochain contrôle conseillé</p>
              <p className="mt-0.5 font-medium text-teal-800">
                {formatDateFr(consultation.nextAppointmentDate)}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="pt-2 flex items-end justify-end text-xs text-slate-600">
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">
            Signature &amp; Cachet : {consultation.doctorName}
          </p>
          <div className="mt-1.5 w-full sm:w-56 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function GatePassSheetBody({ entry }: { entry: GateEntry }) {
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identité & Orientation (Sans donnée médicale)" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Nom complet</p>
            <p className="font-semibold text-[#0B2239]">{entry.visitorName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Catégorie</p>
            <p className="font-medium text-slate-900">{VISITOR_TYPE_LABELS[entry.visitorType]}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Téléphone</p>
            <p className="font-medium text-slate-900">{entry.phone || 'Non renseigné'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Pièce d’identité</p>
            <p className="font-mono text-slate-900">{entry.idNumber || 'Non renseignée'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Service / Destination</p>
            <p className="font-semibold text-teal-800">{entry.destination}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Badge remis</p>
            <p className="font-mono font-bold text-[#0B2239]">{entry.badgeNumber || 'Aucun'}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Horodatage Entrée / Sortie" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC]">
          <div>
            <p className="text-xs text-slate-500">Heure d’entrée</p>
            <p className="font-mono text-slate-900">{formatTimestampDateTime(entry.entryAt)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Heure de sortie</p>
            <p className="font-mono text-slate-900">
              {entry.status === 'sorti'
                ? formatTimestampDateTime(entry.exitAt)
                : 'Présent dans l’enceinte'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Durée de présence</p>
            <p className="font-mono font-semibold text-[#0B2239]">
              {entry.status === 'sorti'
                ? formatDurationMinutes(entry.durationMinutes)
                : 'En cours'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Agent guérite</p>
            <p className="font-medium text-slate-900">{entry.recordedByName}</p>
          </div>
        </div>
      </div>

      {entry.notes && (
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-white">
          <p className="text-xs font-semibold text-slate-600">Observations guérite</p>
          <p className="mt-1 text-slate-800 whitespace-pre-wrap">{entry.notes}</p>
        </div>
      )}

      <div className="pt-2 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs text-slate-600">
        <span>Document de contrôle accès sans information médicale.</span>
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">Visa poste de guérite</p>
          <div className="mt-1.5 w-full sm:w-48 h-14 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function LabExamSheetBody({ exam, patient }: { exam: LabExam; patient?: Patient }) {
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Patient & Prescripteur" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {exam.patientName} <span className="font-mono text-xs text-slate-500">({exam.patientCode})</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Date de demande</p>
            <p className="font-medium text-slate-900">{formatDateFr(exam.requestedDate)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Âge / Téléphone</p>
            <p className="font-medium text-slate-900">
              {patient ? `${computeAge(patient.dateOfBirth)} · ${patient.phone || '—'}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Médecin prescripteur</p>
            <p className="font-semibold text-teal-800">{exam.doctorName}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Examen & Résultats Biologiques" />
        <div className="border border-[#DDE7EA] rounded-lg p-4 space-y-3 bg-[#F9FCFC]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <p className="text-xs text-slate-500">Examen</p>
              <p className="font-semibold text-[#0B2239]">{exam.examName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Catégorie / Prélèvement</p>
              <p className="font-medium text-slate-800">
                {LAB_CATEGORY_LABELS[exam.category]} · {exam.sampleType || 'Standard'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Statut &amp; Interprétation</p>
              <p className="font-semibold text-teal-800">
                {LAB_STATUS_LABELS[exam.status]} · {LAB_INTERPRETATION_LABELS[exam.interpretation]}
              </p>
            </div>
          </div>

          {exam.resultSummary && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Résultats saisis</p>
              <p className="mt-1 text-slate-900 whitespace-pre-wrap">{exam.resultSummary}</p>
            </div>
          )}

          {exam.referenceRange && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Valeurs de référence</p>
              <p className="mt-1 text-slate-700 whitespace-pre-wrap">{exam.referenceRange}</p>
            </div>
          )}

          <div className="pt-2 border-t border-[#DDE7EA] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>Tarif indicatif : {formatFcfa(exam.priceFcfa)}</span>
            <span>
              {exam.completedDate ? `Résultat le ${formatDateFr(exam.completedDate)}` : 'Analyse en cours'}
            </span>
          </div>
        </div>
      </div>

      <div className="pt-2 flex items-end justify-end text-xs text-slate-600">
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">
            Validation laboratoire : {exam.performedByName || exam.recordedByName}
          </p>
          <div className="mt-1.5 w-full sm:w-56 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function HospitalizationSheetBody({
  stay,
  patient,
}: {
  stay: Hospitalization;
  patient?: Patient;
}) {
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Patient & Affectation Lit" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="font-semibold text-[#0B2239]">
              {stay.patientName} <span className="font-mono text-xs text-slate-500">({stay.patientCode})</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Statut du séjour</p>
            <p className="font-semibold text-teal-800">{HOSPITALIZATION_STATUS_LABELS[stay.status]}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Service / Unité</p>
            <p className="font-medium text-slate-900">{stay.ward}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Chambre &amp; Lit</p>
            <p className="font-mono font-semibold text-[#0B2239]">
              Chambre {stay.roomNumber} · Lit {stay.bedNumber}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Date d’entrée</p>
            <p className="font-medium text-slate-900">{formatDateFr(stay.admissionDate)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Sortie prévue / effective</p>
            <p className="font-medium text-slate-900">
              {stay.dischargeDate
                ? formatDateFr(stay.dischargeDate)
                : stay.expectedDischargeDate
                  ? `Prévue le ${formatDateFr(stay.expectedDischargeDate)}`
                  : 'Séjour en cours'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Médecin responsable</p>
            <p className="font-semibold text-[#0B2239]">{stay.doctorName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Tarif journalier chambre/lit</p>
            <p className="font-mono font-semibold text-slate-900">
              {formatFcfa(stay.dailyRateFcfa)} / jour
            </p>
          </div>
        </div>
      </div>

      {patient?.insuranceProvider && (
        <div className="border border-[#DDE7EA] rounded-lg p-3.5 text-xs flex flex-wrap items-center justify-between gap-3 bg-white">
          <span className="text-slate-600">
            Assurance : <strong className="text-slate-900">{patient.insuranceProvider}</strong> ({patient.coverageRate}%)
          </span>
          <span className="text-slate-600">
            Contact urgence : <strong className="text-slate-900">{patient.emergencyContactPhone || patient.emergencyContactName || '—'}</strong>
          </span>
        </div>
      )}

      <div className="space-y-3">
        <SheetSectionTitle title="Motif & Suivi de Séjour" />
        <div className="border border-[#DDE7EA] rounded-lg p-4 space-y-3 bg-[#F9FCFC]">
          <div>
            <p className="text-xs text-slate-500">Motif d’hospitalisation</p>
            <p className="mt-1 text-slate-900 whitespace-pre-wrap">{stay.admissionReason}</p>
          </div>
          {stay.dischargeSummary && (
            <div className="pt-2 border-t border-[#DDE7EA]">
              <p className="text-xs text-slate-500">Résumé clinique &amp; Décision de sortie</p>
              <p className="mt-1 text-slate-900 whitespace-pre-wrap">{stay.dischargeSummary}</p>
            </div>
          )}
        </div>
      </div>

      <div className="pt-2 flex items-end justify-end text-xs text-slate-600">
        <div className="w-full sm:w-auto sm:text-right">
          <p className="font-semibold text-[#0B2239]">Visa médical : {stay.doctorName}</p>
          <div className="mt-1.5 w-full sm:w-56 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function CashReceiptSheetBody({
  transaction,
  facture,
  patient,
}: {
  transaction: CashTransaction;
  facture?: Facture;
  patient?: Patient;
}) {
  const isCancelled = transaction.status === 'annule';
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identification du règlement (FCFA)" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Patient / Bénéficiaire</p>
            <p className="font-semibold text-[#0B2239]">
              {transaction.patientName || transaction.payerName}
              {transaction.patientCode && (
                <span className="font-mono text-xs text-slate-500"> · {transaction.patientCode}</span>
              )}
            </p>
            {patient?.phone && <p className="text-xs text-slate-600">{patient.phone}</p>}
          </div>
          <div>
            <p className="text-xs text-slate-500">Payeur / Déposant</p>
            <p className="font-medium text-slate-900">{transaction.payerName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Nature &amp; Origine</p>
            <p className="font-semibold text-teal-800">
              {CASH_TRANSACTION_TYPE_LABELS[transaction.transactionType]} ·{' '}
              {CASH_SOURCE_TYPE_LABELS[transaction.sourceType]}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Mode &amp; Référence</p>
            <p className="font-medium text-slate-900">
              {PAYMENT_METHOD_LABELS[transaction.paymentMethod]}
              {transaction.referenceNumber ? ` · Réf. ${transaction.referenceNumber}` : ''}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Horodatage caisse</p>
            <p className="font-mono text-xs text-slate-900">
              {transaction.createdAt
                ? formatTimestampDateTime(transaction.createdAt)
                : formatDateFr(transaction.sessionDate)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Caissier(ère)</p>
            <p className="font-medium text-slate-900">{transaction.cashierName}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Prestation & Montant encaissé" />
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC] space-y-3">
          <div>
            <p className="text-xs text-slate-500">Objet du règlement</p>
            <p className="mt-0.5 font-semibold text-[#0B2239]">{transaction.description}</p>
          </div>

          <div
            className={`rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3 ${
              isCancelled
                ? 'bg-red-50/80 border-red-200 text-red-900'
                : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
            }`}
          >
            <span className="text-xs font-semibold">
              {isCancelled
                ? 'REÇU ANNULÉ (non comptabilisé en caisse)'
                : transaction.transactionType === 'encaissement'
                  ? 'Montant net encaissé en caisse (FCFA)'
                  : 'Montant sorti / remboursé (FCFA)'}
            </span>
            <span className="text-xl font-bold font-mono tabular-nums">
              {formatFcfa(transaction.amountFcfa)}
            </span>
          </div>

          {facture && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#DDE7EA] text-xs">
              <div>
                <p className="text-slate-500">Facture liée</p>
                <p className="font-mono font-semibold text-[#0B2239]">
                  {facture.invoiceNumber} ({PAYMENT_STATUS_LABELS[facture.paymentStatus]})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Total payé sur facture</p>
                <p className="font-mono font-semibold text-emerald-700">
                  {formatFcfa(facture.amountPaidFcfa)} / {formatFcfa(facture.patientShareFcfa)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Reste dû sur facture</p>
                <p
                  className={`font-mono font-bold ${
                    facture.balanceDueFcfa > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatFcfa(facture.balanceDueFcfa)}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {transaction.notes && (
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-white">
          <p className="text-xs font-semibold text-slate-600">Observations de caisse</p>
          <p className="mt-1 text-slate-800 whitespace-pre-wrap">{transaction.notes}</p>
        </div>
      )}

      {isCancelled && (
        <div className="rounded-lg border border-red-200 bg-red-50/80 p-4 text-xs text-red-900">
          <p className="font-bold">Motif d’annulation :</p>
          <p className="mt-1">{transaction.cancelledReason || 'Annulé au journal de caisse.'}</p>
        </div>
      )}

      <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 text-xs text-slate-600">
        <div>
          <p className="font-semibold text-[#0B2239]">Signature Payeur / Patient</p>
          <div className="mt-1.5 h-16 border border-slate-300 rounded-md" />
        </div>
        <div className="sm:text-right">
          <p className="font-semibold text-[#0B2239]">
            Visa Caisse : {transaction.cashierName}
          </p>
          <div className="mt-1.5 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

function CashSessionSheetBody({
  session,
  transactions,
}: {
  session: CashSession;
  transactions: CashTransaction[];
}) {
  return (
    <>
      <div className="space-y-3">
        <SheetSectionTitle title="Identification de la session de caisse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#DDE7EA] rounded-lg p-4">
          <div>
            <p className="text-xs text-slate-500">Date comptable &amp; Statut</p>
            <p className="font-semibold text-[#0B2239]">
              {formatDateFr(session.sessionDate)} · {CASH_SESSION_STATUS_LABELS[session.status]}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Caissier d’ouverture</p>
            <p className="font-semibold text-teal-800">{session.cashierName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Ouverture de caisse</p>
            <p className="font-mono text-xs text-slate-900">
              {formatTimestampDateTime(session.openedAt)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Clôture &amp; Validation</p>
            <p className="font-mono text-xs text-slate-900">
              {session.closedAt
                ? `${formatTimestampDateTime(session.closedAt)} (${session.closedByName || '—'})`
                : 'Session en cours'}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title="Synthèse des flux & contrôle d’espèces (FCFA)" />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC] text-xs">
          <div>
            <p className="text-slate-500">Fond de caisse initial</p>
            <p className="font-mono tabular-nums font-bold text-[#0B2239] mt-0.5">
              {formatFcfa(session.openingFloatFcfa)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Encaissements Espèces</p>
            <p className="font-mono tabular-nums font-bold text-emerald-700 mt-0.5">
              {formatFcfa(session.cashInFcfa)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Mobile Money</p>
            <p className="font-mono tabular-nums font-bold text-sky-700 mt-0.5">
              {formatFcfa(session.mobileMoneyInFcfa)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Carte bancaire</p>
            <p className="font-mono tabular-nums font-bold text-indigo-700 mt-0.5">
              {formatFcfa(session.cardInFcfa)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Prise en charge Assurance</p>
            <p className="font-mono tabular-nums font-bold text-slate-800 mt-0.5">
              {formatFcfa(session.insuranceBilledFcfa)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Sorties / Remboursements</p>
            <p className="font-mono tabular-nums font-bold text-red-700 mt-0.5">
              {formatFcfa(session.cashOutFcfa)}
            </p>
          </div>
          <div className="pt-2 border-t border-[#DDE7EA]">
            <p className="text-slate-500">Espèces attendues</p>
            <p className="font-mono tabular-nums font-bold text-[#0B2239] mt-0.5">
              {formatFcfa(session.expectedCashFcfa)}
            </p>
          </div>
          <div className="pt-2 border-t border-[#DDE7EA]">
            <p className="text-slate-500">Espèces comptées</p>
            <p className="font-mono tabular-nums font-bold text-[#0B2239] mt-0.5">
              {session.status === 'cloturee' ? formatFcfa(session.countedCashFcfa) : '—'}
            </p>
          </div>
          <div className="pt-2 border-t border-[#DDE7EA]">
            <p className="text-slate-500">Écart constaté</p>
            <p
              className={`font-mono tabular-nums font-bold mt-0.5 ${
                session.varianceFcfa === 0
                  ? 'text-emerald-700'
                  : session.varianceFcfa > 0
                    ? 'text-sky-700'
                    : 'text-red-700'
              }`}
            >
              {session.status === 'cloturee'
                ? `${session.varianceFcfa > 0 ? '+' : ''}${formatFcfa(session.varianceFcfa)}`
                : '—'}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <SheetSectionTitle title={`Journal des mouvements (${transactions.length})`} />
        {transactions.length === 0 ? (
          <div className="border border-[#DDE7EA] rounded-lg p-4 text-xs text-slate-500">
            Aucun mouvement enregistré sur cette session.
          </div>
        ) : (
          <div className="border border-[#DDE7EA] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0B2239] text-white">
                  <th className="py-2 px-3">Reçu</th>
                  <th className="py-2 px-3">Payeur / Description</th>
                  <th className="py-2 px-3">Mode</th>
                  <th className="py-2 px-3 text-right">Montant FCFA</th>
                  <th className="py-2 px-3">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {transactions.map((tx) => (
                  <tr
                    key={tx.id}
                    className={tx.status === 'annule' ? 'bg-red-50/40 text-slate-400 line-through' : ''}
                  >
                    <td className="py-2 px-3 font-mono font-semibold text-[#0B2239] whitespace-nowrap">
                      {tx.receiptNumber}
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-medium text-slate-900">{tx.payerName}</span> ·{' '}
                      <span>{tx.description}</span>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {tx.transactionType === 'encaissement' ? '+' : '-'}
                      {Math.round(tx.amountFcfa).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {tx.status === 'annule' ? 'Annulé' : 'Valide'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(session.openingNotes || session.closingNotes) && (
        <div className="border border-[#DDE7EA] rounded-lg p-4 bg-[#F9FCFC] text-xs space-y-2">
          {session.openingNotes && (
            <p>
              <strong className="text-slate-600">Notes d’ouverture :</strong> {session.openingNotes}
            </p>
          )}
          {session.closingNotes && (
            <p>
              <strong className="text-slate-600">Observations de clôture :</strong>{' '}
              {session.closingNotes}
            </p>
          )}
        </div>
      )}

      <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 text-xs text-slate-600">
        <div>
          <p className="font-semibold text-[#0B2239]">Signature Caissier(ère)</p>
          <div className="mt-1.5 h-16 border border-slate-300 rounded-md" />
        </div>
        <div className="sm:text-right">
          <p className="font-semibold text-[#0B2239]">Visa Direction / Contrôle</p>
          <div className="mt-1.5 h-16 border border-slate-300 rounded-md" />
        </div>
      </div>
    </>
  );
}

