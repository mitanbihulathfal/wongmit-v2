export function setExportButtonLoading(button, loading, label = "Menyiapkan...") {
  if (!button) return;
  if (loading) {
    if (!button.dataset.exportLabel) button.dataset.exportLabel = button.textContent.trim();
    button.disabled = true;
    button.innerHTML = `<span class="export-loading-label"><span class="export-spinner" aria-hidden="true"></span>${label}</span>`;
    return;
  }

  button.textContent = button.dataset.exportLabel || button.textContent;
  delete button.dataset.exportLabel;
  button.disabled = false;
}
