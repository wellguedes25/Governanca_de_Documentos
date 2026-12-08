"use client";

import { useState, useEffect, useRef } from "react";
import Sidebar from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { GlobalSearchModal } from "@/components/GlobalSearchModal";
import { LicenseBanner } from "@/components/LicenseBanner";
import { usePathname, useRouter } from "next/navigation";
import { ShieldOff, ArrowLeft, Settings } from "lucide-react";
import { useUI } from "@/context/UIContext";
import { getModuleByPath, getFirstEnabledRoute } from "@/lib/modules";
import { canAccessAdmin, normalizeUserRole, type UserRole } from "@/lib/rbac";

const IDLE_TIMEOUT_MINUTES = Math.max(
  1,
  Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES || 20) || 20
);
const IDLE_TIMEOUT_MS = IDLE_TIMEOUT_MINUTES * 60 * 1000;

export default function LayoutContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { toggleSidebar, enabledPages, refreshEnabledPages } = useUI();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userRole, setUserRole] = useState<UserRole>("ANALISTA");
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityRef = useRef<number>(0);

  // Ocultar shell apenas nas páginas públicas (home, conexão, privacidade e termos)
  const isPublicPage =
    pathname === "/" ||
    pathname === "/connect" ||
    pathname === "/privacidade" ||
    pathname === "/termos";
  const showNav = !isPublicPage;

  const matchedModule = showNav ? getModuleByPath(pathname) : undefined;
  const isCurrentModuleDisabled = Boolean(
    matchedModule && enabledPages[matchedModule.key] === false
  );

  useEffect(() => {
    if (!showNav) return;
    let active = true;
    void refreshEnabledPages();
    fetch("/api/auth/session")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.session?.role) {
          setUserRole(normalizeUserRole(data.session.role));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [showNav, pathname, refreshEnabledPages]);

  // Atalhos globais: Cmd+K (Busca) e Cmd+B (Dobrar Sidebar em Dock)
  useEffect(() => {
    if (!showNav) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b" && !isEditable) {
        e.preventDefault();
        toggleSidebar();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showNav, toggleSidebar]);

  // Idle Timeout LGPD para estações hospitalares compartilhadas
  useEffect(() => {
    if (!showNav) return;

    const triggerIdleLogout = async () => {
      try {
        Object.keys(sessionStorage).forEach((key) => {
          if (key.startsWith("sylva_cache_") || key.startsWith("app_")) {
            sessionStorage.removeItem(key);
          }
        });
      } catch {
        // ignore storage errors
      }
      try {
        await fetch("/api/auth/disconnect", { method: "POST" });
      } catch {
        // ignore network errors
      }
      router.replace("/connect?reason=idle");
    };

    const scheduleTimer = () => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = setTimeout(() => {
        void triggerIdleLogout();
      }, IDLE_TIMEOUT_MS);
    };

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current < 10_000) return;
      lastActivityRef.current = now;
      scheduleTimer();
    };

    lastActivityRef.current = Date.now();
    scheduleTimer();

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "keydown",
      "click",
      "scroll",
      "touchstart",
    ];
    events.forEach((evt) => window.addEventListener(evt, handleActivity, { passive: true }));

    return () => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
      events.forEach((evt) => window.removeEventListener(evt, handleActivity));
    };
  }, [showNav, router]);

  if (!showNav) {
    return (
      <div className="flex flex-col min-h-screen sylva-canvas text-[var(--foreground)]">
        <main suppressHydrationWarning className="flex-1 flex flex-col">
          <div className="w-full h-full flex flex-col">{children}</div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen sylva-canvas text-[var(--foreground)] selection:bg-[var(--lime)] selection:text-[var(--lime-ink)]">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
        />
        <LicenseBanner />
        <main
          suppressHydrationWarning
          className="flex-1 px-4 md:px-7 lg:px-9 pt-5 pb-12"
        >
          <div className="w-full max-w-[1600px] mx-auto flex flex-col">
            {isCurrentModuleDisabled && matchedModule ? (
              <div className="py-16 flex items-center justify-center">
                <div className="sylva-glass rounded-[24px] border border-[var(--border)] p-8 max-w-md w-full text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl tone-warning border mx-auto flex items-center justify-center">
                    <ShieldOff size={22} />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="text-lg font-bold text-[var(--foreground)]">
                      Módulo Desabilitado
                    </h1>
                    <p className="text-xs text-[var(--foreground-secondary)] leading-relaxed">
                      A página <strong>{matchedModule.label}</strong> ({matchedModule.href}) está desabilitada nas Configurações Gerais deste ambiente.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => router.push(getFirstEnabledRoute(enabledPages))}
                      className="h-9 px-4 rounded-full sylva-lime-btn text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft size={14} />
                      <span>Voltar para o Portal</span>
                    </button>
                    {canAccessAdmin(userRole) && (
                      <button
                        type="button"
                        onClick={() => router.push("/configuracoes?tab=parametros")}
                        className="h-9 px-4 rounded-full sylva-pill text-xs font-semibold text-[var(--foreground)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Settings size={13} />
                        <span>Configurações Gerais</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
