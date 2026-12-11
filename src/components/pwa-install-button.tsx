"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Share2, Smartphone, X } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
};

export function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");
    const browserNavigator = navigator as Navigator & { standalone?: boolean };
    const updateInstalledState = () => setIsInstalled(standaloneQuery.matches || browserNavigator.standalone === true);
    const updateIosState = () => {
      setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    };
    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };

    updateInstalledState();
    updateIosState();
    standaloneQuery.addEventListener("change", updateInstalledState);
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      standaloneQuery.removeEventListener("change", updateInstalledState);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!installPrompt) {
      dialogRef.current?.showModal();
      return;
    }

    const prompt = installPrompt;
    setInstallPrompt(null);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setIsInstalled(true);
    } catch {
      dialogRef.current?.showModal();
    }
  }

  function closeDialog() {
    if (dialogRef.current?.open) dialogRef.current.close();
  }

  if (isInstalled) return null;

  return (
    <>
      <button
        className="header-install-trigger"
        type="button"
        onClick={() => void handleInstall()}
        aria-label="Install PlayThox app"
        title="Install PlayThox"
      >
        <Download size={17} aria-hidden="true" />
      </button>
      <dialog className="pwa-install-dialog" ref={dialogRef} aria-labelledby="pwa-install-title">
        <div className="pwa-install-dialog-content">
          <div className="pwa-install-dialog-heading">
            <span className="pwa-install-dialog-icon"><Smartphone size={19} aria-hidden="true" /></span>
            <button className="pwa-install-dialog-close" type="button" onClick={closeDialog} aria-label="Close install instructions">
              <X size={17} aria-hidden="true" />
            </button>
          </div>
          <span className="pwa-install-eyebrow">YOUR ARCADE, ONE TAP AWAY</span>
          <h2 id="pwa-install-title">Add PlayThox to your home screen.</h2>
          {isIos ? (
            <ol className="pwa-install-steps">
              <li><Share2 size={16} aria-hidden="true" /><span>Open this page in <strong>Safari</strong> and tap Share.</span></li>
              <li><span className="pwa-install-step-number">2</span><span>Choose <strong>Add to Home Screen</strong>, then tap Add.</span></li>
            </ol>
          ) : (
            <p className="pwa-install-guidance">Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>. The exact wording varies by browser.</p>
          )}
          <p className="pwa-install-note">Your games still play in the browser—installing PlayThox just makes the arcade easier to get back to.</p>
        </div>
      </dialog>
    </>
  );
}
