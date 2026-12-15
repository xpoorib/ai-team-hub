import type { Metadata } from 'next';
import { Sidebar } from '@/components/Sidebar';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Team Hub',
  description: 'Connect multiple AI services and run them together as one coordinated team.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{const t=localStorage.getItem('hub-theme');if(t==='light')document.documentElement.classList.remove('dark');}catch(e){}`
          }}
        />
      </head>
      <body className="min-h-screen bg-hub-bg text-zinc-200 antialiased">
        <Sidebar />
        <main className="min-h-screen px-4 py-6 md:ml-60 md:px-8">{children}</main>
      </body>
    </html>
  );
}
