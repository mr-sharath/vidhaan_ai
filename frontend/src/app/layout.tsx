import type { Metadata } from "next";
import { Inter, Lora, Geist } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

const lora = Lora({
  variable: "--font-display-google",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Vidhaan AI | Production-Grade Indian Legal Assistant Platform",
  description: "Vidhaan AI is a high-fidelity legal research assistant leveraging an agentic hybrid dense-sparse RAG pipeline over authoritative Indian statutory law documents.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
  const cspContent = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    `connect-src 'self' ${apiUrl} http://localhost:8000 http://127.0.0.1:8000 https://*.up.railway.app https://*.fly.dev https://*.run.app https://*.vidhaanai.online https://*.vidhaanai.com https://*.vercel.app wss:`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ') + ';';

  return (
    <html
      lang="en"
      className={cn("h-full", "antialiased", lora.variable, "font-sans", geist.variable)}
    >
      <head>
        <meta
          httpEquiv="Content-Security-Policy"
          content={cspContent}
        />
      </head>
      <body className="min-h-full bg-[#fdfbf7] dark:bg-[#121212] text-[#1e293b] dark:text-slate-100 antialiased">
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
