import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { clampString } from './formatters';
import { AccountStatus, Clinic, DEFAULT_SERVICES_BY_ROLE, UserRole } from '../types/clinic';

const CLINIC_SUBCOLLECTIONS = [
  'gateEntries',
  'doctors',
  'patients',
  'patientMedical',
  'devis',
  'factures',
  'cashSessions',
  'cashTransactions',
  'ordonnances',
  'medicalConsultations',
  'medicalOperations',
  'appointments',
  'labExams',
  'pharmacyItems',
  'hospitalizations',
  'auditLogs',
  'members',
] as const;

export interface DeleteClinicParams {
  targetClinic: Clinic;
  principalUid: string;
  principalEmail: string;
  principalDisplayName: string;
  activeClinicId: string;
  remainingClinics: Clinic[];
  resolveUserCreatedAt: (uid: string) => Promise<Timestamp>;
}

export interface DeleteClinicResult {
  switchedToClinicName?: string;
}

export async function deleteClinicCompletely({
  targetClinic,
  principalUid,
  principalEmail,
  principalDisplayName,
  activeClinicId,
  remainingClinics,
  resolveUserCreatedAt,
}: DeleteClinicParams): Promise<DeleteClinicResult> {
  const targetClinicId = targetClinic.clinicId;
  const isDeletingActiveClinic = activeClinicId === targetClinicId;
  const nextClinic = isDeletingActiveClinic ? remainingClinics[0] ?? null : null;

  // 1. Collecter les UID des membres rattachés avant suppression
  const memberUids = new Set<string>();
  try {
    const membersSnap = await getDocs(
      query(collection(db, 'clinics', targetClinicId, 'members'), limit(400)),
    );
    membersSnap.docs.forEach((d) => {
      const uid = String(d.data()?.uid ?? d.id ?? '').trim();
      if (uid) memberUids.add(uid);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `clinics/${targetClinicId}/members`);
  }

  // 2. Vérifier la présence effective du code d'invitation avant suppression
  let hasJoinCodeDoc = false;
  if (targetClinic.joinCode) {
    try {
      const codeSnap = await getDoc(doc(db, 'clinicCodes', targetClinic.joinCode));
      hasJoinCodeDoc =
        codeSnap.exists() && codeSnap.data()?.clinicId === targetClinicId;
    } catch {
      hasJoinCodeDoc = false;
    }
  }

  // 3. Batch atomique principal : suppression de l'établissement, de son code et mise à jour du profil principal
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'clinics', targetClinicId));
    if (hasJoinCodeDoc && targetClinic.joinCode) {
      batch.delete(doc(db, 'clinicCodes', targetClinic.joinCode));
    }

    if (isDeletingActiveClinic) {
      if (nextClinic) {
        const existingCreatedAt = await resolveUserCreatedAt(principalUid);
        const nextMemberRef = doc(db, 'clinics', nextClinic.clinicId, 'members', principalUid);
        const nextMemberSnap = await getDoc(nextMemberRef);
        const cleanDisplayName = clampString(principalDisplayName, 100) || 'Administrateur';
        const cleanEmail = clampString(principalEmail, 160);

        if (nextMemberSnap.exists()) {
          batch.update(nextMemberRef, {
            role: 'admin' as UserRole,
            status: 'actif' as AccountStatus,
            linkedDoctorId: '',
            allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
            displayName: cleanDisplayName,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(nextMemberRef, {
            uid: principalUid,
            email: cleanEmail,
            displayName: cleanDisplayName,
            clinicId: nextClinic.clinicId,
            role: 'admin' as UserRole,
            status: 'actif' as AccountStatus,
            linkedDoctorId: '',
            allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'users', principalUid), {
          uid: principalUid,
          email: cleanEmail,
          displayName: cleanDisplayName,
          clinicId: nextClinic.clinicId,
          clinicName: clampString(nextClinic.name, 120),
          role: 'admin' as UserRole,
          status: 'actif' as AccountStatus,
          linkedDoctorId: '',
          allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
          createdAt: existingCreatedAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'users', principalUid), {
          clinicId: '',
          clinicName: '',
          role: 'aucun' as UserRole,
          status: 'en_attente' as AccountStatus,
          linkedDoctorId: '',
          allowedServices: [],
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `clinics/${targetClinicId}`);
  }

  // 4. Détacher proprement les profils /users/{uid} du personnel resté rattaché à l'établissement supprimé
  const staffUids = Array.from(memberUids).filter((uid) => uid !== principalUid);
  if (staffUids.length > 0) {
    await Promise.allSettled(
      staffUids.map((uid) =>
        updateDoc(doc(db, 'users', uid), {
          clinicId: '',
          clinicName: '',
          role: 'aucun' as UserRole,
          status: 'en_attente' as AccountStatus,
          linkedDoctorId: '',
          allowedServices: [],
          updatedAt: serverTimestamp(),
        }),
      ),
    );
  }

  // 5. Purger toutes les sous-collections par lots bornés (<= 350 suppressions par lot)
  for (const subName of CLINIC_SUBCOLLECTIONS) {
    const subColRef = collection(db, 'clinics', targetClinicId, subName);
    while (true) {
      let snap;
      try {
        snap = await getDocs(query(subColRef, limit(350)));
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `clinics/${targetClinicId}/${subName}`,
        );
      }
      if (!snap || snap.empty) {
        break;
      }

      const cleanupBatch = writeBatch(db);
      snap.docs.forEach((docSnap) => {
        cleanupBatch.delete(docSnap.ref);
      });

      try {
        await cleanupBatch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.DELETE,
          `clinics/${targetClinicId}/${subName}`,
        );
      }

      if (snap.size < 350) {
        break;
      }
    }
  }

  return nextClinic ? { switchedToClinicName: nextClinic.name } : {};
}
