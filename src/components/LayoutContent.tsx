"use client";

import { useState, useEffect, useRef } from "react";
import Sidebar from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { GlobalSearchModal } from "@/components/GlobalSearchModal";
import { LicenseBanner } from "@/components/LicenseBanner";
import { usePathname, useRouter } from "next/navigation";
import { useUI } from "@/context/UIContext";

const IDLE_TIMEOUT_MINUTES = Math.max(
  1,
  Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES || 20) || 20
);
const IDLE_TIMEOUT_MS = IDLE_TIMEOUT_MINUTES * 60 * 1000;

export default function LayoutContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { toggleSidebar } = useUI();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityRef = useRef<number>(0);

  // Ocultar shell apenas nas páginas públicas (home, conexão, privacidade e termos)
  const isPublicPage =
    pathname === "/" ||
    pathname === "/connect" ||
    pathname === "/privacidade" ||
    pathname === "/termos";
  const showNav = !isPublicPage;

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
          <div className="w-full max-w-[1600px] mx-auto flex flex-col">{children}</div>
        </main>
      </div>
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
