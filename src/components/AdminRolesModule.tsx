import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Copy,
  Database,
  ImagePlus,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { recordAuditLog } from '../lib/audit';
import { isValidClinicLogoDataUrl, processClinicLogoFile } from '../lib/clinicLogo';
import { seedFictionalClinicData } from '../lib/demoSeed';
import { clampString } from '../lib/formatters';
import { MEDICAL_ROLE_COLORS } from '../lib/medicalTheme';
import { CLINIC_CREATOR_EMAIL, useAuth } from '../contexts/AuthContext';
import { ClinicLogoMark } from './MedicalBrand';
import {
  CreateStaffAccountModal,
  CreatedStaffAccountSummary,
} from './CreateStaffAccountModal';
import { DeleteClinicModal } from './DeleteClinicModal';
import {
  AccountStatus,
  Clinic,
  ClinicMember,
  CONGO_CITIES,
  DEFAULT_SERVICES_BY_ROLE,
  Doctor,
  resolveAllowedServices,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  SERVICE_CATALOG,
  ServiceModuleId,
  UserRole,
} from '../types/clinic';

interface AdminRolesModuleProps {
  doctors: Doctor[];
}

const ALL_ROLES: UserRole[] = [
  'aucun',
  'admin',
  'directeur_general',
  'guerite',
  'accueil',
  'caissier',
  'laborantin',
  'pharmacien',
  'infirmier',
  'medecin',
];

const ASSIGNABLE_SERVICES = SERVICE_CATALOG.filter((s) => !s.adminOnly);

function sameServiceList(a: ServiceModuleId[], b: ServiceModuleId[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort().join(',');
  const sb = [...b].sort().join(',');
  return sa === sb;
}

const ALL_STATUSES: { value: AccountStatus; label: string }[] = [
  { value: 'en_attente', label: 'En attente' },
  { value: 'actif', label: 'Actif' },
  { value: 'suspendu', label: 'Suspendu' },
];

export function AdminRolesModule({ doctors }: AdminRolesModuleProps) {
  const {
    firebaseUser,
    userAccount,
    clinic,
    clinicId,
    effectiveRole,
    canCreateClinic,
    managedClinics,
    inactivityMinutes,
    setInactivityMinutes,
    rotateClinicJoinCode,
  } = useAuth();
  const [members, setMembers] = useState<ClinicMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [savedUid, setSavedUid] = useState<string | null>(null);
  const [delegateTargetUid, setDelegateTargetUid] = useState('');
  const [delegatingAdmin, setDelegatingAdmin] = useState(false);
  const [delegationNotice, setDelegationNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmRotateCode, setConfirmRotateCode] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [rotatedSuccess, setRotatedSuccess] = useState(false);

  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        role: UserRole;
        status: AccountStatus;
        linkedDoctorId: string;
        allowedServices: ServiceModuleId[];
      }
    >
  >({});

  // Paramètres de l'établissement
  const [clinicName, setClinicName] = useState(
    clinic?.name || userAccount?.clinicName || 'Centre de Santé',
  );
  const [city, setCity] = useState<string>(clinic?.city || CONGO_CITIES[0]);
  const [clinicEmail, setClinicEmail] = useState(clinic?.email || '');
  const [clinicLocation, setClinicLocation] = useState(clinic?.location || '');
  const [clinicPhone, setClinicPhone] = useState(clinic?.phone || '');
  const [businessRegNumber, setBusinessRegNumber] = useState(clinic?.businessRegNumber || '');
  const [logoDataUrl, setLogoDataUrl] = useState(clinic?.logoDataUrl || '');
  const [processingLogo, setProcessingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [savedSettings, setSavedSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Création d'accès du personnel à l'intérieur de l'établissement
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [createStaffSuccess, setCreateStaffSuccess] = useState<string | null>(null);
  const [selectedDeleteClinicId, setSelectedDeleteClinicId] = useState<string>(clinicId);
  const [deleteTargetClinic, setDeleteTargetClinic] = useState<Clinic | null>(null);
  const [deletedClinicNotice, setDeletedClinicNotice] = useState<string | null>(null);

  useEffect(() => {
    if (clinicId) {
      setSelectedDeleteClinicId((prev) => {
        if (prev && managedClinics.some((c) => c.clinicId === prev)) {
          return prev;
        }
        return clinicId;
      });
    }
  }, [clinicId, managedClinics]);

  useEffect(() => {
    if (clinic) {
      setClinicName(clinic.name);
      setCity(clinic.city);
      setClinicEmail(clinic.email || '');
      setClinicLocation(clinic.location || '');
      setClinicPhone(clinic.phone || '');
      setBusinessRegNumber(clinic.businessRegNumber || '');
      setLogoDataUrl(clinic.logoDataUrl || '');
    }
  }, [clinic]);

  const isAdmin = effectiveRole === 'admin';
  const isReadOnly = !isAdmin;

  useEffect(() => {
    if (!firebaseUser || !clinicId || (effectiveRole !== 'admin' && effectiveRole !== 'directeur_general')) return;
    const path = `clinics/${clinicId}/members`;
    const q = query(
      collection(db, 'clinics', clinicId, 'members'),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: ClinicMember[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: data.uid,
            email: data.email,
            displayName: data.displayName,
            clinicId: data.clinicId,
            role: data.role as UserRole,
            status: data.status as AccountStatus,
            linkedDoctorId: data.linkedDoctorId ?? '',
            allowedServices: Array.isArray(data.allowedServices)
              ? (data.allowedServices as ServiceModuleId[])
              : undefined,
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
          };
        });
        setMembers(list);
        setDrafts((prev) => {
          const next = { ...prev };
          for (const m of list) {
            if (!next[m.uid]) {
              next[m.uid] = {
                role: m.role,
                status: m.status,
                linkedDoctorId: m.linkedDoctorId,
                allowedServices: resolveAllowedServices(m.role, m.allowedServices),
              };
            }
          }
          return next;
        });
        setLoadingMembers(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [firebaseUser, clinicId, effectiveRole]);

  const activeAdminsCount = members.filter(
    (m) => m.role === 'admin' && m.status === 'actif',
  ).length;

  const updateDraft = (
    uid: string,
    patch: Partial<{
      role: UserRole;
      status: AccountStatus;
      linkedDoctorId: string;
      allowedServices: ServiceModuleId[];
    }>,
  ) => {
    setDrafts((prev) => {
      const current = prev[uid] ?? {
        role: 'aucun',
        status: 'en_attente',
        linkedDoctorId: '',
        allowedServices: [],
      };
      const merged = { ...current, ...patch };
      if (patch.role) {
        merged.allowedServices = [...(DEFAULT_SERVICES_BY_ROLE[patch.role] ?? [])];
        if (patch.role !== 'aucun' && current.status === 'en_attente') {
          merged.status = 'actif';
        }
        if (patch.role === 'aucun') {
          merged.status = 'en_attente';
          merged.linkedDoctorId = '';
        }
        if (patch.role !== 'medecin') {
          merged.linkedDoctorId = '';
        }
      }
      return { ...prev, [uid]: merged };
    });
  };

  const toggleDraftService = (uid: string, serviceId: ServiceModuleId) => {
    setDrafts((prev) => {
      const current = prev[uid];
      if (!current || current.role === 'admin' || current.role === 'aucun') return prev;
      if (serviceId === 'roles' || serviceId === 'audit') return prev;
      const exists = current.allowedServices.includes(serviceId);
      if (exists && current.allowedServices.length <= 1) {
        return prev;
      }
      const nextServices = exists
        ? current.allowedServices.filter((s) => s !== serviceId)
        : [...current.allowedServices, serviceId];
      return {
        ...prev,
        [uid]: {
          ...current,
          allowedServices: nextServices,
        },
      };
    });
  };

  const handleSaveUserRole = async (target: ClinicMember) => {
    if (!firebaseUser || !clinicId || effectiveRole !== 'admin') return;
    const draft = drafts[target.uid];
    if (!draft) return;

    const targetIsPrincipal =
      target.email.trim().toLowerCase() === CLINIC_CREATOR_EMAIL;
    if (targetIsPrincipal) return;
    if (!canCreateClinic && (target.role === 'admin' || draft.role === 'admin')) return;

    const isSelfOnlyAdmin =
      target.uid === firebaseUser.uid &&
      activeAdminsCount <= 1 &&
      (draft.role !== 'admin' || draft.status !== 'actif');
    if (isSelfOnlyAdmin) return;

    setSavingUid(target.uid);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );
    const nextLinkedDoctor = draft.role === 'medecin' ? draft.linkedDoctorId : '';
    const nextServices =
      draft.role === 'aucun'
        ? []
        : draft.role === 'admin'
          ? DEFAULT_SERVICES_BY_ROLE.admin
          : draft.role === 'directeur_general'
            ? DEFAULT_SERVICES_BY_ROLE.directeur_general
            : resolveAllowedServices(draft.role, draft.allowedServices);

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'clinics', clinicId, 'members', target.uid), {
        role: draft.role,
        status: draft.status,
        linkedDoctorId: nextLinkedDoctor,
        allowedServices: nextServices,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', target.uid), {
        role: draft.role,
        status: draft.status,
        linkedDoctorId: nextLinkedDoctor,
        allowedServices: nextServices,
        updatedAt: serverTimestamp(),
      });
      if (draft.role === 'medecin' && nextLinkedDoctor) {
        batch.update(doc(db, 'clinics', clinicId, 'doctors', nextLinkedDoctor), {
          linkedUserId: target.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'utilisateur',
        entityId: target.uid,
        entityLabel: `${target.displayName} (${target.email})`,
        details: clampString(
          `Rôle : ${ROLE_LABELS[draft.role]} · Statut : ${draft.status} · Services : ${nextServices.length ? nextServices.join(', ') : 'aucun'}.`,
          400,
        ),
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      setSavedUid(target.uid);
      window.setTimeout(() => setSavedUid((cur) => (cur === target.uid ? null : cur)), 2000);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/members/${target.uid}`,
      );
    } finally {
      setSavingUid(null);
    }
  };

  const handleDelegateSecondAdmin = async (targetUid: string) => {
    if (!firebaseUser || !clinicId || !canCreateClinic || !targetUid) return;
    const target = members.find((m) => m.uid === targetUid);
    if (!target || target.email.trim().toLowerCase() === CLINIC_CREATOR_EMAIL) return;

    setDelegatingAdmin(true);
    setDelegationNotice(null);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur principal',
      100,
    );

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'clinics', clinicId, 'members', target.uid), {
        role: 'admin' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', target.uid), {
        role: 'admin' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setDrafts((prev) => ({
        ...prev,
        [target.uid]: {
          role: 'admin',
          status: 'actif',
          linkedDoctorId: '',
          allowedServices: [...DEFAULT_SERVICES_BY_ROLE.admin],
        },
      }));

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'utilisateur',
        entityId: target.uid,
        entityLabel: `${target.displayName} (${target.email})`,
        details: clampString(
          `Délégation de 2ᵉ administrateur accordée par ${CLINIC_CREATOR_EMAIL} avec accès complet à l’établissement.`,
          400,
        ),
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      setDelegateTargetUid('');
      setDelegationNotice(
        `${target.displayName} (${target.email}) a été délégué comme 2ᵉ administrateur de cet établissement.`,
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/members/${target.uid}`,
      );
    } finally {
      setDelegatingAdmin(false);
    }
  };

  const handleRevokeSecondAdmin = async (target: ClinicMember) => {
    if (!firebaseUser || !clinicId || !canCreateClinic) return;
    if (target.email.trim().toLowerCase() === CLINIC_CREATOR_EMAIL) return;

    setDelegatingAdmin(true);
    setDelegationNotice(null);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur principal',
      100,
    );

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'clinics', clinicId, 'members', target.uid), {
        role: 'accueil' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.accueil,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', target.uid), {
        role: 'accueil' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.accueil,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setDrafts((prev) => ({
        ...prev,
        [target.uid]: {
          role: 'accueil',
          status: 'actif',
          linkedDoctorId: '',
          allowedServices: [...DEFAULT_SERVICES_BY_ROLE.accueil],
        },
      }));

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'utilisateur',
        entityId: target.uid,
        entityLabel: `${target.displayName} (${target.email})`,
        details: clampString(
          `Délégation de 2ᵉ administrateur retirée par ${CLINIC_CREATOR_EMAIL}. Rôle réinitialisé sur Service Accueil.`,
          400,
        ),
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      setDelegationNotice(
        `La délégation administrateur de ${target.displayName} a été retirée (rôle réinitialisé sur Service Accueil, modifiable ci-dessous).`,
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `clinics/${clinicId}/members/${target.uid}`,
      );
    } finally {
      setDelegatingAdmin(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser || !clinicId || effectiveRole !== 'admin') return;
    setLogoError(null);
    setProcessingLogo(true);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );
    try {
      const processed = await processClinicLogoFile(file);
      setLogoDataUrl(processed);

      await updateDoc(doc(db, 'clinics', clinicId), {
        logoDataUrl: processed,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'parametre',
        entityId: clinicId,
        entityLabel: clinic?.name || clinicName,
        details: 'Logo officiel de l’établissement importé et appliqué sur tous les documents.',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      setSavedSettings(true);
      window.setTimeout(() => setSavedSettings(false), 2500);
    } catch (error) {
      if (error instanceof Error && !error.message.includes('Firebase') && !error.message.includes('permissions')) {
        setLogoError(error.message);
      } else {
        handleFirestoreError(error, OperationType.UPDATE, `clinics/${clinicId}`);
      }
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!firebaseUser || !clinicId || effectiveRole !== 'admin') return;
    setLogoError(null);
    setProcessingLogo(true);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );
    try {
      setLogoDataUrl('');
      await updateDoc(doc(db, 'clinics', clinicId), {
        logoDataUrl: '',
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'parametre',
        entityId: clinicId,
        entityLabel: clinic?.name || clinicName,
        details: 'Logo personnalisé retiré (retour au pictogramme médical par défaut).',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      setSavedSettings(true);
      window.setTimeout(() => setSavedSettings(false), 2500);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `clinics/${clinicId}`);
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !clinicId || effectiveRole !== 'admin') return;
    setLogoError(null);
    setSavingSettings(true);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );
    const cleanName = clampString(clinicName, 120) || 'Centre de Santé';
    const cleanCity = clampString(city, 80) || 'Brazzaville';
    const cleanEmail = clampString(clinicEmail, 160);
    const cleanLocation = clampString(clinicLocation, 200);
    const cleanPhone = clampString(clinicPhone, 40);
    const cleanRegNumber = clampString(businessRegNumber, 80);
    const cleanLogo = isValidClinicLogoDataUrl(logoDataUrl) ? logoDataUrl : '';

    try {
      await updateDoc(doc(db, 'clinics', clinicId), {
        name: cleanName,
        city: cleanCity,
        email: cleanEmail,
        location: cleanLocation,
        phone: cleanPhone,
        businessRegNumber: cleanRegNumber,
        logoDataUrl: cleanLogo,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'parametre',
        entityId: clinicId,
        entityLabel: cleanName,
        details: `Identité établissement mise à jour (${cleanName} · ${cleanCity}${cleanPhone ? ` · ${cleanPhone}` : ''}${cleanRegNumber ? ` · Reg. ${cleanRegNumber}` : ''}${cleanLogo ? ' · Logo personnalisé' : ''}).`,
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      setSavedSettings(true);
      window.setTimeout(() => setSavedSettings(false), 2500);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `clinics/${clinicId}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!firebaseUser || !clinicId || effectiveRole !== 'admin' || clinic?.demoSeeded) return;
    setSeeding(true);
    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );
    try {
      await seedFictionalClinicData({
        clinicId,
        clinicName: clinic?.name || clinicName,
        city: clinic?.city || city,
        actor: {
          uid: firebaseUser.uid,
          name: actorName,
          role: 'admin',
        },
      });
    } finally {
      setSeeding(false);
    }
  };

  const handleCopyCode = async () => {
    if (!clinic?.joinCode) return;
    try {
      await navigator.clipboard.writeText(clinic.joinCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRotateJoinCode = async () => {
    setRotatingCode(true);
    try {
      await rotateClinicJoinCode();
      setConfirmRotateCode(false);
      setRotatedSuccess(true);
      window.setTimeout(() => setRotatedSuccess(false), 3000);
    } finally {
      setRotatingCode(false);
    }
  };

  const pendingCount = members.filter(
    (m) => m.status === 'en_attente' || m.role === 'aucun',
  ).length;
  const activeCount = members.filter((m) => m.status === 'actif' && m.role !== 'aucun').length;
  const suspendedCount = members.filter((m) => m.status === 'suspendu').length;

  const openCreateAccountModal = () => {
    setCreateAccountOpen(true);
  };

  const handleStaffCreated = (summary: CreatedStaffAccountSummary) => {
    setCreateStaffSuccess(
      summary.verificationSent
        ? `Accès créés pour ${summary.fullName} (${summary.email}) avec le rôle « ${ROLE_LABELS[summary.role]} ». Un e-mail de confirmation a été envoyé à cette adresse pour sa première connexion.`
        : `Accès créés pour ${summary.fullName} (${summary.email}) avec le rôle « ${ROLE_LABELS[summary.role]} ». Demandez à l’utilisateur de valider son adresse mail lors de sa première connexion.`,
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2239]">
            Utilisateurs, rôles &amp; sécurité
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {canCreateClinic
              ? `En tant qu’administrateur principal (${CLINIC_CREATOR_EMAIL}), vous disposez de l’accès complet à toutes les rubriques, créez les accès du personnel, attribuez les rôles et pouvez déléguer un membre comme 2ᵉ administrateur.`
              : isAdmin
                ? `Administrateur délégué : vous gérez les services, les paramètres et les comptes du personnel de cet établissement. Seul l’administrateur principal (${CLINIC_CREATOR_EMAIL}) peut déléguer ou révoquer un 2ᵉ administrateur.`
                : 'Mode Direction Générale : visualisation complète des comptes, services autorisés et paramètres de l’établissement, sans modification possible.'}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openCreateAccountModal}
            className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-xs"
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>Créer les accès</span>
          </button>
        )}
      </div>

      {/* Code d'invitation établissement avec rotation sécurisée */}
      {clinic?.joinCode && (
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#0B2239]">
                  Code d’accès pour votre équipe
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Partagez ce code uniquement aux agents autorisés. Si le code est compromis,
                  régénérez-le pour révoquer immédiatement l’ancien code.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="px-3.5 py-2 rounded-lg bg-[#F3F7F8] border border-[#DDE7EA] font-mono text-sm font-bold text-[#0B2239] tracking-wider">
                {clinic.joinCode}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copié' : 'Copier'}</span>
              </button>
              {isAdmin &&
                (!confirmRotateCode ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRotateCode(true)}
                    className="min-h-[40px] px-3 py-2 text-xs font-medium text-[#0B2239] bg-white hover:bg-slate-50 border border-[#DDE7EA] rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Régénérer</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={rotatingCode}
                      onClick={() => void handleRotateJoinCode()}
                      className="min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                    >
                      {rotatingCode ? 'Rotation…' : 'Confirmer révocation'}
                    </button>
                    <button
                      type="button"
                      disabled={rotatingCode}
                      onClick={() => setConfirmRotateCode(false)}
                      className="min-h-[40px] px-2.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                ))}
            </div>
          </div>

          {rotatedSuccess && (
            <p className="text-xs font-medium text-emerald-700">
              Ancien code révoqué avec succès et nouveau code enregistré dans le journal d’audit.
            </p>
          )}
        </div>
      )}

      {/* Mesures de sécurité actives & verrouillage d'inactivité */}
      <div className="bg-white border border-[#DDE7EA] rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#0B2239]">
                Protection complète de l’établissement
              </h2>
              <p className="text-xs text-slate-500">
                Contrôles appliqués côté base de données Firestore, session et poste de travail.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <label htmlFor="inactivity-select" className="text-slate-600 font-medium">
              Verrouillage auto :
            </label>
            <select
              id="inactivity-select"
              value={inactivityMinutes}
              onChange={(e) => setInactivityMinutes(Number(e.target.value))}
              className="min-h-[36px] px-2.5 py-1 text-xs font-semibold border border-[#DDE7EA] rounded-lg bg-[#F9FCFC] text-[#0B2239]"
            >
              <option value={5}>5 min</option>
              <option value={10}>10 min</option>
              <option value={15}>15 min</option>
              <option value={30}>30 min</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA]">
            <p className="text-slate-500">Comptes actifs</p>
            <p className="mt-1 font-mono font-bold text-lg text-emerald-700 tabular-nums">
              {activeCount}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA]">
            <p className="text-slate-500">En attente de validation</p>
            <p className="mt-1 font-mono font-bold text-lg text-amber-700 tabular-nums">
              {pendingCount}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA]">
            <p className="text-slate-500">Comptes suspendus</p>
            <p className="mt-1 font-mono font-bold text-lg text-red-700 tabular-nums">
              {suspendedCount}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA]">
            <p className="text-slate-500">Cloisonnement &amp; Audit</p>
            <p className="mt-1 font-semibold text-[#0B2239]">Strict · Immuable</p>
          </div>
        </div>
      </div>

      {pendingCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <p className="font-semibold">
              {pendingCount} compte{pendingCount > 1 ? 's' : ''} en attente d’attribution
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              Sélectionnez un rôle ci-dessous puis cliquez sur « Enregistrer » pour activer l’accès.
            </p>
          </div>
        </div>
      )}

      {createStaffSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start justify-between gap-3">
          <span>{createStaffSuccess}</span>
          <button
            type="button"
            onClick={() => setCreateStaffSuccess(null)}
            className="text-emerald-800 hover:text-emerald-950 font-semibold shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Délégation du 2ᵉ Administrateur de l'établissement */}
      {(() => {
        const delegatedAdmins = members.filter(
          (m) =>
            m.role === 'admin' &&
            m.email.trim().toLowerCase() !== CLINIC_CREATOR_EMAIL,
        );
        const delegableMembers = members.filter(
          (m) =>
            m.email.trim().toLowerCase() !== CLINIC_CREATOR_EMAIL &&
            m.role !== 'admin',
        );

        return (
          <div className="bg-white border border-[#DDE7EA] rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#0B2239] text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#0B2239]">
                    Délégation du 2ᵉ administrateur de l’établissement
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {canCreateClinic
                      ? 'Désignez un membre du personnel pour administrer cet établissement en tant que 2ᵉ administrateur (sans pouvoir créer d’établissement ni modifier votre compte principal).'
                      : `Seul l’administrateur principal (${CLINIC_CREATOR_EMAIL}) peut nommer ou révoquer un 2ᵉ administrateur délégué.`}
                  </p>
                </div>
              </div>

              {canCreateClinic && delegableMembers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label="Choisir un membre du personnel à déléguer comme 2ᵉ administrateur"
                    disabled={delegatingAdmin}
                    value={delegateTargetUid}
                    onChange={(e) => setDelegateTargetUid(e.target.value)}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white min-w-[220px]"
                  >
                    <option value="">Choisir un membre du personnel…</option>
                    {delegableMembers.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.displayName} ({ROLE_LABELS[m.role]})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!delegateTargetUid || delegatingAdmin}
                    onClick={() => void handleDelegateSecondAdmin(delegateTargetUid)}
                    className="min-h-[40px] px-3.5 py-2 bg-[#0B2239] hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {delegatingAdmin ? 'Délégation…' : 'Déléguer 2ᵉ admin'}
                  </button>
                </div>
              )}
            </div>

            {delegationNotice && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
                <span>{delegationNotice}</span>
                <button
                  type="button"
                  onClick={() => setDelegationNotice(null)}
                  className="text-emerald-800 font-semibold shrink-0 cursor-pointer"
                >
                  OK
                </button>
              </div>
            )}

            {delegatedAdmins.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {delegatedAdmins.map((adminMember) => (
                  <div
                    key={adminMember.uid}
                    className="p-3 rounded-lg bg-[#F9FCFC] border border-teal-200 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0B2239] truncate">
                        {adminMember.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {adminMember.email} · 2ᵉ Administrateur (délégué)
                      </p>
                    </div>
                    {canCreateClinic && (
                      <button
                        type="button"
                        disabled={delegatingAdmin}
                        onClick={() => void handleRevokeSecondAdmin(adminMember)}
                        className="min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        Retirer délégation
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Aucun 2ᵉ administrateur délégué actuellement dans cet établissement.
                {canCreateClinic && delegableMembers.length === 0
                  ? ' Créez d’abord un compte personnel via « Créer les accès » pour pouvoir le déléguer.'
                  : ''}
              </p>
            )}
          </div>
        );
      })()}

      {/* Liste des membres de l'établissement */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Personnel rattaché ({members.length})
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 hidden sm:inline">
              Isolation stricte par établissement
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={openCreateAccountModal}
                className="min-h-[38px] px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Créer les accès</span>
              </button>
            )}
          </div>
        </div>

        {loadingMembers ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {members.map((m) => {
              const currentSavedServices = resolveAllowedServices(m.role, m.allowedServices);
              const draft = drafts[m.uid] ?? {
                role: m.role,
                status: m.status,
                linkedDoctorId: m.linkedDoctorId,
                allowedServices: currentSavedServices,
              };
              const isPrincipalAdmin =
                m.email.trim().toLowerCase() === CLINIC_CREATOR_EMAIL;
              const isDelegatedAdmin = m.role === 'admin' && !isPrincipalAdmin;
              const isSelfLockedAdmin =
                isPrincipalAdmin ||
                (!canCreateClinic && m.role === 'admin') ||
                (m.uid === firebaseUser?.uid && activeAdminsCount <= 1);
              const isOwnerBadge = clinic?.ownerUid === m.uid;
              const roleOptions = canCreateClinic
                ? ALL_ROLES
                : ALL_ROLES.filter((r) => r !== 'admin');
              const isDirty =
                draft.role !== m.role ||
                draft.status !== m.status ||
                draft.linkedDoctorId !== m.linkedDoctorId ||
                !sameServiceList(draft.allowedServices, currentSavedServices);

              return (
                <div key={m.uid} className="p-4 sm:px-5 space-y-3.5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-xs shrink-0 ${MEDICAL_ROLE_COLORS[draft.role].dotColor}`}
                          aria-hidden="true"
                        />
                        <p className="font-semibold text-sm text-[#0B2239] truncate">
                          {m.displayName}
                          {isPrincipalAdmin
                            ? ' · Administrateur principal'
                            : isDelegatedAdmin
                              ? ' · 2ᵉ Administrateur (délégué)'
                              : isOwnerBadge
                                ? ' · Fondateur'
                                : ''}
                        </p>
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {m.email} ·{' '}
                        <span
                          className={
                            m.status === 'actif'
                              ? 'text-emerald-700 font-semibold'
                              : m.status === 'en_attente'
                                ? 'text-amber-700 font-semibold'
                                : 'text-red-700 font-semibold'
                          }
                        >
                          {m.status === 'actif'
                            ? 'Actif'
                            : m.status === 'en_attente'
                              ? 'En attente'
                              : 'Suspendu'}
                        </span>
                        {' · '}
                        <span className="font-mono text-slate-600">
                          {draft.allowedServices.length} service
                          {draft.allowedServices.length > 1 ? 's' : ''}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {ROLE_DESCRIPTIONS[draft.role]}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isSelfLockedAdmin && m.role === 'admin' ? (
                        <span className="min-h-[42px] px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-slate-100 text-slate-700 inline-flex items-center">
                          {isPrincipalAdmin ? 'Administrateur principal' : '2ᵉ Administrateur (délégué)'}
                        </span>
                      ) : (
                        <select
                          aria-label={`Rôle pour ${m.displayName}`}
                          disabled={isReadOnly || isSelfLockedAdmin}
                          value={draft.role}
                          onChange={(e) => updateDraft(m.uid, { role: e.target.value as UserRole })}
                          className="min-h-[42px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        >
                          {roleOptions.map((r) => (
                            <option key={r} value={r}>
                              {r === 'admin' ? '2ᵉ Administrateur (délégué)' : ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      )}

                      <select
                        aria-label={`Statut pour ${m.displayName}`}
                        disabled={isReadOnly || isSelfLockedAdmin}
                        value={draft.status}
                        onChange={(e) =>
                          updateDraft(m.uid, { status: e.target.value as AccountStatus })
                        }
                        className="min-h-[42px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                      >
                        {ALL_STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>

                      {draft.role === 'medecin' && (
                        <select
                          aria-label={`Médecin lié pour ${m.displayName}`}
                          disabled={isReadOnly}
                          value={draft.linkedDoctorId}
                          onChange={(e) => updateDraft(m.uid, { linkedDoctorId: e.target.value })}
                          className="min-h-[42px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        >
                          <option value="">Associer fiche médecin…</option>
                          {doctors.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.fullName}
                            </option>
                          ))}
                        </select>
                      )}

                      {isAdmin && !isSelfLockedAdmin && (
                        <button
                          type="button"
                          disabled={!isDirty || savingUid === m.uid}
                          onClick={() => void handleSaveUserRole(m)}
                          className="min-h-[42px] px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {savedUid === m.uid ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Enregistré</span>
                            </>
                          ) : savingUid === m.uid ? (
                            <span>Validation…</span>
                          ) : (
                            <span>Enregistrer</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Accès granulaires par service */}
                  <div className="p-3 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#0B2239]">
                        Accès par service autorisés
                      </span>
                      {draft.role === 'admin' ? (
                        <span className="text-[11px] font-medium text-teal-800">
                          Administrateur : tous les 13 services actifs par défaut
                        </span>
                      ) : draft.role === 'directeur_general' ? (
                        <span className="text-[11px] font-medium text-violet-800">
                          Directeur Général : visualisation des 13 rubriques en lecture seule
                        </span>
                      ) : draft.role === 'aucun' ? (
                        <span className="text-[11px] text-amber-700">
                          Attribuez un service ou rôle actif ci-dessus pour débloquer les modules
                        </span>
                      ) : !isReadOnly ? (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(m.uid, {
                              allowedServices: [...(DEFAULT_SERVICES_BY_ROLE[draft.role] ?? [])],
                            })
                          }
                          className="text-[11px] font-medium text-teal-800 hover:underline cursor-pointer"
                        >
                          Réinitialiser selon « {ROLE_LABELS[draft.role]} »
                        </button>
                      ) : null}
                    </div>

                    {draft.role !== 'aucun' && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {ASSIGNABLE_SERVICES.map((svc) => {
                          const checked =
                            draft.role === 'admin' ||
                            draft.role === 'directeur_general' ||
                            draft.allowedServices.includes(svc.id);
                          const disabled =
                            isReadOnly ||
                            draft.role === 'admin' ||
                            draft.role === 'directeur_general' ||
                            isSelfLockedAdmin ||
                            (checked && draft.allowedServices.length <= 1);
                          return (
                            <label
                              key={svc.id}
                              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-2 transition-colors ${
                                checked
                                  ? 'bg-teal-50/70 border-teal-300 text-[#0B2239] font-medium'
                                  : 'bg-white border-slate-200 text-slate-600'
                              } ${disabled ? 'opacity-80 cursor-default' : 'cursor-pointer hover:border-teal-400'}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() => toggleDraftService(m.uid, svc.id)}
                                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                              />
                              <span className="truncate">{svc.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Paramètres & Initialisation données fictives */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Identité, logo &amp; coordonnées de l’établissement
            </h2>
            {savedSettings && (
              <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Enregistré
              </span>
            )}
          </div>

          {/* Import du logo de l'établissement */}
          <div className="p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ClinicLogoMark
                  logoDataUrl={logoDataUrl}
                  clinicName={clinicName || 'Établissement'}
                  className="w-14 h-14"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0B2239]">Logo officiel</p>
                  <p className="text-[11px] text-slate-500">
                    Affiché dans l’espace de travail et sur tous les dossiers, devis, factures et ordonnances.
                  </p>
                </div>
              </div>

              {isAdmin && (
                <div className="flex items-center gap-2 shrink-0">
                  <label className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>
                      {processingLogo
                        ? 'Traitement…'
                        : logoDataUrl
                          ? 'Remplacer'
                          : 'Importer un logo'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={(e) => void handleLogoUpload(e)}
                      className="sr-only"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      disabled={processingLogo}
                      onClick={() => void handleRemoveLogo()}
                      className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Retirer</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {logoError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                {logoError}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nom de l’établissement *
            </label>
            <input
              type="text"
              required
              disabled={isReadOnly}
              minLength={2}
              maxLength={120}
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Adresse mail
              </label>
              <input
                type="email"
                disabled={isReadOnly}
                maxLength={160}
                value={clinicEmail}
                onChange={(e) => setClinicEmail(e.target.value)}
                placeholder="contact@etablissement.cg"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="tel"
                disabled={isReadOnly}
                maxLength={40}
                value={clinicPhone}
                onChange={(e) => setClinicPhone(e.target.value)}
                placeholder="+242 06 600 00 00"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Localisation / Adresse physique
            </label>
            <input
              type="text"
              disabled={isReadOnly}
              maxLength={200}
              value={clinicLocation}
              onChange={(e) => setClinicLocation(e.target.value)}
              placeholder="Ex. : Avenue de l’OUA, Quartier Bacongo"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Numéro de registre d’entreprise (RCCM / NIU)
            </label>
            <input
              type="text"
              disabled={isReadOnly}
              maxLength={80}
              value={businessRegNumber}
              onChange={(e) => setBusinessRegNumber(e.target.value)}
              placeholder="Ex. : RCCM CG-BZV-01-2025-B12-00412"
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ville</label>
              <select
                disabled={isReadOnly}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600"
              >
                {CONGO_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pays</label>
              <input
                type="text"
                disabled
                value="République du Congo"
                className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-200 bg-slate-50 text-slate-600 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Monnaie</label>
              <input
                type="text"
                disabled
                value="FCFA"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-600 rounded-lg font-mono"
              />
            </div>
          </div>

          {isAdmin && (
            <button
              type="submit"
              disabled={savingSettings || processingLogo}
              className="min-h-[42px] px-4 py-2 text-xs font-medium text-white bg-[#0B2239] hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {savingSettings ? 'Enregistrement…' : 'Enregistrer les paramètres'}
            </button>
          )}
        </form>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="w-4 h-4 text-teal-700" />
              <span>Jeu de données fictives (République du Congo)</span>
            </div>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Charge un jeu d’essai 100 % fictif isolé dans votre établissement (3 médecins
              ONMC-CG, 6 patients avec CAMU/AGC/NSIA, 6 volets médicaux confidentiels et 4 passages
              guérite).
            </p>
          </div>

          <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100">
            <span className="text-xs text-slate-500">
              {clinic?.demoSeeded ? 'Données fictives déjà chargées' : 'Prêt à initialiser'}
            </span>
            {isAdmin ? (
              <button
                type="button"
                disabled={seeding || Boolean(clinic?.demoSeeded)}
                onClick={() => void handleSeedDemo()}
                className="min-h-[42px] px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
              >
                {seeding
                  ? 'Chargement…'
                  : clinic?.demoSeeded
                    ? 'Initialisé'
                    : 'Charger les données fictives'}
              </button>
            ) : (
              <span className="text-xs font-medium text-slate-500">
                Lecture seule (réservé à l’administrateur)
              </span>
            )}
          </div>
        </div>
      </div>

      {canCreateClinic && (
        <div className="bg-white border border-red-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#0B2239]">
                  Supprimer un établissement
                </h2>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Option visible et autorisée exclusivement pour{' '}
                  <span className="font-semibold text-[#0B2239]">{CLINIC_CREATOR_EMAIL}</span>.
                  Efface définitivement l’établissement choisi et toutes ses données associées.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {managedClinics.length > 1 && (
                <select
                  aria-label="Choisir l’établissement à supprimer"
                  value={selectedDeleteClinicId}
                  onChange={(e) => setSelectedDeleteClinicId(e.target.value)}
                  className="min-h-[42px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white min-w-[220px]"
                >
                  {managedClinics.map((c) => (
                    <option key={c.clinicId} value={c.clinicId}>
                      {c.name} ({c.city})
                      {c.clinicId === clinicId ? ' · Actif' : ''}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => {
                  const target =
                    managedClinics.find((c) => c.clinicId === selectedDeleteClinicId) ??
                    managedClinics.find((c) => c.clinicId === clinicId) ??
                    clinic;
                  if (target) setDeleteTargetClinic(target);
                }}
                className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Supprimer cet établissement</span>
              </button>
            </div>
          </div>

          {deletedClinicNotice && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
              <span>{deletedClinicNotice}</span>
              <button
                type="button"
                onClick={() => setDeletedClinicNotice(null)}
                className="text-emerald-800 font-semibold shrink-0 cursor-pointer"
              >
                OK
              </button>
            </div>
          )}
        </div>
      )}

      {/* Matrice des règles Firestore par service */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Matrice d’accès appliquée par les règles Firestore (par service et rôle)
          </h2>
        </div>

        {/* Vue mobile en cartes */}
        <div className="md:hidden divide-y divide-slate-100 text-xs">
          {[
            {
              role: 'En attente (aucun)',
              guerite: 'Refusé',
              patients: 'Refusé',
              medical: 'Refusé',
              spec: 'Refusé',
              admin: 'Refusé',
            },
            {
              role: 'Service Guérite',
              guerite: 'Lecture + Entrée/Sortie',
              patients: 'Refusé',
              medical: 'Refusé',
              spec: 'Refusé',
              admin: 'Refusé',
            },
            {
              role: 'Service Accueil',
              guerite: 'Lecture seule',
              patients: 'Patients, RDV, Devis & Fact. émises',
              medical: 'Refusé',
              spec: 'Lecture pharmacie',
              admin: 'Refusé',
            },
            {
              role: 'Service Caisse',
              guerite: 'Refusé',
              patients: 'Caisse FCFA, Reçus, Clôtures & Factures',
              medical: 'Refusé',
              spec: 'Lecture pharmacie',
              admin: 'Refusé',
            },
            {
              role: 'Service Laboratoire',
              guerite: 'Refusé',
              patients: 'Identité patients (lecture)',
              medical: 'Refusé',
              spec: 'Analyses & Résultats labo',
              admin: 'Refusé',
            },
            {
              role: 'Service Pharmacie',
              guerite: 'Refusé',
              patients: 'Identité patients (lecture)',
              medical: 'Lecture ordonnances',
              spec: 'Stock médicaments & Seuils',
              admin: 'Refusé',
            },
            {
              role: 'Infirmier / Médecin',
              guerite: 'Lecture seule',
              patients: 'Lecture + Édition',
              medical: 'Dossier complet, Ordo & Lits',
              spec: 'Labo & Pharmacie',
              admin: 'Refusé',
            },
            {
              role: 'Directeur Général',
              guerite: 'Lecture seule',
              patients: 'Lecture seule intégrale',
              medical: 'Lecture seule intégrale',
              spec: 'Lecture seule intégrale',
              admin: 'Rôles & Audit (lecture seule)',
            },
            {
              role: 'Administrateur',
              guerite: 'Complet',
              patients: 'Complet',
              medical: 'Complet',
              spec: 'Complet',
              admin: 'Rôles, Logo & Audit',
            },
          ].map((row) => (
            <div key={row.role} className="p-4 space-y-1.5">
              <p className="font-semibold text-sm text-[#0B2239]">{row.role}</p>
              <p className="text-slate-600">
                <span className="font-medium text-slate-800">Guérite :</span> {row.guerite}
              </p>
              <p className="text-slate-600">
                <span className="font-medium text-slate-800">Patients &amp; Caisse :</span>{' '}
                {row.patients}
              </p>
              <p className="text-slate-600">
                <span className="font-medium text-slate-800">Médical :</span> {row.medical}
              </p>
              <p className="text-slate-600">
                <span className="font-medium text-slate-800">Labo &amp; Pharmacie :</span> {row.spec}
              </p>
              <p className="text-slate-600">
                <span className="font-medium text-slate-800">Admin &amp; Audit :</span> {row.admin}
              </p>
            </div>
          ))}
        </div>

        {/* Tableau Desktop */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4 font-medium">Service / Rôle</th>
                <th className="py-2.5 px-4 font-medium">Guérite</th>
                <th className="py-2.5 px-4 font-medium">Patients &amp; Caisse FCFA</th>
                <th className="py-2.5 px-4 font-medium">Dossier médical &amp; Lits</th>
                <th className="py-2.5 px-4 font-medium">Labo &amp; Pharmacie</th>
                <th className="py-2.5 px-4 font-medium">Rôles &amp; Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">En attente (aucun)</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Service Guérite</td>
                <td className="py-2.5 px-4 text-emerald-700">Lecture + Entrée/Sortie</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Service Accueil</td>
                <td className="py-2.5 px-4 text-slate-700">Lecture seule</td>
                <td className="py-2.5 px-4 text-emerald-700">Patients, RDV, Devis &amp; Fact. émises</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-slate-700">Lecture pharmacie</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Service Caisse</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-emerald-700">Caisse FCFA, Reçus, Clôtures &amp; Factures</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-slate-700">Lecture pharmacie</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Service Laboratoire</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-slate-700">Identité patients (lecture)</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-emerald-700">Demandes &amp; Résultats labo</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Service Pharmacie</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
                <td className="py-2.5 px-4 text-slate-700">Identité patients (lecture)</td>
                <td className="py-2.5 px-4 text-teal-800">Lecture ordonnances</td>
                <td className="py-2.5 px-4 text-emerald-700">Stock médicaments &amp; Seuils</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Infirmier / Médecin</td>
                <td className="py-2.5 px-4 text-slate-700">Lecture seule</td>
                <td className="py-2.5 px-4 text-emerald-700">Lecture + Édition</td>
                <td className="py-2.5 px-4 text-emerald-700">Dossier complet &amp; Ordo</td>
                <td className="py-2.5 px-4 text-emerald-700">Labo &amp; Pharmacie</td>
                <td className="py-2.5 px-4 text-red-700">Refusé</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-violet-900">Directeur Général</td>
                <td className="py-2.5 px-4 text-violet-800">Lecture seule</td>
                <td className="py-2.5 px-4 text-violet-800">Lecture seule intégrale</td>
                <td className="py-2.5 px-4 text-violet-800">Lecture seule intégrale</td>
                <td className="py-2.5 px-4 text-violet-800">Lecture seule intégrale</td>
                <td className="py-2.5 px-4 text-violet-800">Lecture seule (aucune édition)</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-900">Administrateur</td>
                <td className="py-2.5 px-4 text-emerald-700">Complet (son centre)</td>
                <td className="py-2.5 px-4 text-emerald-700">Complet (son centre)</td>
                <td className="py-2.5 px-4 text-emerald-700">Complet (son centre)</td>
                <td className="py-2.5 px-4 text-emerald-700">Complet (son centre)</td>
                <td className="py-2.5 px-4 text-emerald-700">Complet (son centre)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <CreateStaffAccountModal
        open={createAccountOpen}
        doctors={doctors}
        onClose={() => setCreateAccountOpen(false)}
        onCreated={handleStaffCreated}
      />

      {canCreateClinic && (
        <DeleteClinicModal
          open={Boolean(deleteTargetClinic)}
          clinicTarget={deleteTargetClinic}
          isActiveClinic={deleteTargetClinic?.clinicId === clinicId}
          onClose={() => setDeleteTargetClinic(null)}
          onDeleted={(deletedName, switchedToName) =>
            setDeletedClinicNotice(
              switchedToName
                ? `L’établissement « ${deletedName} » a été définitivement supprimé. Basculement vers « ${switchedToName} ».`
                : `L’établissement « ${deletedName} » a été définitivement supprimé.`,
            )
          }
        />
      )}
    </div>
  );
}
