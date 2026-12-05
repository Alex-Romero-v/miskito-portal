import type { Metadata, Viewport } from "next";
import "./globals.css";
import { LITE_MODE_INLINE_SCRIPT } from "@/lib/lite";

export const metadata: Metadata = {
  title: "Voz Miskito",
  description: "Portal privado de recopilación de voz en miskito.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <head>
        <script dangerouslySetInnerHTML={{ __html: LITE_MODE_INLINE_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
