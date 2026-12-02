import React, { useState } from 'react';
import { ArrowRight, Building2, LockKeyhole, PenTool, ShieldCheck } from 'lucide-react';
import { ROLE_OPTIONS, verifyRolePin } from '../lib/authPin';
import { BRANCH_STYLES, RoleSession, UserRoleId } from '../types/embroidery';
import { PWAInstallButton } from './PWAInstallButton';

interface PinLoginScreenProps {
  onLoginSuccess: (session: RoleSession) => void;
}

export const PinLoginScreen: React.FC<PinLoginScreenProps> = ({ onLoginSuccess }) => {
  const [selectedRole, setSelectedRole] = useState<UserRoleId>('kepala_divisi');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handlePinChange = (value: string) => {
    const digitsOnly = value.replace(/\D/g, '').slice(0, 4);
    setPin(digitsOnly);
    if (error) setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length !== 4) {
      setError('Masukkan 4 digit PIN akses.');
      return;
    }

    const session = verifyRolePin(selectedRole, pin);
    if (!session) {
      setError('PIN tidak sesuai untuk peran yang dipilih.');
      setPin('');
      return;
    }

    onLoginSuccess(session);
  };

  return (
    <div className="min-h-dvh bg-[#FAF9F6] flex flex-col justify-between px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-5xl flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img
            src="/icon.svg"
            alt="Logo BordirTrack"
            className="h-9 w-9 rounded-xl shadow-xs"
          />
          <span className="text-lg font-bold tracking-tight text-slate-800 whitespace-nowrap">
            BordirTrack
          </span>
        </div>
        <PWAInstallButton variant="header" />
      </div>

      <main className="mx-auto my-8 w-full max-w-xl">
        <div className="rounded-2xl bg-white border border-slate-200/90 p-6 sm:p-8 shadow-sm">
          <div className="mb-6">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-800 text-balance">
              Masuk Ruang Kerja Bordir
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Pilih peran divisi atau cabang produksi, lalu masukkan 4 digit PIN akses Anda untuk mulai memantau SPK secara real-time.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-3">
                Pilih Peran / Cabang
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ROLE_OPTIONS.map((role) => {
                  const isSelected = selectedRole === role.id;
                  const branchStyle = role.branch ? BRANCH_STYLES[role.branch] : null;

                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => {
                        setSelectedRole(role.id);
                        setError('');
                      }}
                      className={`min-h-[68px] flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                        role.isDesigner ? 'sm:col-span-2' : ''
                      } ${
                        isSelected
                          ? 'border-indigo-400 bg-indigo-50/70 ring-2 ring-indigo-200'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          role.isHead
                            ? 'bg-indigo-100 text-indigo-700'
                            : role.isDesigner
                              ? 'bg-teal-100 text-teal-700'
                              : branchStyle?.badge || 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {role.isHead ? (
                          <ShieldCheck className="h-5 w-5" />
                        ) : role.isDesigner ? (
                          <PenTool className="h-5 w-5" />
                        ) : (
                          <Building2 className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-800 leading-snug">
                          {role.label}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                          {role.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="pin-input"
                className="block text-sm font-semibold text-slate-700 mb-2"
              >
                PIN Akses (4 Digit)
              </label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400">
                  <LockKeyhole className="h-5 w-5" />
                </div>
                <input
                  id="pin-input"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => handlePinChange(e.target.value)}
                  placeholder="••••"
                  className="w-full min-h-[52px] rounded-2xl border border-slate-200 bg-[#FAF9F6] pl-12 pr-4 text-center font-mono text-2xl tracking-[0.55em] text-slate-800 placeholder:tracking-[0.4em] placeholder:text-slate-300 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 transition-all"
                />
              </div>
              {error && (
                <p className="mt-2.5 text-sm font-medium text-rose-600" role="alert">
                  {error}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={pin.length < 4}
              className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-xs hover:bg-indigo-600 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Masuk ke Dashboard</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-slate-400">
        BordirTrack · Monitoring Produksi Bordir Real-Time
      </footer>
    </div>
  );
};
