import type { Metadata } from "next";
import TestToolsPanel from "@/components/test-tools/test-tools-panel";

export const metadata: Metadata = { title: "Test Tools | LeadEngine" };

export default function TestToolsPage() {
  return <TestToolsPanel />;
}
