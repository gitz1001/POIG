import { useInstallPrompt } from '../hooks/useInstallPrompt';

/**
 * "Install Emoh" button. Where the browser has no install prompt (iOS Safari,
 * Firefox), it shows the manual steps instead when `showHint` is set.
 */
export function InstallButton({ showHint = false }: { showHint?: boolean }) {
  const { canInstall, isInstalled, isIOS, install } = useInstallPrompt();

  if (isInstalled) {
    return showHint ? <p className="text-sm opacity-70" style={{ margin: 0 }}>Emoh is installed on this device.</p> : null;
  }

  if (canInstall) {
    return (
      <button className="btn btn-secondary" onClick={install}>
        Install Emoh on this device
      </button>
    );
  }

  if (!showHint) return null;

  return (
    <p className="text-sm opacity-70" style={{ margin: 0 }}>
      {isIOS
        ? 'To install: open Emoh in Safari, tap Share, then "Add to Home Screen".'
        : 'To install: open your browser menu and choose "Install app" or "Add to Home screen". Chrome and Edge work best.'}
    </p>
  );
}
