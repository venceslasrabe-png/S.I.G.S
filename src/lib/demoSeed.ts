import { doc, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { recordAuditLog } from './audit';
import { clampString, sanitizeId } from './formatters';
import { ActiveRole } from '../types/clinic';

export async function seedFictionalClinicData(params: {
  clinicId: string;
  clinicName: string;
  city: string;
  actor: {
    uid: string;
    name: string;
    role: ActiveRole;
  };
}): Promise<void> {
  const clinicId = sanitizeId(params.clinicId);
  const cleanCity = clampString(params.city, 80) || 'Brazzaville';
  const cleanClinicName = clampString(params.clinicName, 120) || 'Centre de Santé';
  const { actor } = params;
  const now = Date.now();

  // 1. Médecins fictifs (commit en premier pour satisfaire exists(doctors/...) sur patients)
  const doctors = [
    {
      id: 'doc-moukouyou',
      fullName: 'Dr. Serge Moukouyou',
      specialty: 'Médecine générale',
      registrationNumber: 'ONMC-CG-1842',
      phone: '+242 06 614 28 10',
      consultationFeeFcfa: 10000,
      availability: 'disponible',
      linkedUserId: '',
    },
    {
      id: 'doc-ndinga',
      fullName: 'Dr. Mireille Ndinga',
      specialty: 'Pédiatrie',
      registrationNumber: 'ONMC-CG-2091',
      phone: '+242 05 538 71 44',
      consultationFeeFcfa: 12500,
      availability: 'en_consultation',
      linkedUserId: '',
    },
    {
      id: 'doc-makaya',
      fullName: 'Dr. Arsène Makaya',
      specialty: 'Gynécologie-Obstétrique',
      registrationNumber: 'ONMC-CG-1576',
      phone: '+242 06 892 15 39',
      consultationFeeFcfa: 15000,
      availability: 'disponible',
      linkedUserId: '',
    },
  ];

  try {
    const batchDoctors = writeBatch(db);
    for (const d of doctors) {
      batchDoctors.set(doc(db, 'clinics', clinicId, 'doctors', d.id), {
        fullName: d.fullName,
        specialty: d.specialty,
        registrationNumber: d.registrationNumber,
        phone: d.phone,
        consultationFeeFcfa: d.consultationFeeFcfa,
        availability: d.availability,
        linkedUserId: d.linkedUserId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batchDoctors.update(doc(db, 'clinics', clinicId), {
      demoSeeded: true,
      updatedAt: serverTimestamp(),
    });
    await batchDoctors.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/doctors`);
  }

  // 2. Patients fictifs (chaque médecin suit au moins 2 patients, contexte République du Congo)
  const patients = [
    {
      id: 'pat-001',
      patientCode: 'PAT-2026-001',
      firstName: 'Chancel',
      lastName: 'Mabiala',
      fullName: 'Chancel Mabiala',
      dateOfBirth: '1986-04-12',
      gender: 'M',
      phone: '+242 06 412 80 19',
      address: `Quartier Poto-Poto, Avenue de la Paix, ${cleanCity}`,
      emergencyContactName: 'Nadège Mabiala',
      emergencyContactPhone: '+242 06 412 80 20',
      insuranceProvider: 'CAMU Congo',
      insurancePolicyNumber: 'CAMU-CG-884120',
      coverageRate: 80,
      allergies: ['Pénicilline'],
      primaryDoctorId: 'doc-moukouyou',
      primaryDoctorName: 'Dr. Serge Moukouyou',
      medical: {
        bloodGroup: 'O+',
        chronicConditions: 'Hypertension artérielle légère contrôlée',
        currentDiagnosis: 'Syndrome grippal saisonnier, suivi tensionnel',
        clinicalNotes: 'Traitement antipyrétique prescrit. Contrôle tensionnel dans 10 jours.',
        lastConsultationDate: '2026-12-10',
      },
    },
    {
      id: 'pat-002',
      patientCode: 'PAT-2026-002',
      firstName: 'Clarisse',
      lastName: 'Bantsimba',
      fullName: 'Clarisse Bantsimba',
      dateOfBirth: '1993-09-23',
      gender: 'F',
      phone: '+242 05 719 33 04',
      address: `Quartier Bacongo, Rue Mbemba, ${cleanCity}`,
      emergencyContactName: 'Gildas Bantsimba',
      emergencyContactPhone: '+242 05 719 33 05',
      insuranceProvider: 'AGC Santé',
      insurancePolicyNumber: 'AGC-CG-302914',
      coverageRate: 75,
      allergies: ['Sulfamides', 'Arachides'],
      primaryDoctorId: 'doc-makaya',
      primaryDoctorName: 'Dr. Arsène Makaya',
      medical: {
        bloodGroup: 'A+',
        chronicConditions: 'Aucune pathologie chronique connue',
        currentDiagnosis: 'Consultation prénatale (2e trimestre)',
        clinicalNotes: 'Bilan sanguin satisfaisant, supplémentation en fer et acide folique.',
        lastConsultationDate: '2026-12-11',
      },
    },
    {
      id: 'pat-003',
      patientCode: 'PAT-2026-003',
      firstName: 'Kévin',
      lastName: 'Ngoma',
      fullName: 'Kévin Ngoma',
      dateOfBirth: '2020-02-15',
      gender: 'M',
      phone: '+242 06 903 14 55',
      address: `Quartier Moungali, Rue Mbochis, ${cleanCity}`,
      emergencyContactName: 'Solange Ngoma',
      emergencyContactPhone: '+242 06 903 14 56',
      insuranceProvider: 'NSIA Santé Congo',
      insurancePolicyNumber: 'NSIA-CG-550192',
      coverageRate: 70,
      allergies: [],
      primaryDoctorId: 'doc-ndinga',
      primaryDoctorName: 'Dr. Mireille Ndinga',
      medical: {
        bloodGroup: 'B+',
        chronicConditions: 'Asthme léger intermittent',
        currentDiagnosis: 'Bronchiolite modérée en amélioration',
        clinicalNotes: 'Nébulisation effectuée. Carnet vaccinal à jour.',
        lastConsultationDate: '2026-12-09',
      },
    },
    {
      id: 'pat-004',
      patientCode: 'PAT-2026-004',
      firstName: 'Josiane',
      lastName: 'Loubaki',
      fullName: 'Josiane Loubaki',
      dateOfBirth: '1978-11-03',
      gender: 'F',
      phone: '+242 06 544 12 80',
      address: `Quartier Ouenzé, Avenue des Trois Francs, ${cleanCity}`,
      emergencyContactName: 'Patrick Loubaki',
      emergencyContactPhone: '+242 06 544 12 81',
      insuranceProvider: 'ASCOMA Congo',
      insurancePolicyNumber: 'ASC-CG-771204',
      coverageRate: 90,
      allergies: ['Aspirine'],
      primaryDoctorId: 'doc-moukouyou',
      primaryDoctorName: 'Dr. Serge Moukouyou',
      medical: {
        bloodGroup: 'AB+',
        chronicConditions: 'Diabète type 2 équilibré',
        currentDiagnosis: 'Bilan trimestriel HbA1c stable à 6,7 %',
        clinicalNotes: 'Poursuite metformine 850 mg. Conseils diététiques rappelés.',
        lastConsultationDate: '2026-12-08',
      },
    },
    {
      id: 'pat-005',
      patientCode: 'PAT-2026-005',
      firstName: 'Grâce',
      lastName: 'Okombi',
      fullName: 'Grâce Okombi',
      dateOfBirth: '2022-06-19',
      gender: 'F',
      phone: '+242 05 321 43 92',
      address: `Quartier Talangaï, Secteur 4, ${cleanCity}`,
      emergencyContactName: 'Hervé Okombi',
      emergencyContactPhone: '+242 05 321 43 93',
      insuranceProvider: 'Aucune',
      insurancePolicyNumber: '',
      coverageRate: 0,
      allergies: ['Iode'],
      primaryDoctorId: 'doc-ndinga',
      primaryDoctorName: 'Dr. Mireille Ndinga',
      medical: {
        bloodGroup: 'O-',
        chronicConditions: 'Aucun antécédent chronique',
        currentDiagnosis: 'Contrôle pédiatrique et rappel vaccinal',
        clinicalNotes: 'Courbe staturo-pondérale normale. Prochain contrôle dans 3 mois.',
        lastConsultationDate: '2026-12-07',
      },
    },
    {
      id: 'pat-006',
      patientCode: 'PAT-2026-006',
      firstName: 'Brice',
      lastName: 'Massamba',
      fullName: 'Brice Massamba',
      dateOfBirth: '1990-07-28',
      gender: 'M',
      phone: '+242 06 815 34 01',
      address: `Quartier Mpila, Avenue de l’Indépendance, ${cleanCity}`,
      emergencyContactName: 'Chantal Massamba',
      emergencyContactPhone: '+242 06 815 34 02',
      insuranceProvider: 'ARC Assurance Congo',
      insurancePolicyNumber: 'ARC-CG-914023',
      coverageRate: 85,
      allergies: ['Latex'],
      primaryDoctorId: 'doc-makaya',
      primaryDoctorName: 'Dr. Arsène Makaya',
      medical: {
        bloodGroup: 'A-',
        chronicConditions: 'Migraine ophtalmique épisodique',
        currentDiagnosis: 'Suivi médecine préventive et bilan annuel',
        clinicalNotes: 'Constantes normales. Aucun signe d’alerte.',
        lastConsultationDate: '2026-12-06',
      },
    },
  ];

  try {
    const batchPatients = writeBatch(db);
    for (const p of patients) {
      const { medical, ...adminData } = p;
      batchPatients.set(doc(db, 'clinics', clinicId, 'patients', p.id), {
        ...adminData,
        createdByUid: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batchPatients.commit();

    const batchMedical = writeBatch(db);
    for (const p of patients) {
      batchMedical.set(doc(db, 'clinics', clinicId, 'patientMedical', p.id), {
        patientId: p.id,
        ...p.medical,
        updatedByUid: actor.uid,
        updatedByName: actor.name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batchMedical.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/patients`);
  }

  // 3. Passages Guérite fictifs (non médicaux)
  const gateEntries = [
    {
      id: 'gate-demo-1',
      visitorName: 'Chancel Mabiala',
      visitorType: 'patient',
      phone: '+242 06 412 80 19',
      idNumber: 'CNI-CG-882910',
      destination: 'Accueil principal',
      badgeNumber: 'G-014',
      status: 'present',
      entryAt: Timestamp.fromMillis(now - 24 * 60000),
      exitAt: null,
      durationMinutes: null,
      notes: 'Rendez-vous matinal',
    },
    {
      id: 'gate-demo-2',
      visitorName: 'Solange Ngoma',
      visitorType: 'accompagnant',
      phone: '+242 06 903 14 56',
      idNumber: 'CNI-CG-441022',
      destination: 'Salle d’attente Pédiatrie',
      badgeNumber: 'G-015',
      status: 'present',
      entryAt: Timestamp.fromMillis(now - 68 * 60000),
      exitAt: null,
      durationMinutes: null,
      notes: 'Accompagne son enfant',
    },
    {
      id: 'gate-demo-3',
      visitorName: 'Rodrigue Mouandza',
      visitorType: 'fournisseur',
      phone: '+242 05 215 00 84',
      idNumber: 'PERM-1092',
      destination: 'Pharmacie / Magasin',
      badgeNumber: 'F-003',
      status: 'sorti',
      entryAt: Timestamp.fromMillis(now - 140 * 60000),
      exitAt: Timestamp.fromMillis(now - 95 * 60000),
      durationMinutes: 45,
      notes: 'Livraison de solutés stériles',
    },
    {
      id: 'gate-demo-4',
      visitorName: 'Clarisse Bantsimba',
      visitorType: 'patient',
      phone: '+242 05 719 33 04',
      idNumber: 'ATT-20391',
      destination: 'Caisse & Facturation',
      badgeNumber: 'G-012',
      status: 'sorti',
      entryAt: Timestamp.fromMillis(now - 190 * 60000),
      exitAt: Timestamp.fromMillis(now - 138 * 60000),
      durationMinutes: 52,
      notes: 'Sortie enregistrée après règlement en FCFA',
    },
  ];

  try {
    const batchGate = writeBatch(db);
    for (const g of gateEntries) {
      batchGate.set(doc(db, 'clinics', clinicId, 'gateEntries', g.id), {
        visitorName: g.visitorName,
        visitorType: g.visitorType,
        phone: g.phone,
        idNumber: g.idNumber,
        destination: g.destination,
        badgeNumber: g.badgeNumber,
        status: g.status,
        entryAt: g.entryAt,
        exitAt: g.exitAt,
        durationMinutes: g.durationMinutes,
        recordedByUid: actor.uid,
        recordedByName: actor.name,
        exitByUid: g.status === 'sorti' ? actor.uid : null,
        notes: g.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batchGate.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/gateEntries`);
  }

  // 4. Devis, Factures & Ordonnances fictifs (FCFA, République du Congo)
  try {
    const batchBilling = writeBatch(db);
    batchBilling.set(doc(db, 'clinics', clinicId, 'devis', 'dev-demo-1'), {
      quoteNumber: 'DEV-2026-001',
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      insuranceProvider: 'CAMU Congo',
      coverageRate: 80,
      items: [
        {
          label: 'Consultation médecine générale',
          category: 'consultation',
          quantity: 1,
          unitPriceFcfa: 10000,
          totalFcfa: 10000,
        },
        {
          label: 'Bilan tensionnel & ECG de repos',
          category: 'examen',
          quantity: 1,
          unitPriceFcfa: 15000,
          totalFcfa: 15000,
        },
      ],
      subtotalFcfa: 25000,
      insuranceShareFcfa: 20000,
      patientShareFcfa: 5000,
      status: 'accepte',
      validUntil: '2026-12-31',
      notes: 'Devis validé avec prise en charge CAMU Congo à 80 %.',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchBilling.set(doc(db, 'clinics', clinicId, 'devis', 'dev-demo-2'), {
      quoteNumber: 'DEV-2026-002',
      patientId: 'pat-002',
      patientCode: 'PAT-2026-002',
      patientName: 'Clarisse Bantsimba',
      insuranceProvider: 'AGC Santé',
      coverageRate: 75,
      items: [
        {
          label: 'Consultation prénatale spécialisée',
          category: 'consultation',
          quantity: 1,
          unitPriceFcfa: 15000,
          totalFcfa: 15000,
        },
        {
          label: 'Échographie obstétricale T2',
          category: 'examen',
          quantity: 1,
          unitPriceFcfa: 25000,
          totalFcfa: 25000,
        },
      ],
      subtotalFcfa: 40000,
      insuranceShareFcfa: 30000,
      patientShareFcfa: 10000,
      status: 'valide',
      validUntil: '2026-12-31',
      notes: 'Valable 15 jours pour bilan prénatal.',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchBilling.set(doc(db, 'clinics', clinicId, 'factures', 'fac-demo-1'), {
      invoiceNumber: 'FAC-2026-001',
      quoteId: 'dev-demo-1',
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      insuranceProvider: 'CAMU Congo',
      coverageRate: 80,
      items: [
        {
          label: 'Consultation médecine générale',
          category: 'consultation',
          quantity: 1,
          unitPriceFcfa: 10000,
          totalFcfa: 10000,
        },
        {
          label: 'Bilan tensionnel & ECG de repos',
          category: 'examen',
          quantity: 1,
          unitPriceFcfa: 15000,
          totalFcfa: 15000,
        },
      ],
      subtotalFcfa: 25000,
      insuranceShareFcfa: 20000,
      patientShareFcfa: 5000,
      amountPaidFcfa: 5000,
      balanceDueFcfa: 0,
      paymentMethod: 'mobile_money',
      paymentStatus: 'payee',
      issuedDate: '2026-12-10',
      notes: 'Règlement Mobile Money reçu à la caisse.',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchBilling.set(doc(db, 'clinics', clinicId, 'factures', 'fac-demo-2'), {
      invoiceNumber: 'FAC-2026-002',
      quoteId: '',
      patientId: 'pat-003',
      patientCode: 'PAT-2026-003',
      patientName: 'Kévin Ngoma',
      insuranceProvider: 'NSIA Santé Congo',
      coverageRate: 70,
      items: [
        {
          label: 'Consultation pédiatrique',
          category: 'consultation',
          quantity: 1,
          unitPriceFcfa: 12500,
          totalFcfa: 12500,
        },
        {
          label: 'Séance de nébulisation respiratoire',
          category: 'soins',
          quantity: 1,
          unitPriceFcfa: 7500,
          totalFcfa: 7500,
        },
      ],
      subtotalFcfa: 20000,
      insuranceShareFcfa: 14000,
      patientShareFcfa: 6000,
      amountPaidFcfa: 3000,
      balanceDueFcfa: 3000,
      paymentMethod: 'especes',
      paymentStatus: 'partielle',
      issuedDate: '2026-12-09',
      notes: 'Acompte de 3 000 FCFA encaissé en espèces.',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batchBilling.commit();

    const batchOrdo = writeBatch(db);
    batchOrdo.set(doc(db, 'clinics', clinicId, 'ordonnances', 'ord-demo-1'), {
      prescriptionNumber: 'ORD-2026-001',
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      doctorId: 'doc-moukouyou',
      doctorName: 'Dr. Serge Moukouyou',
      doctorRegNumber: 'ONMC-CG-1842',
      medications: [
        {
          drugName: 'Paracétamol 1000 mg',
          dosage: '1 comprimé',
          frequency: 'Matin, midi et soir',
          duration: '5 jours',
          instructions: 'En cas de fièvre ou douleurs. Éviter les dérivés pénicillinés.',
        },
        {
          drugName: 'Amlodipine 5 mg',
          dosage: '1 gélule',
          frequency: '1 fois par jour le matin',
          duration: '30 jours',
          instructions: 'Traitement de fond tensionnel à poursuivre sans interruption.',
        },
      ],
      recommendations: 'Contrôle tensionnel dans 10 jours. Hydratation régulière.',
      prescribedDate: '2026-12-10',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchOrdo.set(doc(db, 'clinics', clinicId, 'ordonnances', 'ord-demo-2'), {
      prescriptionNumber: 'ORD-2026-002',
      patientId: 'pat-002',
      patientCode: 'PAT-2026-002',
      patientName: 'Clarisse Bantsimba',
      doctorId: 'doc-makaya',
      doctorName: 'Dr. Arsène Makaya',
      doctorRegNumber: 'ONMC-CG-1576',
      medications: [
        {
          drugName: 'Fer + Acide folique',
          dosage: '1 comprimé',
          frequency: '1 fois par jour',
          duration: '30 jours',
          instructions: 'À prendre au milieu du repas.',
        },
      ],
      recommendations: 'Prochain suivi prénatal dans 4 semaines avec résultats NFS.',
      prescribedDate: '2026-12-11',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batchOrdo.commit();

    const batchConsults = writeBatch(db);
    batchConsults.set(doc(db, 'clinics', clinicId, 'medicalConsultations', 'consult-demo-1'), {
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      doctorId: 'doc-moukouyou',
      doctorName: 'Dr. Serge Moukouyou',
      consultationDate: '2026-12-10',
      chiefComplaint: 'Fièvre modérée, céphalées et contrôle tensionnel',
      vitals: {
        temperatureC: 38.1,
        bloodPressure: '140/90',
        heartRateBpm: 84,
        weightKg: 76,
        heightCm: 175,
        spo2Percent: 98,
      },
      clinicalExam: 'Auscultation cardio-pulmonaire claire. Gorge légèrement érythémateuse.',
      diagnosis: 'Syndrome grippal saisonnier, suivi tensionnel',
      examsRequested: 'ECG de repos, NFS, goutte épaisse (négative)',
      treatmentPlan: 'Paracétamol 1 g x3/j pendant 5 jours, poursuite Amlodipine 5 mg/j.',
      nextAppointmentDate: '2026-12-20',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchConsults.set(doc(db, 'clinics', clinicId, 'medicalConsultations', 'consult-demo-2'), {
      patientId: 'pat-002',
      patientCode: 'PAT-2026-002',
      patientName: 'Clarisse Bantsimba',
      doctorId: 'doc-makaya',
      doctorName: 'Dr. Arsène Makaya',
      consultationDate: '2026-12-11',
      chiefComplaint: 'Consultation prénatale systématique du 2e trimestre',
      vitals: {
        temperatureC: 36.8,
        bloodPressure: '115/75',
        heartRateBpm: 78,
        weightKg: 64,
        heightCm: 165,
        spo2Percent: 99,
      },
      clinicalExam: 'Hauteur utérine concordante. Bruits du cœur fœtal réguliers.',
      diagnosis: 'Consultation prénatale (2e trimestre)',
      examsRequested: 'Échographie obstétricale T2, NFS de contrôle',
      treatmentPlan: 'Supplémentation Fer + Acide folique pendant 30 jours, hydratation.',
      nextAppointmentDate: '2027-01-08',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchConsults.set(doc(db, 'clinics', clinicId, 'medicalConsultations', 'consult-demo-3'), {
      patientId: 'pat-003',
      patientCode: 'PAT-2026-003',
      patientName: 'Kévin Ngoma',
      doctorId: 'doc-ndinga',
      doctorName: 'Dr. Mireille Ndinga',
      consultationDate: '2026-12-09',
      chiefComplaint: 'Toux sèche nocturne et sifflement expiratoire',
      vitals: {
        temperatureC: 37.5,
        bloodPressure: '95/60',
        heartRateBpm: 102,
        weightKg: 21,
        heightCm: 116,
        spo2Percent: 96,
      },
      clinicalExam: 'Râles sibilants modérés bilatéraux. Bonne amélioration après nébulisation.',
      diagnosis: 'Bronchiolite modérée en amélioration',
      examsRequested: 'Surveillance oxymétrique en consultation',
      treatmentPlan: 'Séance de nébulisation au cabinet, lavage nasal au sérum physiologique.',
      nextAppointmentDate: '2026-12-16',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batchConsults.commit();

    const batchOps = writeBatch(db);
    batchOps.set(doc(db, 'clinics', clinicId, 'medicalOperations', 'op-demo-1'), {
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      stage: 'constantes',
      title: 'Accueil infirmier & Prise des constantes initiales',
      operationDate: '2026-12-10',
      operationTime: '08:25',
      serviceUnit: 'Triage / Soins infirmiers',
      performerName: actor.name,
      performerRole: 'infirmier',
      details: 'Température 38,1 °C, TA 140/90 mmHg, pouls 84 bpm, SpO2 98 %. Alerte allergie Pénicilline signalée.',
      outcome: 'Orienté vers Dr. Serge Moukouyou',
      status: 'termine',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchOps.set(doc(db, 'clinics', clinicId, 'medicalOperations', 'op-demo-2'), {
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      stage: 'examen',
      title: 'ECG de repos, NFS et goutte épaisse',
      operationDate: '2026-12-10',
      operationTime: '09:15',
      serviceUnit: 'Laboratoire & Explorations',
      performerName: 'Dr. Serge Moukouyou',
      performerRole: 'medecin',
      details: 'Prélèvement sanguin veineux et tracé ECG 12 dérivations réalisés.',
      outcome: 'Goutte épaisse négative · Rythme sinusal régulier',
      status: 'termine',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchOps.set(doc(db, 'clinics', clinicId, 'medicalOperations', 'op-demo-3'), {
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      stage: 'soins',
      title: 'Surveillance tensionnelle post-antipyrétique (en cours)',
      operationDate: '2026-12-10',
      operationTime: '10:05',
      serviceUnit: 'Salle de soins',
      performerName: actor.name,
      performerRole: 'infirmier',
      details: 'Administration paracétamol oral 1 g et repos 30 min avant réévaluation de sortie.',
      outcome: 'Température descendue à 37,4 °C',
      status: 'en_cours',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchOps.set(doc(db, 'clinics', clinicId, 'medicalOperations', 'op-demo-4'), {
      patientId: 'pat-002',
      patientCode: 'PAT-2026-002',
      patientName: 'Clarisse Bantsimba',
      stage: 'examen',
      title: 'Échographie obstétricale du 2e trimestre',
      operationDate: '2026-12-11',
      operationTime: '09:40',
      serviceUnit: 'Maternité / Imagerie',
      performerName: 'Dr. Arsène Makaya',
      performerRole: 'medecin',
      details: 'Biométrie fœtale conforme à l’âge gestationnel, liquide amniotique normal.',
      outcome: 'Grossesse évolutive sans anomalie décelée',
      status: 'termine',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchOps.set(doc(db, 'clinics', clinicId, 'medicalOperations', 'op-demo-5'), {
      patientId: 'pat-002',
      patientCode: 'PAT-2026-002',
      patientName: 'Clarisse Bantsimba',
      stage: 'sortie',
      title: 'Sortie autorisée avec suivi prénatal',
      operationDate: '2026-12-11',
      operationTime: '10:35',
      serviceUnit: 'Maternité',
      performerName: 'Dr. Arsène Makaya',
      performerRole: 'medecin',
      details: 'Ordonnance Fer + Acide folique remise, consignes de repos et date du prochain contrôle fixée.',
      outcome: 'Patiente stable — sortie domicile validée',
      status: 'termine',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchOps.set(doc(db, 'clinics', clinicId, 'medicalOperations', 'op-demo-6'), {
      patientId: 'pat-003',
      patientCode: 'PAT-2026-003',
      patientName: 'Kévin Ngoma',
      stage: 'soins',
      title: 'Séance de nébulisation respiratoire & lavage nasal',
      operationDate: '2026-12-09',
      operationTime: '11:10',
      serviceUnit: 'Pédiatrie / Salle d’aérosol',
      performerName: 'Dr. Mireille Ndinga',
      performerRole: 'medecin',
      details: 'Nébulisation sérum physiologique + bronchodilatateur sous contrôle oxymétrique continu.',
      outcome: 'SpO2 passée de 94 % à 96 %, nette diminution des sibilants',
      status: 'termine',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batchOps.commit();

    // 7. Rendez-vous, Laboratoire, Pharmacie & Hospitalisation
    const batchModules = writeBatch(db);
    const todayIso = new Date().toISOString().slice(0, 10);

    batchModules.set(doc(db, 'clinics', clinicId, 'appointments', 'rdv-demo-1'), {
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      doctorId: 'doc-moukouyou',
      doctorName: 'Dr. Serge Moukouyou',
      appointmentDate: todayIso,
      appointmentTime: '09:30',
      visitType: 'controle',
      reason: 'Contrôle tensionnel J+10',
      status: 'confirme',
      notes: 'Apporter le carnet de suivi tensionnel.',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'appointments', 'rdv-demo-2'), {
      patientId: 'pat-002',
      patientCode: 'PAT-2026-002',
      patientName: 'Clarisse Bantsimba',
      doctorId: 'doc-makaya',
      doctorName: 'Dr. Arsène Makaya',
      appointmentDate: todayIso,
      appointmentTime: '11:00',
      visitType: 'consultation',
      reason: 'Suivi prénatal mensuel',
      status: 'en_salle',
      notes: 'Patiente installée en salle d’attente maternité.',
      createdByUid: actor.uid,
      createdByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'labExams', 'lab-demo-1'), {
      examCode: 'LAB-2026-001',
      patientId: 'pat-003',
      patientCode: 'PAT-2026-003',
      patientName: 'Kévin Ngoma',
      doctorId: 'doc-ndinga',
      doctorName: 'Dr. Mireille Ndinga',
      category: 'parasitologie',
      examName: 'Goutte épaisse + TDR Paludisme',
      sampleType: 'Sang capillaire',
      priceFcfa: 5000,
      requestedDate: todayIso,
      status: 'valide',
      resultSummary: 'TDR négatif · Absence de trophozoïtes de Plasmodium falciparum à la goutte épaisse.',
      referenceRange: 'Négatif (0 parasite/µL)',
      interpretation: 'normal',
      completedDate: todayIso,
      performedByName: 'Technicien Labo B. Loufoua',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'labExams', 'lab-demo-2'), {
      examCode: 'LAB-2026-002',
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      doctorId: 'doc-moukouyou',
      doctorName: 'Dr. Serge Moukouyou',
      category: 'biochimie',
      examName: 'Glycémie à jeun + Bilan rénal',
      sampleType: 'Sang veineux (tube sec / fluoré)',
      priceFcfa: 12000,
      requestedDate: todayIso,
      status: 'en_cours',
      resultSummary: '',
      referenceRange: 'Glycémie : 0,70 – 1,10 g/L · Créatinine : 7 – 13 mg/L',
      interpretation: 'en_attente',
      completedDate: '',
      performedByName: '',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'pharmacyItems', 'med-demo-1'), {
      sku: 'MED-2026-001',
      name: 'Artéméther / Luméfantrine 80/480 mg',
      category: 'comprime',
      dosageForm: 'Boîte de 6 comprimés',
      unit: 'Boîte',
      stockQuantity: 42,
      minThreshold: 15,
      unitPriceFcfa: 3500,
      batchNumber: 'LOT-CG-2604',
      expiryDate: '2027-11-30',
      updatedByUid: actor.uid,
      updatedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'pharmacyItems', 'med-demo-2'), {
      sku: 'MED-2026-002',
      name: 'Paracétamol 500 mg',
      category: 'comprime',
      dosageForm: 'Plaquettes de 10 comprimés',
      unit: 'Plaquette',
      stockQuantity: 8,
      minThreshold: 20,
      unitPriceFcfa: 500,
      batchNumber: 'LOT-CG-2519',
      expiryDate: '2027-08-15',
      updatedByUid: actor.uid,
      updatedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'pharmacyItems', 'med-demo-3'), {
      sku: 'MED-2026-003',
      name: 'Sérum physiologique NaCl 0,9 %',
      category: 'injectable',
      dosageForm: 'Flacon perfusion 500 ml',
      unit: 'Flacon',
      stockQuantity: 28,
      minThreshold: 10,
      unitPriceFcfa: 1500,
      batchNumber: 'LOT-CG-2611',
      expiryDate: '2028-02-28',
      updatedByUid: actor.uid,
      updatedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchModules.set(doc(db, 'clinics', clinicId, 'hospitalizations', 'hosp-demo-1'), {
      stayCode: 'HOSP-2026-001',
      patientId: 'pat-004',
      patientCode: 'PAT-2026-004',
      patientName: 'Patience Massamba',
      doctorId: 'doc-moukouyou',
      doctorName: 'Dr. Serge Moukouyou',
      ward: 'Urgences / Observation',
      roomNumber: 'OBS-02',
      bedNumber: 'Lit 1',
      dailyRateFcfa: 25000,
      admissionDate: todayIso,
      expectedDischargeDate: '',
      dischargeDate: '',
      admissionReason: 'Accès fébrile avec déshydratation modérée nécessitant réhydratation IV et surveillance.',
      dischargeSummary: '',
      status: 'observation',
      recordedByUid: actor.uid,
      recordedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batchModules.commit();

    // 8. Session de caisse ouverte et reçus associés aux factures réglées
    const batchCaisseOpen = writeBatch(db);
    batchCaisseOpen.set(doc(db, 'clinics', clinicId, 'cashSessions', 'sess-demo-1'), {
      sessionCode: 'CAIS-2026-001',
      sessionDate: todayIso,
      status: 'ouverte',
      cashierUid: actor.uid,
      cashierName: actor.name,
      openingFloatFcfa: 25000,
      cashInFcfa: 0,
      mobileMoneyInFcfa: 0,
      cardInFcfa: 0,
      insuranceBilledFcfa: 0,
      cashOutFcfa: 0,
      expectedCashFcfa: 25000,
      countedCashFcfa: 0,
      varianceFcfa: 0,
      transactionCount: 0,
      openingNotes: 'Fond de caisse initial du poste principal (données de démonstration).',
      closingNotes: '',
      openedAt: serverTimestamp(),
      closedAt: null,
      closedByUid: '',
      closedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batchCaisseOpen.commit();

    const batchCaisseTx = writeBatch(db);
    batchCaisseTx.set(doc(db, 'clinics', clinicId, 'cashTransactions', 'tx-demo-1'), {
      receiptNumber: 'REC-2026-001',
      sessionId: 'sess-demo-1',
      sessionDate: todayIso,
      transactionType: 'encaissement',
      sourceType: 'facture',
      factureId: 'fac-demo-1',
      invoiceNumber: 'FAC-2026-001',
      patientId: 'pat-001',
      patientCode: 'PAT-2026-001',
      patientName: 'Chancel Mabiala',
      payerName: 'Chancel Mabiala',
      description: 'Règlement intégral FAC-2026-001 (Consultation + ECG)',
      paymentMethod: 'mobile_money',
      referenceNumber: 'MOMO-CG-88412',
      amountFcfa: 5000,
      status: 'valide',
      cashierUid: actor.uid,
      cashierName: actor.name,
      notes: 'Paiement Mobile Money confirmé à la caisse.',
      cancelledReason: '',
      cancelledByUid: '',
      cancelledAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchCaisseTx.set(doc(db, 'clinics', clinicId, 'cashTransactions', 'tx-demo-2'), {
      receiptNumber: 'REC-2026-002',
      sessionId: 'sess-demo-1',
      sessionDate: todayIso,
      transactionType: 'encaissement',
      sourceType: 'facture',
      factureId: 'fac-demo-2',
      invoiceNumber: 'FAC-2026-002',
      patientId: 'pat-003',
      patientCode: 'PAT-2026-003',
      patientName: 'Kévin Ngoma',
      payerName: 'Kévin Ngoma',
      description: 'Acompte sur FAC-2026-002 (Consultation pédiatrique & nébulisation)',
      paymentMethod: 'especes',
      referenceNumber: '',
      amountFcfa: 3000,
      status: 'valide',
      cashierUid: actor.uid,
      cashierName: actor.name,
      notes: 'Acompte espèces encaissé au guichet caisse.',
      cancelledReason: '',
      cancelledByUid: '',
      cancelledAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batchCaisseTx.update(doc(db, 'clinics', clinicId, 'cashSessions', 'sess-demo-1'), {
      cashInFcfa: 3000,
      mobileMoneyInFcfa: 5000,
      insuranceBilledFcfa: 34000,
      expectedCashFcfa: 28000,
      transactionCount: 2,
      updatedAt: serverTimestamp(),
    });
    await batchCaisseTx.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/devis`);
  }

  await recordAuditLog({
    clinicId,
    action: 'creation',
    entityType: 'parametre',
    entityId: clinicId,
    entityLabel: `${cleanClinicName} (${cleanCity})`,
    details: 'Jeu de données fictives initialisé : médecins, patients, consultations, opérations cliniques, rendez-vous, examens labo, pharmacie, hospitalisation, guérite, devis, factures, caisse FCFA, reçus et ordonnances.',
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
  });
}
