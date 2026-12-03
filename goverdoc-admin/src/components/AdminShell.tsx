'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  PackageCheck,
  ShieldCheck,
  Users,
  AlertTriangle,
} from 'lucide-react';
import type { AdminRole } from '@/lib/rbac';

export interface CurrentAdminUser {
  userId: string;
  username: string;
  name: string;
  role: AdminRole;
  mustChangePassword?: boolean;
}

const NAV_ITEMS = [
  { href: '/', label: 'Visão Geral', icon: LayoutDashboard },
  { href: '/clientes', label: 'Hospitais & Kits', icon: Building2 },
  { href: '/licencas', label: 'Licenças & Ed25519', icon: KeyRound },
  { href: '/releases', label: 'Releases & GHCR', icon: PackageCheck },
  { href: '/equipe', label: 'Equipe & Auditoria', icon: Users },
];

export function AdminShell({
  children,
  onUserLoaded,
}: {
  children: React.ReactNode;
  onUserLoaded?: (user: CurrentAdminUser) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CurrentAdminUser | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      try {
        const res = await fetch('/api/auth/login');
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        const data = (await res.json()) as { authenticated?: boolean; user?: CurrentAdminUser };
        if (active && data.user) {
          setUser(data.user);
          onUserLoaded?.(data.user);
        }
      } catch {
        // ignore
      }
    });
    return () => {
      active = false;
    };
  }, [router, onUserLoaded]);

  async function handleLogout() {
    await fetch('/api/auth/login', { method: 'DELETE' });
    router.replace('/login');
  }

  return (
    <div className="min-h-screen flex bg-[#090d14] text-slate-100">
      <aside className="w-64 shrink-0 border-r border-slate-800/90 bg-[#0d131d] flex flex-col">
        <div className="p-5 border-b border-slate-800/80 flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-lime-400/15 border border-lime-400/40 flex items-center justify-center text-lime-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">
              Goverdoc <span className="text-lime-400">ADMIN</span>
            </div>
            <div className="text-[11px] text-slate-400">Control Plane Enterprise</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  active
                    ? 'bg-lime-400/15 text-lime-300 border border-lime-400/30'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          {user && (
            <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-3">
              <div className="text-xs font-semibold text-white truncate">{user.name}</div>
              <div className="text-[11px] text-slate-400 flex items-center justify-between mt-1">
                <span>@{user.username}</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                  {user.role}
                </span>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800 transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair do Control Plane
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">
        {user?.mustChangePassword && (
          <div className="bg-amber-500/15 border-b border-amber-500/40 px-6 py-2.5 text-xs text-amber-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                Você está usando uma senha inicial temporária. Altere sua senha e ative o 2FA TOTP.
              </span>
            </div>
            <Link
              href="/equipe"
              className="px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 font-semibold"
            >
              Alterar agora
            </Link>
          </div>
        )}
        <div className="flex-1 p-6 md:p-8 max-w-7xl w-full mx-auto">{children}</div>
      </main>
    </div>
  );
}
