import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { clampString, sanitizeId } from './formatters';
import { ActiveRole, AuditAction, AuditEntityType } from '../types/clinic';

export interface AuditLogInput {
  clinicId: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  entityLabel: string;
  details: string;
  actorUid: string;
  actorName: string;
  actorRole: ActiveRole;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  const cleanClinicId = sanitizeId(input.clinicId);
  const path = `clinics/${cleanClinicId}/auditLogs`;
  try {
    await addDoc(collection(db, 'clinics', cleanClinicId, 'auditLogs'), {
      action: input.action,
      entityType: input.entityType,
      entityId: sanitizeId(input.entityId),
      entityLabel: clampString(input.entityLabel, 150) || 'Élément',
      details: clampString(input.details, 400) || 'Action enregistrée',
      actorUid: sanitizeId(input.actorUid),
      actorName: clampString(input.actorName, 100) || 'Utilisateur',
      actorRole: input.actorRole,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
