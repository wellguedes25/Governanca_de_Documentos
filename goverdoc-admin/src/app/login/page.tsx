'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, totpCode: requiresTotp ? totpCode : undefined }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        requiresTotp?: boolean;
        error?: string;
      };
      if (!res.ok) {
        if (data.requiresTotp) setRequiresTotp(true);
        setError(data.error || 'Falha na autenticação.');
        return;
      }
      router.replace('/');
    } catch {
      setError('Erro de comunicação com o servidor.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#090d14] px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0d131d] p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-lime-400/15 border border-lime-400/40 flex items-center justify-center text-lime-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">
              Goverdoc <span className="text-lime-400">ADMIN</span>
            </h1>
            <p className="text-xs text-slate-400">Control Plane do Fornecedor — Acesso Restrito</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Usuário
            </label>
            <div className="relative">
              <User className="h-4 w-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ex: admin"
                required
                className="w-full rounded-lg bg-slate-900 border border-slate-700 pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-lime-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Senha
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-500 absolute left-3 top-3" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                required
                className="w-full rounded-lg bg-slate-900 border border-slate-700 pl-9 pr-10 py-2.5 text-sm text-white focus:outline-none focus:border-lime-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {requiresTotp && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-lime-400 mb-1.5">
                Código 2FA (TOTP 6 dígitos)
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-lime-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="000000"
                  maxLength={6}
                  required
                  className="w-full rounded-lg bg-slate-900 border border-lime-500/50 pl-9 pr-3 py-2.5 text-sm text-white font-mono tracking-widest focus:outline-none focus:border-lime-400"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-sm transition disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Autenticando...' : 'Entrar no Control Plane'}
          </button>
        </form>
      </div>
    </div>
  );
}
