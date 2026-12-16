// Copies the prompt. Without script or clipboard access the prompt stays
// readable and can be selected by hand.

const button = /** @type {HTMLButtonElement} */ (document.getElementById("copy"));
const prompt = /** @type {HTMLElement} */ (document.getElementById("prompt"));

button.hidden = false;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent ?? "");
    button.textContent = "Copied";
  } catch {
    getSelection()?.selectAllChildren(prompt);
    button.textContent = "Selected, copy with Ctrl+C";
  }
  setTimeout(() => (button.textContent = "Copy prompt"), 2500);
});
