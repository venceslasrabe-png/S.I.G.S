import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Erreur applicative interceptée:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  public render() {
    if (this.state.hasError) {
      let displayDetail = 'Une erreur technique s’est produite. Rechargez l’interface ou contactez votre administrateur.';
      let isPermissionError = false;
      try {
        const parsed = JSON.parse(this.state.message) as {
          error?: string;
          operationType?: string;
        };
        if (parsed.error) {
          isPermissionError = parsed.error.toLowerCase().includes('permission');
          displayDetail = isPermissionError
            ? `Votre rôle actuel ne permet pas d’effectuer cette opération (${parsed.operationType ?? 'accès'}).`
            : 'Le service de données a rencontré une erreur temporaire.';
        }
      } catch {
        // Message texte standard
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900">
                  {isPermissionError
                    ? 'Accès refusé par les règles de sécurité'
                    : 'Une erreur inattendue est survenue'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed break-words">
                  {displayDetail || 'Veuillez réessayer ou contacter l’administrateur du centre.'}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={this.handleReset}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Recharger l’interface
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
