import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/context/ThemeContext";
import { AuthProvider } from "@/context/AuthContext";
import { TrainingProvider } from "@/context/TrainingContext";

export const metadata: Metadata = {
  title: "Insight AI — Turn Raw Data into Instant Decisions",
  description:
    "Insight AI is an automated data analytics platform. Upload any dataset and get a full AI-powered dashboard in seconds. No SQL. No complex dashboards.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <ThemeProvider>
          <AuthProvider>
            <TrainingProvider>{children}</TrainingProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
