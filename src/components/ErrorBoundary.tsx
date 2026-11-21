import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
    isQuotaError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'Terjadi kesalahan yang tidak terduga.';
    let isQuota = false;

    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        message = `Kendala sinkronisasi database (${parsed.operationType || 'operasi'}): ${parsed.error}`;
        if (parsed.error.toLowerCase().includes('quota')) {
          isQuota = true;
        }
      }
    } catch {
      if (message.toLowerCase().includes('quota')) {
        isQuota = true;
      }
    }

    return {
      hasError: true,
      errorMessage: message,
      isQuotaError: isQuota,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught application error:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, errorMessage: '', isQuotaError: false });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 p-6 shadow-sm text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-800">
              {this.state.isQuotaError ? 'Kuota Database Harian Tercapai' : 'Terjadi Gangguan Aplikasi'}
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed break-words">
              {this.state.isQuotaError
                ? 'Batas penggunaan harian Firestore telah tercapai dan akan direset otomatis besok.'
                : this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
