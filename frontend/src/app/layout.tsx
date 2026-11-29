import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Oswald } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const oswald = Oswald({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700"],
});

export const metadata: Metadata = {
  title: "Fab16 — Living Brand & Strategy Brain",
  description:
    "The one place every agent reads to make anything the outside world sees feel unmistakably like your company.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider
      appearance={{
        variables: {
          colorPrimary: "#F5C518",
          colorPrimaryForeground: "#090B10",
          colorBackground: "#10131B",
          colorForeground: "#F4F5F7",
          colorMutedForeground: "#94A3B8",
          colorNeutral: "#FFFFFF",
          colorInput: "#080A0E",
          colorInputForeground: "#FFFFFF",
          borderRadius: "0.75rem",
        },
      }}
    >
      <html
        lang="en"
        className={`${inter.variable} ${jetbrainsMono.variable} ${oswald.variable} dark h-full antialiased`}
      >
        <body className="min-h-full bg-[#080A0E] text-zinc-100 font-sans selection:bg-amber-400 selection:text-zinc-950 overflow-x-hidden">
          {children}
        </body>
      </html>
    </ClerkProvider>
  );
}
