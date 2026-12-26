import { useEffect } from "react";
import { runtime, useRuntime } from "@/lib";
import { BootScreen, Header, MobileTabBar, ToastView } from "@/components/Frame";
import AuthScreen from "@/components/AuthScreen";
import GenieStage from "@/components/GenieStage";
import CartPanel from "@/components/CartPanel";
import Discover from "@/components/Discover";
import OrdersView from "@/components/Orders";
import { CartDrawerOverlay, DishMenuModal, EngineRoomModal, ProfileModal, TrackerModal } from "@/components/Modals";
import GroupModal from "@/components/GroupModal";

export default function App() {
  const state = useRuntime();

  useEffect(() => {
    void runtime.init();
  }, []);

  const userId = state.user?.id ?? null;
  // Open the group table from an invite link, including right after sign in or sign up.
  useEffect(() => {
    if (!state.ready || !userId) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("group")) runtime.openGroup();
  }, [state.ready, userId]);

  if (!state.ready) return <BootScreen />;

  if (!state.user) {
    return (
      <>
        <AuthScreen />
        <ToastView />
      </>
    );
  }

  const isOrders = state.view === "orders";

  return (
    <div className="app-shell flex min-h-dvh flex-col">
      <Header />
      <main className="mx-auto w-full max-w-[1480px] flex-1 px-3 pb-4 pt-2 sm:px-5 lg:px-7">
        {isOrders ? (
          <div className="workspace">
            <OrdersView />
          </div>
        ) : (
          <div className="workspace genie-workspace">
            <div className="h-full min-w-0">{state.view === "genie" ? <GenieStage /> : <Discover />}</div>
            <aside className="hidden h-full min-h-0 xl:block" aria-label="Cart summary">
              <CartPanel />
            </aside>
          </div>
        )}
      </main>
      <MobileTabBar />
      <ProfileModal />
      <EngineRoomModal />
      <DishMenuModal />
      <TrackerModal />
      <CartDrawerOverlay />
      <GroupModal />
      <ToastView />
    </div>
  );
}
