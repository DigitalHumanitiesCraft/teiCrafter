// Copies the prompt. Without script or clipboard access the prompt stays
// readable and can be selected by hand.

const button = /** @type {HTMLButtonElement} */ (document.getElementById("copy"));
const prompt = /** @type {HTMLElement} */ (document.getElementById("prompt"));

const feedback = document.getElementById("copy-status");
button.hidden = false;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent ?? "");
    feedback.textContent = "Copied";
  } catch {
    const selection = getSelection();
    selection?.selectAllChildren(prompt);
    feedback.textContent = selection?.toString() === prompt.textContent
      ? "Prompt selected. Use Copy."
      : "Select the prompt and copy it.";
  }
});
