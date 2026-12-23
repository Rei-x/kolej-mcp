/**
 * Sends the decision with fetch, because browsers also apply `form-action`
 * to the redirect that follows a form.
 */
export const consentScript = `
const form = document.currentScript.closest("form");
const status = form.querySelector('[data-slot="consent-status"]');
const buttons = form.querySelectorAll("button");
async function send(decision) {
  buttons.forEach((button) => { button.disabled = true; });
  status.dataset.failed = "false";
  status.textContent = form.dataset.pending;
  try {
    const body = new FormData(form);
    body.set(form.dataset.decision, decision);
    const response = await fetch(form.getAttribute("action"), { method: "POST", headers: { Accept: "application/json" }, body, credentials: "same-origin" });
    if (!response.ok) throw new Error(await response.text());
    const result = await response.json();
    window.location.assign(result.redirectTo);
  } catch (failure) {
    status.dataset.failed = "true";
    status.textContent = failure instanceof Error && failure.message ? failure.message : form.dataset.failed;
    buttons.forEach((button) => { button.disabled = false; });
  }
}
buttons.forEach((button) => button.addEventListener("click", () => send(button.value)));
form.addEventListener("submit", (event) => { event.preventDefault(); send("allow"); });
`;
