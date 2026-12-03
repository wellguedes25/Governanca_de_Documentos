"use client";

import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface LicenseBannerState {
  state: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'INVALID' | 'UNLICENSED_DEV';
  message: string;
}

export function LicenseBanner() {
  const [banner, setBanner] = useState<LicenseBannerState | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/license')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (
          data.state === 'GRACE_PERIOD' ||
          data.state === 'EXPIRED' ||
          data.state === 'INVALID'
        ) {
          setBanner({ state: data.state, message: data.message });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!banner || dismissed) return null;

  const isCritical = banner.state === 'EXPIRED' || banner.state === 'INVALID';

  return (
    <div
      className={`mx-4 md:mx-7 lg:mx-9 mt-3 px-4 py-2.5 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
        isCritical ? 'tone-danger' : 'tone-warning'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle size={15} className="shrink-0" />
        <span className="font-semibold truncate">{banner.message}</span>
      </div>
      {banner.state === 'GRACE_PERIOD' && (
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
          title="Ocultar aviso"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
