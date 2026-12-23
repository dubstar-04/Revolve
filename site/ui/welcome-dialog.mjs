export function setupWelcomeDialog(dialog, trigger) {
  const content = dialog.querySelector(".welcome-pages");
  const pages = [...content.querySelectorAll(":scope > section")];
  const back = dialog.querySelector("#welcome-back");
  const next = dialog.querySelector("#welcome-next");
  const pagination = dialog.querySelector("#welcome-dots");
  let current = 0;
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    dialog.close();
  });
  const dots = pages.map((page, index) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.setAttribute("aria-label", `Page ${index + 1} of ${pages.length}: ${page.querySelector("h3").textContent}`);
    dot.addEventListener("click", () => show(index));
    return dot;
  });
  pagination.append(...dots);

  function show(index) {
    if (index < 0 || index >= pages.length) return;
    pages[current].hidden = true;
    dots[current].removeAttribute("aria-current");
    current = index;
    pages[current].hidden = false;
    content.scrollTop = 0;
    dots[current].setAttribute("aria-current", "page");
    back.setAttribute("aria-disabled", String(current === 0));
    next.setAttribute("aria-disabled", String(current === pages.length - 1));
  }

  back.addEventListener("click", () => show(current - 1));
  next.addEventListener("click", () => show(current + 1));
  function open() {
    show(0);
    dialog.showModal();
  }
  trigger.addEventListener("click", open);
  return open;
}
