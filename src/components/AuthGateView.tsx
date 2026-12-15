import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { CLINIC_CREATOR_EMAIL, useAuth } from '../contexts/AuthContext';
import { FIREBASE_PROJECT_ID } from '../lib/firebase';
import { processClinicLogoFile } from '../lib/clinicLogo';
import { Clinic, CONGO_CITIES, ROLE_LABELS } from '../types/clinic';
import { ClinicLogoMark, MedicalCrossMark } from './MedicalBrand';
import { DeleteClinicModal } from './DeleteClinicModal';

const HERO_IMAGE_PATH = '/src/assets/images/clinic_medical_hero_1797079812013.jpg';

type OnboardingMode = 'create' | 'join';

export function AuthGateView() {
  const {
    authReady,
    profileReady,
    firebaseUser,
    userAccount,
    canCreateClinic,
    managedClinics,
    switchingClinic,
    switchClinic,
    needsEmailVerification,
    needsClinicOnboarding,
    authError,
    clearAuthError,
    signingIn,
    justSignedOut,
    dismissSignedOutNotice,
    postAuthIntent,
    signInWithEmail,
    resetPassword,
    resendVerificationEmail,
    refreshEmailVerification,
    signInWithGoogle,
    cancelSignIn,
    signOut,
    createClinic,
    joinClinicByCode,
  } = useAuth();

  const [imgFailed, setImgFailed] = useState(false);
  const [slowSignIn, setSlowSignIn] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [verificationFeedback, setVerificationFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const [onboardingMode, setOnboardingMode] = useState<OnboardingMode>('join');
  const [clinicName, setClinicName] = useState('');
  const [clinicCity, setClinicCity] = useState<string>(CONGO_CITIES[0]);
  const [clinicEmail, setClinicEmail] = useState('');
  const [clinicPhone, setClinicPhone] = useState('');
  const [clinicLocation, setClinicLocation] = useState('');
  const [clinicBusinessReg, setClinicBusinessReg] = useState('');
  const [clinicLogoDataUrl, setClinicLogoDataUrl] = useState('');
  const [processingLogo, setProcessingLogo] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [submittingOnboarding, setSubmittingOnboarding] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [deleteTargetClinic, setDeleteTargetClinic] = useState<Clinic | null>(null);
  const [deletedClinicNotice, setDeletedClinicNotice] = useState<string | null>(null);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  useEffect(() => {
    if (!signingIn) {
      setSlowSignIn(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowSignIn(true), 2500);
    return () => window.clearTimeout(timer);
  }, [signingIn]);

  // Synchronise le mode de rattachement après connexion selon les droits de création et l'intention initiale
  useEffect(() => {
    if (needsClinicOnboarding) {
      if (!canCreateClinic) {
        setOnboardingMode('join');
      } else {
        setOnboardingMode(postAuthIntent === 'join_clinic' ? 'join' : 'create');
      }
    }
  }, [needsClinicOnboarding, postAuthIntent, canCreateClinic]);

  // Purge les champs locaux lorsque l'utilisateur se déconnecte
  useEffect(() => {
    if (!firebaseUser) {
      setLoginPassword('');
      setLocalAuthError(null);
      setResetMessage(null);
      setVerificationFeedback(null);
      setClinicName('');
      setClinicCity(CONGO_CITIES[0]);
      setClinicEmail('');
      setClinicPhone('');
      setClinicLocation('');
      setClinicBusinessReg('');
      setClinicLogoDataUrl('');
      setJoinCode('');
      setOnboardingError(null);
      setDeleteTargetClinic(null);
      setDeletedClinicNotice(null);
    }
  }, [firebaseUser]);

  if (!authReady || (firebaseUser && !profileReady)) {
    return (
      <div className="min-h-screen bg-[#F3F7F8] flex items-center justify-center p-6">
        <div className="bg-white border border-[#DDE7EA] rounded-xl p-8 max-w-sm w-full text-center shadow-xs">
          <div className="w-10 h-10 mx-auto flex items-center justify-center">
            <MedicalCrossMark className="w-10 h-10" />
          </div>
          <div className="mt-5 w-7 h-7 border-2 border-teal-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-4 text-sm font-medium text-slate-700">
            Vérification de la session clinique…
          </p>
        </div>
      </div>
    );
  }

  // 1. Utilisateur non connecté
  if (!firebaseUser) {
    const displayedError = localAuthError || authError;
    const isCreatorEmailEntered =
      loginEmail.trim().toLowerCase() === CLINIC_CREATOR_EMAIL;

    const submitCredentials = async (intent: 'signin' | 'create_clinic') => {
      setLocalAuthError(null);
      clearAuthError();
      setResetMessage(null);
      const trimmedEmail = loginEmail.trim();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setLocalAuthError('Veuillez saisir une adresse mail valide.');
        return;
      }
      if (!loginPassword) {
        setLocalAuthError('Veuillez saisir votre mot de passe.');
        return;
      }
      if (
        intent === 'create_clinic' &&
        trimmedEmail.toLowerCase() !== CLINIC_CREATOR_EMAIL
      ) {
        setLocalAuthError(
          `La création d’un établissement est réservée exclusivement au compte ${CLINIC_CREATOR_EMAIL}.`,
        );
        return;
      }
      await signInWithEmail(trimmedEmail, loginPassword, intent);
    };

    const handleEmailLoginSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      await submitCredentials('signin');
    };

    const handleForgotPassword = async () => {
      setLocalAuthError(null);
      clearAuthError();
      setResetMessage(null);
      setSendingReset(true);
      try {
        const res = await resetPassword(loginEmail);
        setResetMessage({ ok: res.ok, text: res.message });
      } finally {
        setSendingReset(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F3F7F8] flex flex-col justify-between">
        <header className="border-b border-[#DDE7EA] bg-white">
          <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
            <div className="flex items-center gap-3 min-w-0">
              <MedicalCrossMark className="w-8 h-8 shrink-0" />
              <div className="min-w-0">
                <span className="font-display text-lg font-bold tracking-tight text-[#0B2239] whitespace-nowrap block leading-tight">
                  S.I.G.S
                </span>
                <span className="text-[11px] font-medium text-slate-500 truncate block">
                  Solution Intégrée de Gestion d’Établissement de Santé
                </span>
              </div>
            </div>

            <span className="text-xs font-medium text-teal-800 hidden sm:inline whitespace-nowrap shrink-0">
              République du Congo · Multi-établissements isolés · FCFA
            </span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-10">
          <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Colonne gauche : Visuel clinique & codes couleur médecine */}
            <section className="lg:col-span-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-teal-800 tracking-wide">
                  République du Congo · Chaque établissement gère son espace étanche
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0B2239] [text-wrap:balance]">
                  Un poste adapté à chaque service, de la guérite au cabinet médical.
                </h1>
                <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                  Chaque centre de santé crée son propre compte établissement en République du
                  Congo, avec isolation complète des patients, médecins, passages guérite et
                  facturation en FCFA.
                </p>
              </div>

              <div className="relative rounded-xl overflow-hidden border border-[#DDE7EA] bg-white aspect-video">
                {!imgFailed ? (
                  <img
                    src={HERO_IMAGE_PATH}
                    alt="Réception moderne et couloir de consultation d’un centre de santé en République du Congo"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-teal-900 via-[#0B2239] to-sky-900 flex flex-col items-center justify-center p-6 text-white">
                    <Stethoscope className="w-10 h-10 text-teal-300" />
                    <p className="mt-3 text-sm font-medium text-teal-100">
                      Environnement clinique sécurisé S.I.G.S
                    </p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B2239]/85 via-[#0B2239]/40 to-transparent p-4 sm:p-5">
                  <p className="text-xs font-medium text-teal-100">
                    Cloisonnement inter-établissements · Guérite · Admissions · Soins · Caisse FCFA
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div className="bg-white border border-[#DDE7EA] rounded-lg p-3">
                  <div className="w-6 h-1.5 rounded-sm bg-slate-600 mb-2" />
                  <p className="text-xs font-semibold text-slate-900">Guérite</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Entrées &amp; sorties seules</p>
                </div>
                <div className="bg-white border border-[#DDE7EA] rounded-lg p-3">
                  <div className="w-6 h-1.5 rounded-sm bg-blue-700 mb-2" />
                  <p className="text-xs font-semibold text-slate-900">Accueil</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Identité &amp; assurances</p>
                </div>
                <div className="bg-white border border-[#DDE7EA] rounded-lg p-3">
                  <div className="w-6 h-1.5 rounded-sm bg-teal-700 mb-2" />
                  <p className="text-xs font-semibold text-slate-900">Soins &amp; Médecins</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Diagnostics &amp; allergies</p>
                </div>
                <div className="bg-white border border-[#DDE7EA] rounded-lg p-3">
                  <div className="w-6 h-1.5 rounded-sm bg-amber-600 mb-2" />
                  <p className="text-xs font-semibold text-slate-900">Caisse FCFA</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Couverture sans diagnostic</p>
                </div>
              </div>
            </section>

            {/* Colonne droite : Connexion par adresse mail et mot de passe */}
            <section className="lg:col-span-5 bg-white border border-[#DDE7EA] rounded-xl p-6 sm:p-8 flex flex-col justify-between shadow-xs">
              <div>
                {justSignedOut && (
                  <div className="mb-4 p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900 flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                      <span>
                        Déconnexion effectuée. Connectez-vous avec votre adresse mail et votre mot
                        de passe, ou cliquez sur « Continuer avec Google ».
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={dismissSignedOutNotice}
                      className="text-teal-800 hover:text-teal-950 font-semibold shrink-0 cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-[#0B2239]">
                      Connexion au poste de travail
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Connexion autorisée par adresse mail ou via « Continuer avec Google ».
                    </p>
                  </div>
                </div>

                {displayedError && (
                  <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-2.5">
                    <p>{displayedError}</p>
                    {displayedError.includes('pas encore autorisé') && typeof window !== 'undefined' && (
                      <div className="p-2.5 rounded-md bg-white/80 border border-red-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono text-[11px] text-[#0B2239] truncate">
                            {window.location.hostname}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard
                                ?.writeText(window.location.hostname)
                                .then(() => {
                                  setCopiedDomain(true);
                                  window.setTimeout(() => setCopiedDomain(false), 2000);
                                })
                                .catch(() => {});
                            }}
                            className="px-2 py-1 text-[11px] font-semibold bg-red-100 hover:bg-red-200 text-red-900 rounded inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {copiedDomain ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedDomain ? 'Copié' : 'Copier'}</span>
                          </button>
                        </div>
                        <a
                          href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-semibold text-red-900 underline hover:text-red-700"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Ouvrir Domaines autorisés dans Firebase</span>
                        </a>
                      </div>
                    )}
                    {displayedError.includes('Sign-in method') && (
                      <a
                        href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-red-900 underline hover:text-red-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Activer E-mail / Mot de passe dans Firebase</span>
                      </a>
                    )}
                    {isInIframe && displayedError.includes('pop-up') && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-red-900 underline hover:text-red-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Ouvrir l’application dans un nouvel onglet</span>
                      </a>
                    )}
                  </div>
                )}

                {resetMessage && (
                  <div
                    className={`mt-4 p-3 rounded-lg border text-xs ${
                      resetMessage.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    {resetMessage.text}
                  </div>
                )}

                <form
                  noValidate
                  onSubmit={(e) => void handleEmailLoginSubmit(e)}
                  className="mt-5 space-y-4"
                >
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Adresse mail *
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="prenom.nom@etablissement.cg"
                      className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Mot de passe *
                      </label>
                      <button
                        type="button"
                        disabled={sendingReset}
                        onClick={() => void handleForgotPassword()}
                        className="text-[11px] font-medium text-teal-800 hover:text-teal-950 underline cursor-pointer disabled:opacity-60"
                      >
                        {sendingReset ? 'Envoi…' : 'Mot de passe oublié ?'}
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[44px] pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword
                            ? 'Masquer le mot de passe'
                            : 'Afficher le mot de passe'
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full min-h-[48px] px-4 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-70 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-xs"
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    ) : (
                      <Lock className="w-4 h-4 shrink-0" />
                    )}
                    <span>{signingIn ? 'Connexion en cours…' : 'Se connecter'}</span>
                  </button>

                  {isCreatorEmailEntered && (
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => void submitCredentials('create_clinic')}
                      className="w-full min-h-[46px] px-4 py-2.5 bg-[#0B2239] hover:bg-slate-800 disabled:opacity-70 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-xs"
                    >
                      <Building2 className="w-4 h-4 shrink-0 text-teal-300" />
                      <span>Créer un établissement</span>
                    </button>
                  )}
                </form>

                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    ou
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle('signin')}
                    disabled={signingIn}
                    className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 disabled:opacity-70 border border-[#DDE7EA] rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-teal-700" />
                    <span>Continuer avec Google</span>
                  </button>

                  {isCreatorEmailEntered && (
                    <button
                      type="button"
                      onClick={() => void signInWithGoogle('create_clinic')}
                      disabled={signingIn}
                      className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 disabled:opacity-70 border border-teal-200 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Building2 className="w-3.5 h-3.5 text-teal-700" />
                      <span>Créer un établissement avec Google</span>
                    </button>
                  )}
                </div>

                {signingIn && slowSignIn && (
                  <div className="mt-3 p-3 rounded-lg bg-[#F3F7F8] border border-[#DDE7EA] text-xs text-slate-600 space-y-2">
                    <p>
                      Vérifiez si la fenêtre de connexion s’est ouverte en arrière-plan ou a été
                      bloquée par votre navigateur.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={cancelSignIn}
                        className="font-semibold text-teal-800 hover:text-teal-900 underline cursor-pointer"
                      >
                        Annuler et débloquer
                      </button>
                      {isInIframe && (
                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#0B2239] hover:text-teal-800 underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Ouvrir dans un nouvel onglet</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 space-y-1.5 text-xs text-slate-500">
                <p className="font-medium text-slate-700">
                  Isolation stricte : chaque centre possède ses propres dossiers, médecins et
                  journaux d’audit.
                </p>
                <p>
                  Tout nouveau membre rejoignant un établissement démarre sans droit jusqu’à
                  validation par l’administrateur de ce centre.
                </p>
              </div>
            </section>
          </div>
        </main>

        <footer className="border-t border-[#DDE7EA] bg-white py-4 px-6">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
            <span>
              S.I.G.S · Solution Intégrée de Gestion d’Établissement de Santé · République du Congo ·
              Monnaie FCFA
            </span>
            <span>Contrôle d’accès cloisonné par établissement et par rôle</span>
          </div>
        </footer>
      </div>
    );
  }

  // 1b. Vérification de l'adresse e-mail pour les comptes E-mail / Mot de passe
  if (needsEmailVerification) {
    const handleCheckVerification = async () => {
      setVerificationFeedback(null);
      setCheckingVerification(true);
      try {
        const verified = await refreshEmailVerification();
        if (!verified) {
          setVerificationFeedback({
            ok: false,
            text: 'Adresse mail pas encore vérifiée. Ouvrez le lien reçu dans votre boîte de réception (ou dossier spams), puis cliquez à nouveau.',
          });
        }
      } catch {
        setVerificationFeedback({
          ok: false,
          text: 'Impossible de vérifier le statut pour le moment. Réessayez dans un instant.',
        });
      } finally {
        setCheckingVerification(false);
      }
    };

    const handleResendVerification = async () => {
      setVerificationFeedback(null);
      setResendingVerification(true);
      try {
        const res = await resendVerificationEmail();
        setVerificationFeedback({ ok: res.ok, text: res.message });
      } finally {
        setResendingVerification(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F3F7F8] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#DDE7EA] rounded-xl p-6 sm:p-8 shadow-xs space-y-5">
          <div className="w-11 h-11 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center">
            <Mail className="w-5 h-5" />
          </div>

          <div>
            <h1 className="text-xl font-bold text-[#0B2239]">Vérifiez votre adresse mail</h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Pour garantir la sécurité des dossiers médicaux, cliquez sur le lien de confirmation
              envoyé à{' '}
              <span className="font-semibold text-[#0B2239]">
                {firebaseUser.email || 'votre adresse mail'}
              </span>
              .
            </p>
          </div>

          {verificationFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                verificationFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {verificationFeedback.text}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={checkingVerification}
              onClick={() => void handleCheckVerification()}
              className="w-full min-h-[46px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-70 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {checkingVerification ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>
                {checkingVerification
                  ? 'Vérification…'
                  : 'J’ai validé mon e-mail — Continuer'}
              </span>
            </button>

            <button
              type="button"
              disabled={resendingVerification}
              onClick={() => void handleResendVerification()}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0B2239] bg-[#F3F7F8] hover:bg-slate-200/70 disabled:opacity-60 border border-[#DDE7EA] rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-teal-700" />
              <span>
                {resendingVerification
                  ? 'Envoi en cours…'
                  : 'Renvoyer l’e-mail de vérification'}
              </span>
            </button>

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle('signin')}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0B2239] bg-white hover:bg-slate-50 disabled:opacity-60 border border-[#DDE7EA] rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 text-teal-700" />
              <span>Continuer avec Google</span>
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Se déconnecter</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Utilisateur authentifié sans établissement rattaché : Créer ou Rejoindre un établissement
  if (needsClinicOnboarding) {
    const handleLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setOnboardingError(null);
      setProcessingLogo(true);
      try {
        const dataUrl = await processClinicLogoFile(file);
        setClinicLogoDataUrl(dataUrl);
      } catch (error) {
        setOnboardingError(
          error instanceof Error ? error.message : 'Impossible d’importer ce logo.',
        );
      } finally {
        setProcessingLogo(false);
      }
    };

    const handleCreateSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setOnboardingError(null);
      if (clinicName.trim().length < 2) {
        setOnboardingError('Saisissez le nom de votre établissement (2 caractères minimum).');
        return;
      }
      setSubmittingOnboarding(true);
      try {
        await createClinic({
          name: clinicName,
          city: clinicCity,
          email: clinicEmail,
          phone: clinicPhone,
          location: clinicLocation,
          businessRegNumber: clinicBusinessReg,
          logoDataUrl: clinicLogoDataUrl,
        });
      } catch (error) {
        setOnboardingError(
          error instanceof Error ? error.message : 'Impossible de créer l’établissement.',
        );
      } finally {
        setSubmittingOnboarding(false);
      }
    };

    const handleJoinSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setOnboardingError(null);
      setSubmittingOnboarding(true);
      try {
        const res = await joinClinicByCode(joinCode);
        if (!res.ok && res.error) {
          setOnboardingError(res.error);
        }
      } finally {
        setSubmittingOnboarding(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F3F7F8] flex flex-col justify-between">
        <header className="border-b border-[#DDE7EA] bg-white">
          <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <MedicalCrossMark className="w-8 h-8 shrink-0" />
              <div>
                <span className="font-display text-base font-bold text-[#0B2239]">
                  S.I.G.S
                </span>
                <p className="text-[11px] text-slate-500">
                  Solution Intégrée de Gestion d’Établissement de Santé · FCFA
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-600 hidden sm:inline truncate max-w-[220px]">
                {firebaseUser.email}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Déconnexion</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-lg w-full bg-white border border-[#DDE7EA] rounded-xl overflow-hidden shadow-xs">
            <div className="p-6 border-b border-[#DDE7EA]">
              <h1 className="text-xl font-bold text-[#0B2239]">
                {canCreateClinic
                  ? 'Rattachement à un établissement'
                  : 'Rejoindre un établissement'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {canCreateClinic
                  ? 'Vos données restent strictement isolées par établissement. Créez le compte de votre centre de santé ou rejoignez un centre existant.'
                  : 'Saisissez le code d’accès communiqué par l’administrateur de votre établissement pour demander votre rattachement.'}
              </p>

              {canCreateClinic && (
                <div className="mt-4 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setOnboardingMode('create');
                      setOnboardingError(null);
                    }}
                    className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-md flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      onboardingMode === 'create'
                        ? 'bg-white text-[#0B2239] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Créer un établissement</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOnboardingMode('join');
                      setOnboardingError(null);
                    }}
                    className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-md flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      onboardingMode === 'join'
                        ? 'bg-white text-[#0B2239] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Rejoindre par code</span>
                  </button>
                </div>
              )}
              {authError && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError}
                </div>
              )}

              {deletedClinicNotice && (
                <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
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

              {canCreateClinic && managedClinics.length > 0 && (
                <div className="mt-4 p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0B2239]">
                      Établissements existants ({managedClinics.length})
                    </p>
                    <span className="text-[11px] font-medium text-teal-800">
                      Accès Administrateur intégral
                    </span>
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {managedClinics.map((c) => (
                      <div
                        key={c.clinicId}
                        className="p-2.5 rounded-lg bg-white border border-[#DDE7EA] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#0B2239] truncate">
                            {c.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {c.city} · Code {c.joinCode}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={switchingClinic}
                            onClick={() => void switchClinic(c)}
                            className="min-h-[34px] px-3 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            {switchingClinic ? 'Ouverture…' : 'Administrer'}
                          </button>
                          <button
                            type="button"
                            disabled={switchingClinic}
                            onClick={() => setDeleteTargetClinic(c)}
                            title={`Supprimer ${c.name}`}
                            aria-label={`Supprimer ${c.name}`}
                            className="min-h-[34px] min-w-[34px] px-2 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {canCreateClinic && onboardingMode === 'create' ? (
              <form onSubmit={(e) => void handleCreateSubmit(e)} className="p-6 space-y-4">
                {onboardingError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {onboardingError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nom de l’établissement de santé *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    placeholder="Ex. : Centre de Santé Talangaï"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Ville (République du Congo) *
                    </label>
                    <select
                      value={clinicCity}
                      onChange={(e) => setClinicCity(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {CONGO_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pays &amp; Monnaie
                    </label>
                    <input
                      type="text"
                      disabled
                      value="République du Congo · FCFA"
                      className="w-full min-h-[44px] px-3 py-2 text-xs border border-slate-200 bg-slate-50 text-slate-600 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Adresse mail
                    </label>
                    <input
                      type="email"
                      maxLength={160}
                      value={clinicEmail}
                      onChange={(e) => setClinicEmail(e.target.value)}
                      placeholder="contact@centre-sante.cg"
                      className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Téléphone
                    </label>
                    <input
                      type="tel"
                      maxLength={40}
                      value={clinicPhone}
                      onChange={(e) => setClinicPhone(e.target.value)}
                      placeholder="+242 06 600 00 00"
                      className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Localisation / Adresse complète
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={clinicLocation}
                    onChange={(e) => setClinicLocation(e.target.value)}
                    placeholder="Ex. : Avenue de l’OUA, Quartier Bacongo, Brazzaville"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Numéro de registre d’entreprise (RCCM / NIU)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={clinicBusinessReg}
                    onChange={(e) => setClinicBusinessReg(e.target.value)}
                    placeholder="Ex. : RCCM CG-BZV-01-2025-B12-00412"
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>

                <div className="p-3.5 rounded-lg bg-[#F9FCFC] border border-[#DDE7EA] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ClinicLogoMark
                      logoDataUrl={clinicLogoDataUrl}
                      clinicName={clinicName || 'Établissement'}
                      className="w-12 h-12"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0B2239]">
                        Logo de l’établissement (optionnel)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        PNG, JPG, WebP ou SVG · modifiable à tout moment
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>
                        {processingLogo
                          ? 'Traitement…'
                          : clinicLogoDataUrl
                            ? 'Changer'
                            : 'Importer'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={(e) => void handleLogoSelect(e)}
                        className="sr-only"
                      />
                    </label>
                    {clinicLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setClinicLogoDataUrl('')}
                        className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Retirer</span>
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-500 leading-relaxed">
                  En créant cet établissement, vous en devenez l’administrateur et obtenez un code
                  unique à communiquer uniquement à votre équipe.
                </p>

                <button
                  type="submit"
                  disabled={submittingOnboarding || processingLogo}
                  className="w-full min-h-[46px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {submittingOnboarding
                    ? 'Création de l’espace isolé…'
                    : 'Créer mon établissement'}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleJoinSubmit(e)} className="p-6 space-y-4">
                {onboardingError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {onboardingError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Code de l’établissement *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={24}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Ex. : CG-7X4K2M"
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>

                <p className="text-xs text-slate-500 leading-relaxed">
                  Après validation du code, votre compte restera sans aucun accès tant que
                  l’administrateur de cet établissement ne vous aura pas attribué votre rôle
                  (Guérite, Accueil, Médecin, Infirmier ou Caissier).
                </p>

                <button
                  type="submit"
                  disabled={submittingOnboarding}
                  className="w-full min-h-[46px] px-4 py-2.5 bg-[#0B2239] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {submittingOnboarding ? 'Vérification…' : 'Demander l’accès à cet établissement'}
                </button>
              </form>
            )}
          </div>
        </main>

        <footer className="border-t border-[#DDE7EA] bg-white py-3 px-6 text-center text-xs text-slate-500">
          Aucun croisement de données entre établissements · Règles Firestore multi-tenants
        </footer>

        {canCreateClinic && (
          <DeleteClinicModal
            open={Boolean(deleteTargetClinic)}
            clinicTarget={deleteTargetClinic}
            onClose={() => setDeleteTargetClinic(null)}
            onDeleted={(deletedName) =>
              setDeletedClinicNotice(
                `L’établissement « ${deletedName} » et toutes ses données ont été définitivement supprimés.`,
              )
            }
          />
        )}
      </div>
    );
  }

  // 3. Utilisateur rattaché à un établissement mais en attente ou suspendu
  const isSuspended = userAccount?.status === 'suspendu';

  return (
    <div className="min-h-screen bg-[#F3F7F8] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-[#DDE7EA] rounded-xl p-6 sm:p-8 shadow-xs">
        <div
          className={`w-11 h-11 rounded-lg flex items-center justify-center border ${
            isSuspended
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-amber-50 border-amber-200 text-amber-700'
          }`}
        >
          <Lock className="w-5 h-5" />
        </div>

        <h1 className="mt-5 text-xl font-bold text-[#0B2239]">
          {isSuspended ? 'Compte suspendu' : 'Accès en attente d’attribution'}
        </h1>

        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          {isSuspended
            ? 'Votre compte a été suspendu par l’administrateur de cet établissement. Vous n’avez plus accès aux dossiers.'
            : 'Votre demande de rattachement est enregistrée, mais aucun rôle ne vous a encore été attribué. Les règles Firestore bloquent tout accès aux données.'}
        </p>

        {authError && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {authError}
          </div>
        )}

        <div className="mt-5 p-4 rounded-lg bg-[#F3F7F8] border border-[#DDE7EA] space-y-2 text-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Établissement</span>
            <span className="font-semibold text-[#0B2239] truncate">
              {userAccount?.clinicName || 'Centre de santé'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Compte</span>
            <span className="font-medium text-slate-900 truncate">{firebaseUser.email}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Rôle actuel</span>
            <span className="font-semibold text-amber-800">
              {ROLE_LABELS[userAccount?.role ?? 'aucun']}
            </span>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-500">
          Demandez à l’administrateur de{' '}
          <span className="font-medium text-slate-700">
            {userAccount?.clinicName || 'votre établissement'}
          </span>{' '}
          d’activer votre profil dans « Utilisateurs &amp; Rôles ». L’écran se déverrouillera
          automatiquement dès attribution.
        </p>

        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-6 w-full min-h-[44px] px-4 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Se déconnecter</span>
        </button>
      </div>
    </div>
  );
}
