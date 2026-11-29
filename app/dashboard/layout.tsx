import ChariowStatusNotice from "@/components/ChariowStatusNotice";
import { MaintenanceNoticeBanner } from "@/components/MaintenanceNoticeBanner";
import { MaintenanceNoticeProvider } from "@/components/MaintenanceNoticeContext";
import { SubscriptionPaywallGate } from "@/components/SubscriptionPaywallGate";
import { getMaintenanceNotice } from "@/lib/maintenance-notice";

// Le garde d'abonnement et le bandeau sont montés ici pour couvrir /dashboard
// et toutes ses futures sous-pages sans bloquer les autres parcours de Vendeo.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const notice = await getMaintenanceNotice();
  return (
    <MaintenanceNoticeProvider initial={notice}>
      <MaintenanceNoticeBanner />
      <SubscriptionPaywallGate />
      {children}
      <ChariowStatusNotice />
    </MaintenanceNoticeProvider>
  );
}
