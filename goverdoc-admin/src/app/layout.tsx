import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Goverdoc Admin — Control Plane Enterprise',
  description: 'Portal do fornecedor para gestão de hospitais, licenciamento Ed25519 e geração de Kits POC.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen antialiased bg-[#090d14] text-slate-100">{children}</body>
    </html>
  );
}
