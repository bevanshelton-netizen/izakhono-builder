import type { Metadata } from 'next';
import './globals.css';
import './public-presence.css';
import './appearance-overrides.css';

export const metadata: Metadata = {
  title: 'CONNECTA by IZAKHONO — Public conversation, communities and opportunity',
  description: 'An African-built, privacy-first public conversation network with user-controlled feeds, communities and a safety-first social experience.',
  applicationName: 'CONNECTA',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'CONNECTA',
    statusBarStyle: 'default',
  },
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icon.svg', type: 'image/svg+xml' }],
  },
};

export const viewport = {
  themeColor: '#176b54',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
