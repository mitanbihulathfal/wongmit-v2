export function printWithDocumentLabel(label) {
  const root = document.documentElement;
  const previousValue = root.style.getPropertyValue("--print-doc-label");
  const previousPriority = root.style.getPropertyPriority("--print-doc-label");
  let restored = false;
  let fallbackTimer;

  const restoreLabel = () => {
    if (restored) return;
    restored = true;
    window.removeEventListener("afterprint", restoreLabel);
    window.clearTimeout(fallbackTimer);
    if (previousValue) root.style.setProperty("--print-doc-label", previousValue, previousPriority);
    else root.style.removeProperty("--print-doc-label");
  };

  root.style.setProperty("--print-doc-label", JSON.stringify(label));
  window.addEventListener("afterprint", restoreLabel, { once: true });
  fallbackTimer = window.setTimeout(restoreLabel, 60000);
  try {
    window.print();
  } catch (error) {
    restoreLabel();
    throw error;
  }
}
