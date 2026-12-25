import { getChatPage, safeCall } from "../../shared/wb-chat/chatPage";
import { overlayStack } from "../../shared/ui/overlayStack.svelte";
import type { StudioStore } from "./studioStore.svelte";

/**
 * Syncs WB Chat native Mini App bridge controls (MainButton, BackButton,
 * ClosingConfirmation, themeChanged, and tab visibility autosave flush)
 * with the reactive `StudioStore`.
 */
export function createHostBridge(studio: StudioStore, keyboardOpen: () => boolean) {
  let colorScheme = $state<"light" | "dark">(
    getChatPage()?.colorScheme || "light",
  );

  function setupEffects(): void {
    $effect(() => {
      // Text & options persist automatically to localStorage; only guard if unsaved images are attached
      const shouldGuard = studio.composer.images.length > 0;
      safeCall((cp) => {
        if (shouldGuard) cp.enableClosingConfirmation();
        else cp.disableClosingConfirmation();
      });
    });

    $effect(() => {
      const hasOverlay = overlayStack.size > 0;
      const tab = studio.activeTab;
      safeCall((cp) => {
        if (hasOverlay || tab !== "editor") cp.BackButton.show();
        else cp.BackButton.hide();
      });
    });

    $effect(() => {
      if (!studio.bridgeAvailable) return;
      const active = studio.canPublishNow;
      const busy = studio.publishing;
      const label = studio.publishBtnLabel;
      const hideMain =
        keyboardOpen() ||
        studio.activeTab === "library" ||
        studio.publishSheetOpen ||
        studio.onboardingSheetOpen ||
        studio.channelPickerOpen ||
        studio.ctaSheetOpen ||
        !!studio.drafts.lastPublished.length ||
        studio.publishFailures.length > 0 ||
        studio.adaptation.aiModalOpen ||
        studio.adaptation.diffModalOpen ||
        studio.dialog.open;

      safeCall((cp) => {
        if (hideMain) {
          cp.MainButton.hide();
          return;
        }
        cp.MainButton.setParams({
          text: label.slice(0, 64),
          is_visible: true,
          is_active: active,
          is_progress_visible: busy,
        });
      });
    });
  }

  function mount(): () => void {
    const onThemeChanged = () => {
      colorScheme = getChatPage()?.colorScheme || "light";
    };
    const onBack = () => {
      if (overlayStack.closeTop()) return;
      studio.activeTab = "editor";
    };
    const onPublishClick = () => {
      if (!keyboardOpen()) void studio.requestPublish();
    };
    const onHostReload = (ev: MessageEvent) => {
      if (ev.data && ev.data.studioHostReload) void studio.loadBootstrap();
    };
    const flushNow = () =>
      studio.composer.flushAutosave(studio.channels.selectedId);
    const onVisChange = () => {
      if (document.visibilityState === "hidden") flushNow();
    };

    safeCall((cp) => {
      cp.expand?.();
      cp.MainButton.onClick(onPublishClick);
      cp.BackButton.onClick(onBack);
      cp.onEvent("themeChanged", onThemeChanged);
    });

    window.addEventListener("message", onHostReload);
    window.addEventListener("beforeunload", flushNow);
    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", onVisChange);

    return () => {
      window.removeEventListener("message", onHostReload);
      window.removeEventListener("beforeunload", flushNow);
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", onVisChange);
      safeCall((cp) => {
        cp.MainButton.offClick(onPublishClick);
        cp.BackButton.offClick(onBack);
        cp.offEvent("themeChanged", onThemeChanged);
      });
    };
  }

  return {
    get colorScheme() {
      return colorScheme;
    },
    setupEffects,
    mount,
  };
}
