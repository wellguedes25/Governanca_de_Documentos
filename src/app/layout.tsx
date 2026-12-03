import type { Metadata } from "next";
import "./globals.css";

import { UIProvider } from "@/context/UIContext";
import LayoutContent from "@/components/LayoutContent";

export const metadata: Metadata = {
  title: "Goverdoc Pro — Governança Clínica",
  description: "Monitoramento e Auditoria Inteligente de Documentos Clínicos",
  icons: {
    icon: "/brand/goverdoc-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" data-theme="dark" className="dark" suppressHydrationWarning>
      <body
        className="antialiased"
        suppressHydrationWarning
      >
        <UIProvider>
          <LayoutContent>
            {children}
          </LayoutContent>
        </UIProvider>
      </body>
    </html>
  );
}
