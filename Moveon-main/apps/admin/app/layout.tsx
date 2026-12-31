import Gate from './Session';
import './globals.css';
import Link from 'next/link';
import type { ReactNode } from 'react';

export const metadata = { title: 'MoveOn Admin' };

const nav = [
  ['/', 'Overview'],
  ['/operations', 'Live test rides'],
  ['/verification', 'Driver verification'],
  ['/commissions', 'Commission settings'],
  ['/cashback', 'Cashback campaigns'],
  ['/cities', 'Cities & categories'],
  ['/settlements', 'Settlements'],
  ['/reports', 'Reports & disputes'],
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <aside>
          <h1>MoveOn</h1>
          <nav>{nav.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}</nav>
        </aside>
        <main><Gate>{children}</Gate></main>
      </body>
    </html>
  );
}
