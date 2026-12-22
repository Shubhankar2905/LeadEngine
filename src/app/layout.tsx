import type { Metadata } from "next";
import SiteNav from "@/components/site-nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "LeadEngine — Lead Distribution",
  description: "Submit service enquiries, monitor provider quotas, and test automated lead distribution and payment recovery.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col"><SiteNav />{children}</body>
    </html>
  );
}
