import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { recordAuditLog } from '../lib/audit';
import { deleteClinicCompletely, DeleteClinicResult } from '../lib/deleteClinic';
import { auth, db, getSecondaryAuth, googleProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { clampString } from '../lib/formatters';
import { isValidClinicLogoDataUrl } from '../lib/clinicLogo';
import {
  AccountStatus,
  ActiveRole,
  Clinic,
  DEFAULT_SERVICES_BY_ROLE,
  resolveAllowedServices,
  ServiceModuleId,
  UserAccount,
  UserRole,
} from '../types/clinic';

export interface CreateClinicInput {
  name: string;
  city: string;
  email?: string;
  location?: string;
  phone?: string;
  businessRegNumber?: string;
  logoDataUrl?: string;
}

export interface CreateStaffAccountInput {
  fullName: string;
  email: string;
  password: string;
  role: ActiveRole;
  linkedDoctorId?: string;
  allowedServices: ServiceModuleId[];
}

export type SessionLockReason = 'manual' | 'inactivity';
export type PostAuthIntent = 'signin' | 'create_clinic' | 'join_clinic';

export const CLINIC_CREATOR_EMAIL = 'venceslasrabe@gmail.com';

export function canEmailCreateClinic(
  email?: string | null,
  emailVerified?: boolean,
): boolean {
  return Boolean(
    emailVerified &&
      email &&
      email.trim().toLowerCase() === CLINIC_CREATOR_EMAIL,
  );
}

interface AuthContextValue {
  authReady: boolean;
  profileReady: boolean;
  firebaseUser: User | null;
  userAccount: UserAccount | null;
  clinic: Clinic | null;
  clinicId: string;
  effectiveRole: UserRole;
  effectiveServices: ServiceModuleId[];
  isActiveAccount: boolean;
  canCreateClinic: boolean;
  managedClinics: Clinic[];
  switchingClinic: boolean;
  switchClinic: (targetClinic: Clinic) => Promise<void>;
  deletingClinicId: string | null;
  deleteClinic: (targetClinic: Clinic) => Promise<DeleteClinicResult>;
  needsEmailVerification: boolean;
  needsClinicOnboarding: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signingIn: boolean;
  justSignedOut: boolean;
  dismissSignedOutNotice: () => void;
  postAuthIntent: PostAuthIntent;
  setPostAuthIntent: (intent: PostAuthIntent) => void;
  sessionLocked: boolean;
  lockReason: SessionLockReason | null;
  unlockError: string | null;
  unlocking: boolean;
  inactivityMinutes: number;
  setInactivityMinutes: (minutes: number) => void;
  lockSession: (reason?: SessionLockReason) => void;
  unlockSessionWithGoogle: () => Promise<void>;
  unlockSessionWithPassword: (password: string) => Promise<void>;
  rotateClinicJoinCode: () => Promise<string>;
  signInWithEmail: (email: string, password: string, intent?: PostAuthIntent) => Promise<void>;
  createStaffAccount: (
    input: CreateStaffAccountInput,
  ) => Promise<{ ok: boolean; email?: string; verificationSent?: boolean; error?: string }>;
  resetPassword: (email: string) => Promise<{ ok: boolean; message: string }>;
  resendVerificationEmail: () => Promise<{ ok: boolean; message: string }>;
  refreshEmailVerification: () => Promise<boolean>;
  signInWithGoogle: (intent?: PostAuthIntent) => Promise<void>;
  cancelSignIn: () => void;
  signOut: () => Promise<void>;
  createClinic: (input: CreateClinicInput) => Promise<void>;
  joinClinicByCode: (rawCode: string) => Promise<{ ok: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function generateClinicJoinCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `CG-${suffix}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [managedClinics, setManagedClinics] = useState<Clinic[]>([]);
  const [switchingClinic, setSwitchingClinic] = useState(false);
  const [deletingClinicId, setDeletingClinicId] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [justSignedOut, setJustSignedOut] = useState(false);
  const [postAuthIntent, setPostAuthIntent] = useState<PostAuthIntent>('signin');
  const [sessionLocked, setSessionLocked] = useState(false);
  const [lockReason, setLockReason] = useState<SessionLockReason | null>(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [inactivityMinutes, setInactivityMinutes] = useState(10);
  const signInAttemptRef = useRef(0);
  const signInTimerRef = useRef<number | null>(null);
  const unlockAttemptRef = useRef(0);
  const unlockTimerRef = useRef<number | null>(null);
  const pendingDisplayNameRef = useRef<string>('');

  const clearSignInTimer = useCallback(() => {
    if (signInTimerRef.current !== null) {
      window.clearTimeout(signInTimerRef.current);
      signInTimerRef.current = null;
    }
  }, []);

  const clearUnlockTimer = useCallback(() => {
    if (unlockTimerRef.current !== null) {
      window.clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearSignInTimer();
      clearUnlockTimer();
    };
  }, [clearSignInTimer, clearUnlockTimer]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setEmailVerified(Boolean(user?.emailVerified));
      setAuthReady(true);
      if (user) {
        clearSignInTimer();
        signInAttemptRef.current += 1;
        setSigningIn(false);
        setAuthError(null);
        setJustSignedOut(false);
      }
      if (!user) {
        clearUnlockTimer();
        unlockAttemptRef.current += 1;
        setSessionLocked(false);
        setLockReason(null);
        setUnlockError(null);
        setUnlocking(false);
        setUserAccount(null);
        setClinic(null);
        setProfileReady(true);
      } else {
        setProfileReady(false);
      }
    });
    return unsubscribe;
  }, [clearSignInTimer, clearUnlockTimer]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (!emailVerified) {
      setUserAccount(null);
      setClinic(null);
      setProfileReady(true);
      return;
    }

    const uid = firebaseUser.uid;
    const userDocRef = doc(db, 'users', uid);
    let cancelled = false;
    let profileBootstrapped = false;

    const ensureProfileExists = async () => {
      try {
        let snap;
        try {
          snap = await getDoc(userDocRef);
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code ?? '')
              : '';
          if (code === 'permission-denied') {
            await firebaseUser.getIdToken(true);
            snap = await getDoc(userDocRef);
          } else {
            throw err;
          }
        }
        if (!snap.exists() && !cancelled) {
          const fallbackName =
            pendingDisplayNameRef.current ||
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'Utilisateur';
          await setDoc(userDocRef, {
            uid,
            email: clampString(firebaseUser.email || 'utilisateur@exemple.com', 160),
            displayName: clampString(fallbackName, 100),
            clinicId: '',
            clinicName: '',
            role: 'aucun' as UserRole,
            status: 'en_attente' as AccountStatus,
            linkedDoctorId: '',
            allowedServices: [] as ServiceModuleId[],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pendingDisplayNameRef.current = '';
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Erreur initialisation profil utilisateur:', error);
          setAuthError(
            'Impossible de charger ou créer votre profil utilisateur. Vérifiez votre connexion ou reconnectez-vous.',
          );
          setProfileReady(true);
        }
      } finally {
        profileBootstrapped = true;
      }
    };

    void ensureProfileExists();

    const unsubscribe = onSnapshot(
      userDocRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          setUserAccount({
            id: snapshot.id,
            uid: data.uid,
            email: data.email,
            displayName: data.displayName,
            clinicId: data.clinicId ?? '',
            clinicName: data.clinicName ?? '',
            role: (data.role as UserRole) ?? 'aucun',
            status: (data.status as AccountStatus) ?? 'en_attente',
            linkedDoctorId: data.linkedDoctorId ?? '',
            allowedServices: Array.isArray(data.allowedServices)
              ? (data.allowedServices as ServiceModuleId[])
              : undefined,
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
          });
          setProfileReady(true);
        } else {
          setUserAccount(null);
          if (profileBootstrapped) {
            setProfileReady(true);
          }
        }
      },
      (error) => {
        console.error('Erreur lecture profil utilisateur:', error);
        setAuthError(
          'Connexion authentifiée, mais impossible de lire votre profil utilisateur pour le moment. Réessayez.',
        );
        setProfileReady(true);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, firebaseUser, emailVerified]);

  const clinicId = userAccount?.clinicId ?? '';
  const needsEmailVerification = Boolean(firebaseUser && !emailVerified);
  const canCreateClinic = canEmailCreateClinic(firebaseUser?.email, emailVerified);
  const needsClinicOnboarding = Boolean(firebaseUser && emailVerified && profileReady && !clinicId);

  const effectiveRole: UserRole =
    canCreateClinic && clinicId
      ? 'admin'
      : clinicId && userAccount && userAccount.status === 'actif'
        ? userAccount.role
        : 'aucun';

  const isActiveAccount =
    Boolean(emailVerified) &&
    Boolean(clinicId) &&
    (canCreateClinic ||
      (userAccount !== null &&
        userAccount.status === 'actif' &&
        userAccount.role !== 'aucun'));

  const effectiveServices: ServiceModuleId[] = isActiveAccount
    ? resolveAllowedServices(effectiveRole, userAccount?.allowedServices)
    : [];

  // Liste complète des établissements accessible uniquement à l'administrateur principal (venceslasrabe@gmail.com)
  useEffect(() => {
    if (!firebaseUser || !canCreateClinic) {
      setManagedClinics([]);
      return;
    }

    const path = 'clinics';
    const q = query(
      collection(db, 'clinics'),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: Clinic[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            clinicId: d.clinicId ?? docSnap.id,
            name: d.name ?? 'Centre de Santé',
            city: d.city ?? 'Brazzaville',
            country: 'République du Congo',
            currency: 'FCFA',
            email: d.email ?? '',
            location: d.location ?? '',
            phone: d.phone ?? '',
            businessRegNumber: d.businessRegNumber ?? '',
            logoDataUrl: d.logoDataUrl ?? '',
            joinCode: d.joinCode ?? '',
            ownerUid: d.ownerUid ?? '',
            demoSeeded: Boolean(d.demoSeeded),
            createdAt: d.createdAt ?? null,
            updatedAt: d.updatedAt ?? null,
          };
        });
        setManagedClinics(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );

    return unsubscribe;
  }, [firebaseUser, canCreateClinic]);

  // Écoute les métadonnées de l'établissement uniquement si le compte est actif dans cet établissement
  useEffect(() => {
    if (!firebaseUser || !isActiveAccount || !clinicId) {
      setClinic(null);
      return;
    }

    const path = `clinics/${clinicId}`;
    const unsubscribe = onSnapshot(
      doc(db, 'clinics', clinicId),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setClinic({
            clinicId: d.clinicId,
            name: d.name,
            city: d.city,
            country: 'République du Congo',
            currency: 'FCFA',
            email: d.email ?? '',
            location: d.location ?? '',
            phone: d.phone ?? '',
            businessRegNumber: d.businessRegNumber ?? '',
            logoDataUrl: d.logoDataUrl ?? '',
            joinCode: d.joinCode,
            ownerUid: d.ownerUid,
            demoSeeded: Boolean(d.demoSeeded),
            createdAt: d.createdAt ?? null,
            updatedAt: d.updatedAt ?? null,
          });
        } else {
          setClinic(null);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      },
    );

    return unsubscribe;
  }, [firebaseUser, isActiveAccount, clinicId]);

  const cancelSignIn = useCallback(() => {
    signInAttemptRef.current += 1;
    clearSignInTimer();
    setSigningIn(false);
    setAuthError('Tentative de connexion interrompue. Vous pouvez réessayer.');
  }, [clearSignInTimer]);

  const dismissSignedOutNotice = useCallback(() => {
    setJustSignedOut(false);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithEmail = async (
    email: string,
    password: string,
    intent?: PostAuthIntent,
  ) => {
    if (intent) {
      setPostAuthIntent(intent);
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setAuthError('Veuillez saisir votre adresse mail et votre mot de passe.');
      return;
    }
    const attemptId = ++signInAttemptRef.current;
    clearSignInTimer();
    setAuthError(null);
    setJustSignedOut(false);
    setSigningIn(true);
    signInTimerRef.current = window.setTimeout(() => {
      if (signInAttemptRef.current === attemptId) {
        signInAttemptRef.current += 1;
        setSigningIn(false);
        setAuthError(
          'La connexion met trop de temps à répondre. Vérifiez votre connexion Internet et réessayez.',
        );
      }
    }, 20000);
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      if (signInAttemptRef.current !== attemptId) return;
      if (!cred.user.emailVerified) {
        setEmailVerified(false);
      } else {
        await cred.user.getIdToken(true);
        setEmailVerified(true);
      }
    } catch (error) {
      if (signInAttemptRef.current !== attemptId) return;
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/admin-restricted-operation' ||
        code === 'auth/configuration-not-found'
      ) {
        setAuthError(
          'La méthode « E-mail / Mot de passe » n’est pas encore activée dans Firebase Authentication (Console Firebase → Authentication → Sign-in method → E-mail/Mot de passe). Vous pouvez aussi utiliser « Continuer avec Google » ci-dessous.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError(
          'Adresse mail ou mot de passe incorrect. Si ce compte a été ouvert avec Google, cliquez sur « Continuer avec Google » ci-dessous ou sur « Mot de passe oublié ? ».',
        );
      } else if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
        setAuthError('Le format de l’adresse mail est invalide.');
      } else if (code === 'auth/missing-password') {
        setAuthError('Veuillez saisir votre mot de passe.');
      } else if (code === 'auth/user-disabled') {
        setAuthError('Ce compte utilisateur a été désactivé.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Trop de tentatives échouées. Patientez quelques minutes ou réinitialisez votre mot de passe.');
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Erreur réseau. Vérifiez votre connexion Internet puis réessayez.');
      } else {
        setAuthError(
          `Impossible de vous connecter avec le formulaire${code ? ` (${code})` : ''}.`,
        );
      }
    } finally {
      if (signInAttemptRef.current === attemptId) {
        clearSignInTimer();
        setSigningIn(false);
      }
    }
  };

  const createStaffAccount = async (
    input: CreateStaffAccountInput,
  ): Promise<{ ok: boolean; email?: string; verificationSent?: boolean; error?: string }> => {
    if (!firebaseUser || !clinic || !clinicId || effectiveRole !== 'admin') {
      return { ok: false, error: 'Action réservée à l’administrateur de l’établissement.' };
    }

    const cleanName = clampString(input.fullName, 100);
    const cleanEmail = input.email.trim();
    const password = input.password;
    const role = input.role;

    if (role === 'admin' && !canCreateClinic) {
      return {
        ok: false,
        error: `La délégation d’un deuxième administrateur est réservée à ${CLINIC_CREATOR_EMAIL}.`,
      };
    }

    if (cleanName.length < 2) {
      return { ok: false, error: 'Saisissez le nom complet (2 caractères minimum).' };
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Saisissez une adresse mail valide.' };
    }
    if (password.length < 6) {
      return { ok: false, error: 'Le mot de passe doit contenir au moins 6 caractères.' };
    }

    const nextLinkedDoctor = role === 'medecin' ? clampString(input.linkedDoctorId ?? '', 128) : '';
    const nextServices =
      role === 'admin'
        ? DEFAULT_SERVICES_BY_ROLE.admin
        : role === 'directeur_general'
          ? DEFAULT_SERVICES_BY_ROLE.directeur_general
          : resolveAllowedServices(role, input.allowedServices);

    const secondaryAuth = getSecondaryAuth();
    let createdUser: User | null = null;

    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
      createdUser = cred.user;

      try {
        await updateProfile(createdUser, { displayName: cleanName });
      } catch {
        // Non bloquant : le nom complet est enregistré dans Firestore
      }

      let verificationSent = false;
      try {
        await sendEmailVerification(createdUser);
        verificationSent = true;
      } catch {
        verificationSent = false;
      }

      const newUid = createdUser.uid;
      const canonicalEmail = clampString(createdUser.email || cleanEmail.toLowerCase(), 160);
      const actorName = clampString(
        userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
        100,
      );

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'clinics', clinicId, 'members', newUid), {
          uid: newUid,
          email: canonicalEmail,
          displayName: cleanName,
          clinicId,
          role,
          status: 'actif' as AccountStatus,
          linkedDoctorId: nextLinkedDoctor,
          allowedServices: nextServices,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'users', newUid), {
          uid: newUid,
          email: canonicalEmail,
          displayName: cleanName,
          clinicId,
          clinicName: clampString(clinic.name, 120),
          role,
          status: 'actif' as AccountStatus,
          linkedDoctorId: nextLinkedDoctor,
          allowedServices: nextServices,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (role === 'medecin' && nextLinkedDoctor) {
          batch.update(doc(db, 'clinics', clinicId, 'doctors', nextLinkedDoctor), {
            linkedUserId: newUid,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();

        await recordAuditLog({
          clinicId,
          action: 'creation',
          entityType: 'utilisateur',
          entityId: newUid,
          entityLabel: `${cleanName} (${canonicalEmail})`,
          details: clampString(
            `Compte personnel créé dans l’établissement · Rôle : ${role} · Services : ${nextServices.join(', ')}.`,
            400,
          ),
          actorUid: firebaseUser.uid,
          actorName,
          actorRole: 'admin',
        });

        return { ok: true, email: canonicalEmail, verificationSent };
      } catch (firestoreErr) {
        try {
          await createdUser.delete();
        } catch {
          // ignore cleanup failure
        }
        const msg =
          firestoreErr instanceof Error ? firestoreErr.message : String(firestoreErr);
        return {
          ok: false,
          error: msg.includes('permission-denied')
            ? 'Refus des règles Firestore lors du rattachement du compte.'
            : 'Impossible d’enregistrer le profil du compte dans l’établissement.',
        };
      }
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/admin-restricted-operation' ||
        code === 'auth/configuration-not-found'
      ) {
        return {
          ok: false,
          error:
            'La méthode « E-mail / Mot de passe » n’est pas encore activée dans Firebase Authentication (Console Firebase → Authentication → Sign-in method → E-mail/Mot de passe).',
        };
      }
      if (code === 'auth/email-already-in-use') {
        return {
          ok: false,
          error: 'Un compte existe déjà avec cette adresse mail.',
        };
      }
      if (code === 'auth/weak-password') {
        return { ok: false, error: 'Mot de passe trop faible : utilisez au moins 6 caractères.' };
      }
      if (code === 'auth/invalid-email') {
        return { ok: false, error: 'Adresse mail invalide.' };
      }
      if (code === 'auth/network-request-failed') {
        return { ok: false, error: 'Erreur réseau. Vérifiez votre connexion Internet.' };
      }
      return {
        ok: false,
        error: `Impossible de créer le compte pour le moment${code ? ` (${code})` : ''}.`,
      };
    } finally {
      try {
        await firebaseSignOut(secondaryAuth);
      } catch {
        // ignore secondary signOut error
      }
    }
  };

  const resetPassword = async (email: string): Promise<{ ok: boolean; message: string }> => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      return {
        ok: false,
        message: 'Saisissez d’abord votre adresse mail pour recevoir le lien de réinitialisation.',
      };
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      return {
        ok: true,
        message: `Un e-mail de réinitialisation a été envoyé à ${cleanEmail} (vérifiez aussi les spams). Ce lien permet aussi de définir un mot de passe pour vous connecter par adresse mail sur un compte Google.`,
      };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/invalid-email') {
        return { ok: false, message: 'Format d’adresse mail invalide.' };
      }
      if (code === 'auth/too-many-requests') {
        return { ok: false, message: 'Trop de demandes. Patientez quelques instants.' };
      }
      return {
        ok: false,
        message: 'Impossible d’envoyer l’e-mail de réinitialisation pour cette adresse.',
      };
    }
  };

  const resendVerificationEmail = async (): Promise<{ ok: boolean; message: string }> => {
    if (!firebaseUser) {
      return { ok: false, message: 'Session expirée.' };
    }
    try {
      await sendEmailVerification(firebaseUser);
      return {
        ok: true,
        message: `E-mail de vérification envoyé à ${firebaseUser.email || 'votre adresse'}.`,
      };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/too-many-requests') {
        return {
          ok: false,
          message: 'Un e-mail vient déjà d’être envoyé. Patientez une minute avant de renvoyer.',
        };
      }
      return { ok: false, message: 'Impossible de renvoyer l’e-mail de vérification.' };
    }
  };

  const refreshEmailVerification = async (): Promise<boolean> => {
    if (!firebaseUser) return false;
    await firebaseUser.reload();
    await firebaseUser.getIdToken(true);
    const verified = Boolean(auth.currentUser?.emailVerified ?? firebaseUser.emailVerified);
    if (verified) {
      setProfileReady(false);
    }
    setEmailVerified(verified);
    return verified;
  };

  const signInWithGoogle = async (intent?: PostAuthIntent) => {
    if (intent) {
      setPostAuthIntent(intent);
    }
    const attemptId = ++signInAttemptRef.current;
    clearSignInTimer();
    setAuthError(null);
    setJustSignedOut(false);
    setSigningIn(true);

    // Garde-fou : si le pop-up est bloqué silencieusement ou ne répond pas dans l'iframe
    signInTimerRef.current = window.setTimeout(() => {
      if (signInAttemptRef.current === attemptId && !auth.currentUser) {
        signInAttemptRef.current += 1;
        setSigningIn(false);
        setAuthError(
          'La fenêtre Google ne répond pas (pop-up bloqué ou fermé). Autorisez les pop-ups ou ouvrez l’application dans un nouvel onglet, puis réessayez.',
        );
      }
    }, 20000);

    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      if (signInAttemptRef.current !== attemptId) return;
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      const msg = error instanceof Error ? error.message : String(error);

      if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setAuthError(
          'Votre navigateur a bloqué la fenêtre de connexion Google. Autorisez les pop-ups pour ce site ou ouvrez l’application dans un nouvel onglet.',
        );
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        msg.includes('popup-closed-by-user') ||
        msg.includes('cancelled-popup-request')
      ) {
        setAuthError(
          'La fenêtre de connexion Google a été fermée avant la fin. Cliquez à nouveau pour réessayer.',
        );
      } else if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setAuthError(
          `Ce domaine (${host || 'actuel'}) n’est pas encore autorisé dans Firebase Authentication pour la connexion Google. Ajoutez-le dans Console Firebase → Authentication → Settings → Domaines autorisés.`,
        );
      } else if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
        setAuthError(
          'Problème de connexion réseau avec Google. Vérifiez votre accès Internet puis réessayez.',
        );
      } else if (
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('operation-not-supported-in-this-environment')
      ) {
        setAuthError(
          'La connexion par fenêtre pop-up n’est pas prise en charge ici (cookies tiers bloqués ou navigation restreinte). Ouvrez l’application dans un nouvel onglet.',
        );
      } else {
        setAuthError(
          'Impossible de finaliser la connexion Google. Autorisez les pop-ups ou ouvrez dans un nouvel onglet, puis réessayez.',
        );
      }
    } finally {
      if (signInAttemptRef.current === attemptId) {
        clearSignInTimer();
        setSigningIn(false);
      }
    }
  };

  const signOut = async () => {
    setAuthError(null);
    clearSignInTimer();
    signInAttemptRef.current += 1;
    setSigningIn(false);
    clearUnlockTimer();
    unlockAttemptRef.current += 1;
    setSessionLocked(false);
    setLockReason(null);
    setUnlockError(null);
    setUnlocking(false);
    setPostAuthIntent('signin');
    setJustSignedOut(true);
    await firebaseSignOut(auth);
  };

  const lockSession = useCallback(
    (reason: SessionLockReason = 'manual') => {
      if (!firebaseUser) return;
      clearUnlockTimer();
      unlockAttemptRef.current += 1;
      setUnlocking(false);
      setUnlockError(null);
      setLockReason(reason);
      setSessionLocked(true);
    },
    [firebaseUser, clearUnlockTimer],
  );

  const unlockSessionWithGoogle = useCallback(async () => {
    if (!firebaseUser) return;
    const attemptId = ++unlockAttemptRef.current;
    clearUnlockTimer();
    setUnlockError(null);
    setUnlocking(true);

    unlockTimerRef.current = window.setTimeout(() => {
      if (unlockAttemptRef.current === attemptId) {
        unlockAttemptRef.current += 1;
        setUnlocking(false);
        setUnlockError(
          'La fenêtre Google ne répond pas (pop-up bloqué ou fermé). Vérifiez les pop-ups puis réessayez ou déconnectez-vous.',
        );
      }
    }, 20000);

    try {
      await reauthenticateWithPopup(firebaseUser, googleProvider);
      if (unlockAttemptRef.current === attemptId) {
        clearUnlockTimer();
        setSessionLocked(false);
        setLockReason(null);
        setUnlockError(null);
      }
    } catch (error) {
      if (unlockAttemptRef.current !== attemptId) return;
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      const msg = error instanceof Error ? error.message : String(error);

      if (code === 'auth/user-mismatch' || msg.includes('user-mismatch')) {
        setUnlockError(
          `Veuillez sélectionner le compte actuellement connecté (${firebaseUser.email || 'utilisateur'}), ou utilisez « Se déconnecter ».`,
        );
      } else if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setUnlockError(
          'Votre navigateur a bloqué la fenêtre Google. Autorisez les pop-ups puis réessayez.',
        );
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        msg.includes('popup-closed-by-user')
      ) {
        setUnlockError('Ré-authentification annulée avant la fin. Cliquez pour réessayer.');
      } else if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnlockError(
          `Ce domaine (${host || 'actuel'}) n’est pas encore autorisé dans Firebase Authentication → Settings → Domaines autorisés.`,
        );
      } else {
        setUnlockError('Impossible de vérifier votre identité Google. Réessayez ou déconnectez-vous.');
      }
    } finally {
      if (unlockAttemptRef.current === attemptId) {
        clearUnlockTimer();
        setUnlocking(false);
      }
    }
  }, [firebaseUser, clearUnlockTimer]);

  const unlockSessionWithPassword = useCallback(
    async (password: string) => {
      if (!firebaseUser || !firebaseUser.email) return;
      if (!password) {
        setUnlockError('Veuillez saisir votre mot de passe.');
        return;
      }
      setUnlockError(null);
      setUnlocking(true);
      try {
        const credential = EmailAuthProvider.credential(firebaseUser.email, password);
        await reauthenticateWithCredential(firebaseUser, credential);
        setSessionLocked(false);
        setLockReason(null);
        setUnlockError(null);
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code ?? '')
            : '';
        if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
          setUnlockError('Mot de passe incorrect.');
        } else if (code === 'auth/too-many-requests') {
          setUnlockError('Trop de tentatives. Patientez un moment ou déconnectez-vous.');
        } else {
          setUnlockError('Impossible de vérifier le mot de passe. Réessayez ou déconnectez-vous.');
        }
      } finally {
        setUnlocking(false);
      }
    },
    [firebaseUser],
  );

  const rotateClinicJoinCode = useCallback(async (): Promise<string> => {
    if (!firebaseUser || !clinic || !clinicId || effectiveRole !== 'admin') {
      throw new Error('Action réservée à l’administrateur de l’établissement.');
    }

    let nextCode = generateClinicJoinCode();
    for (let i = 0; i < 4; i++) {
      if (nextCode !== clinic.joinCode) {
        try {
          const snap = await getDoc(doc(db, 'clinicCodes', nextCode));
          if (!snap.exists()) break;
        } catch {
          break;
        }
      }
      nextCode = generateClinicJoinCode();
    }

    const actorName = clampString(
      userAccount?.displayName || firebaseUser.displayName || 'Administrateur',
      100,
    );

    try {
      const batch = writeBatch(db);
      if (clinic.joinCode) {
        batch.delete(doc(db, 'clinicCodes', clinic.joinCode));
      }
      batch.set(doc(db, 'clinicCodes', nextCode), {
        joinCode: nextCode,
        clinicId,
        clinicName: clinic.name,
        city: clinic.city,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'clinics', clinicId), {
        joinCode: nextCode,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await recordAuditLog({
        clinicId,
        action: 'modification',
        entityType: 'parametre',
        entityId: clinicId,
        entityLabel: clinic.name,
        details: 'Rotation sécurisée du code d’accès équipe (ancien code révoqué).',
        actorUid: firebaseUser.uid,
        actorName,
        actorRole: 'admin',
      });

      return nextCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}/joinCode`);
    }
  }, [firebaseUser, clinic, clinicId, effectiveRole, userAccount?.displayName]);

  const resolveUserCreatedAt = async (uid: string): Promise<Timestamp> => {
    if (userAccount?.createdAt) {
      return userAccount.createdAt;
    }
    const snap = await getDoc(doc(db, 'users', uid));
    const ts = snap.data()?.createdAt;
    if (ts) return ts as Timestamp;
    throw new Error('Profil utilisateur incomplet : horodatage manquant.');
  };

  const createClinic = async (input: CreateClinicInput): Promise<void> => {
    if (!firebaseUser) return;
    if (!canCreateClinic) {
      throw new Error(
        `Action non autorisée : la création d’établissement est réservée à ${CLINIC_CREATOR_EMAIL}.`,
      );
    }
    const uid = firebaseUser.uid;
    const cleanName = clampString(input.name, 120);
    const cleanCity = clampString(input.city, 80);
    if (cleanName.length < 2 || cleanCity.length < 2) {
      throw new Error('Veuillez saisir le nom et la ville de l’établissement.');
    }
    const cleanClinicEmail = clampString(input.email ?? '', 160);
    const cleanLocation = clampString(input.location ?? '', 200);
    const cleanPhone = clampString(input.phone ?? '', 40);
    const cleanRegNumber = clampString(input.businessRegNumber ?? '', 80);
    const cleanLogo =
      input.logoDataUrl && isValidClinicLogoDataUrl(input.logoDataUrl)
        ? input.logoDataUrl
        : '';

    const email = clampString(userAccount?.email || firebaseUser.email || '', 160);
    const displayName = clampString(
      userAccount?.displayName || firebaseUser.displayName || email.split('@')[0] || 'Administrateur',
      100,
    );

    const clinicRef = doc(collection(db, 'clinics'));
    const newClinicId = clinicRef.id;

    let joinCode = generateClinicJoinCode();
    try {
      const existingCode = await getDoc(doc(db, 'clinicCodes', joinCode));
      if (existingCode.exists()) {
        joinCode = generateClinicJoinCode();
      }
    } catch {
      // ignore collision precheck error; batch commit enforces uniqueness via allow create
    }

    try {
      const existingCreatedAt = await resolveUserCreatedAt(uid);
      const batch = writeBatch(db);

      batch.set(clinicRef, {
        clinicId: newClinicId,
        name: cleanName,
        city: cleanCity,
        country: 'République du Congo',
        currency: 'FCFA',
        email: cleanClinicEmail,
        location: cleanLocation,
        phone: cleanPhone,
        businessRegNumber: cleanRegNumber,
        logoDataUrl: cleanLogo,
        joinCode,
        ownerUid: uid,
        demoSeeded: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'clinicCodes', joinCode), {
        joinCode,
        clinicId: newClinicId,
        clinicName: cleanName,
        city: cleanCity,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'clinics', newClinicId, 'members', uid), {
        uid,
        email,
        displayName,
        clinicId: newClinicId,
        role: 'admin' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', uid), {
        uid,
        email,
        displayName,
        clinicId: newClinicId,
        clinicName: cleanName,
        role: 'admin' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
        createdAt: existingCreatedAt,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clinics/${newClinicId}`);
    }
  };

  const joinClinicByCode = async (
    rawCode: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) {
      return { ok: false, error: 'Session expirée.' };
    }
    const cleanCode = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,24}$/.test(cleanCode)) {
      return {
        ok: false,
        error: 'Code établissement invalide (exemple : CG-7X4K2M).',
      };
    }

    const uid = firebaseUser.uid;
    let codeData: { clinicId: string; clinicName: string } | null = null;
    try {
      const codeSnap = await getDoc(doc(db, 'clinicCodes', cleanCode));
      if (!codeSnap.exists()) {
        return {
          ok: false,
          error: 'Aucun établissement trouvé avec ce code. Vérifiez auprès de votre administrateur.',
        };
      }
      const d = codeSnap.data();
      codeData = {
        clinicId: d.clinicId,
        clinicName: d.clinicName,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `clinicCodes/${cleanCode}`);
    }

    if (!codeData) {
      return { ok: false, error: 'Établissement introuvable.' };
    }

    const email = clampString(userAccount?.email || firebaseUser.email || '', 160);
    const displayName = clampString(
      userAccount?.displayName || firebaseUser.displayName || email.split('@')[0] || 'Personnel',
      100,
    );
    const initialRole: UserRole = canCreateClinic ? 'admin' : 'aucun';
    const initialStatus: AccountStatus = canCreateClinic ? 'actif' : 'en_attente';
    const initialServices: ServiceModuleId[] = canCreateClinic
      ? DEFAULT_SERVICES_BY_ROLE.admin
      : [];

    try {
      const existingCreatedAt = await resolveUserCreatedAt(uid);
      const batch = writeBatch(db);

      batch.set(doc(db, 'clinics', codeData.clinicId, 'members', uid), {
        uid,
        email,
        displayName,
        clinicId: codeData.clinicId,
        role: initialRole,
        status: initialStatus,
        linkedDoctorId: '',
        allowedServices: initialServices,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', uid), {
        uid,
        email,
        displayName,
        clinicId: codeData.clinicId,
        clinicName: clampString(codeData.clinicName, 120),
        role: initialRole,
        status: initialStatus,
        linkedDoctorId: '',
        allowedServices: initialServices,
        createdAt: existingCreatedAt,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      return { ok: true };
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `clinics/${codeData.clinicId}/members/${uid}`,
      );
      return { ok: false, error: 'Impossible de rejoindre cet établissement.' };
    }
  };

  const switchClinic = async (targetClinic: Clinic): Promise<void> => {
    if (!firebaseUser || !canCreateClinic) {
      throw new Error(
        `Action réservée exclusivement au compte administrateur principal (${CLINIC_CREATOR_EMAIL}).`,
      );
    }
    if (targetClinic.clinicId === clinicId && userAccount?.role === 'admin' && userAccount?.status === 'actif') {
      return;
    }

    const uid = firebaseUser.uid;
    const email = clampString(userAccount?.email || firebaseUser.email || CLINIC_CREATOR_EMAIL, 160);
    const displayName = clampString(
      userAccount?.displayName || firebaseUser.displayName || email.split('@')[0] || 'Administrateur',
      100,
    );
    const cleanClinicName = clampString(targetClinic.name, 120);

    setSwitchingClinic(true);
    try {
      const existingCreatedAt = await resolveUserCreatedAt(uid);
      const memberRef = doc(db, 'clinics', targetClinic.clinicId, 'members', uid);
      const memberSnap = await getDoc(memberRef);

      const batch = writeBatch(db);
      if (memberSnap.exists()) {
        batch.update(memberRef, {
          role: 'admin' as UserRole,
          status: 'actif' as AccountStatus,
          linkedDoctorId: '',
          allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
          displayName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(memberRef, {
          uid,
          email,
          displayName,
          clinicId: targetClinic.clinicId,
          role: 'admin' as UserRole,
          status: 'actif' as AccountStatus,
          linkedDoctorId: '',
          allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'users', uid), {
        uid,
        email,
        displayName,
        clinicId: targetClinic.clinicId,
        clinicName: cleanClinicName,
        role: 'admin' as UserRole,
        status: 'actif' as AccountStatus,
        linkedDoctorId: '',
        allowedServices: DEFAULT_SERVICES_BY_ROLE.admin,
        createdAt: existingCreatedAt,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `clinics/${targetClinic.clinicId}/members/${uid}`,
      );
    } finally {
      setSwitchingClinic(false);
    }
  };

  const deleteClinic = async (targetClinic: Clinic): Promise<DeleteClinicResult> => {
    if (!firebaseUser || !canCreateClinic) {
      throw new Error(
        `Action réservée exclusivement au compte administrateur principal (${CLINIC_CREATOR_EMAIL}).`,
      );
    }

    const uid = firebaseUser.uid;
    const email = clampString(userAccount?.email || firebaseUser.email || CLINIC_CREATOR_EMAIL, 160);
    const displayName = clampString(
      userAccount?.displayName || firebaseUser.displayName || email.split('@')[0] || 'Administrateur',
      100,
    );
    const remainingClinics = managedClinics.filter(
      (c) => c.clinicId !== targetClinic.clinicId,
    );
    const isDeletingActive = targetClinic.clinicId === clinicId;

    setDeletingClinicId(targetClinic.clinicId);
    if (isDeletingActive) {
      setSwitchingClinic(true);
    }

    try {
      return await deleteClinicCompletely({
        targetClinic,
        principalUid: uid,
        principalEmail: email,
        principalDisplayName: displayName,
        activeClinicId: clinicId,
        remainingClinics,
        resolveUserCreatedAt,
      });
    } finally {
      setDeletingClinicId(null);
      if (isDeletingActive) {
        setSwitchingClinic(false);
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        authReady,
        profileReady,
        firebaseUser,
        userAccount,
        clinic,
        clinicId,
        effectiveRole,
        effectiveServices,
        isActiveAccount,
        canCreateClinic,
        managedClinics,
        switchingClinic,
        switchClinic,
        deletingClinicId,
        deleteClinic,
        needsEmailVerification,
        needsClinicOnboarding,
        authError,
        clearAuthError,
        signingIn,
        justSignedOut,
        dismissSignedOutNotice,
        postAuthIntent,
        setPostAuthIntent,
        sessionLocked,
        lockReason,
        unlockError,
        unlocking,
        inactivityMinutes,
        setInactivityMinutes,
        lockSession,
        unlockSessionWithGoogle,
        unlockSessionWithPassword,
        rotateClinicJoinCode,
        signInWithEmail,
        createStaffAccount,
        resetPassword,
        resendVerificationEmail,
        refreshEmailVerification,
        signInWithGoogle,
        cancelSignIn,
        signOut,
        createClinic,
        joinClinicByCode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider');
  return ctx;
}

export function isRoleIn(role: UserRole, allowed: ActiveRole[]): boolean {
  return role !== 'aucun' && allowed.includes(role);
}
