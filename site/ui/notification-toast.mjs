const byId = (id) => document.getElementById(id);

// Presents app messages and errors at the top edge of the drawing.
export class NotificationToast {
  #root = byId("engine-status");
  #message = byId("engine-status-message");
  #expand = byId("engine-status-expand");
  #details = byId("engine-status-details");
  #detail = byId("engine-status-detail");
  #action = byId("engine-status-action");
  #dismiss = byId("engine-status-dismiss");
  #onCancel;
  #runAction;
  #timer;
  #source;

  constructor({ onCancel }) {
    this.#onCancel = onCancel;
    this.#expand.addEventListener("click", () => this.#setExpanded(this.#details.hidden));
    this.#dismiss.addEventListener("click", () => this.dismiss());
    this.#action.addEventListener("click", () => this.#runAction?.());
  }

  get text() {
    return this.#message.textContent;
  }

  // `action` adds one button, e.g. { label: "Process", run() {} }. Progress messages default to Cancel.
  // `source` tags the message so that source can later clear only its own message.
  show({ message, severity = "info", details = "", operationName, action, source }) {
    if (!message) {
      this.clear(source);
      return;
    }

    window.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#source = source;
    this.#message.textContent = operationName ? `${operationName} · ${message}` : message;
    this.#message.setAttribute("role", severity === "error" ? "alert" : "status");
    this.#message.setAttribute("aria-live", severity === "error" ? "assertive" : "polite");
    this.#detail.textContent = details;
    this.#root.dataset.severity = severity;
    this.#root.hidden = false;
    const button = action ?? (severity === "progress" ? { label: "Cancel", run: this.#onCancel } : undefined);
    this.#runAction = button?.run;
    this.#action.textContent = button?.label ?? "";
    this.#action.hidden = !button;
    this.#expand.hidden = !details;
    this.#setExpanded(false);

    if (severity === "success") this.#timer = window.setTimeout(() => this.dismiss(), 3000);
  }

  // Without a source, clears any message.
  clear(source) {
    if (source !== undefined && source !== this.#source) return;
    window.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#message.textContent = "";
    this.#detail.textContent = "";
    this.#root.hidden = true;
    this.#setExpanded(false);
  }

  dismiss() {
    window.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#root.hidden = true;
  }

  #setExpanded(expanded) {
    this.#details.hidden = !expanded;
    this.#expand.setAttribute("aria-expanded", String(expanded));
    const label = expanded ? "Hide details" : "Show details";
    this.#expand.setAttribute("aria-label", label);
    this.#expand.title = label;
    const path = this.#expand.querySelector("path");
    path.setAttribute("d", expanded ? "m5 13 5-5 5 5" : "m5 7 5 5 5-5");
  }
}
