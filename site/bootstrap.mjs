async function loadFragment(placeholder) {
  const url = new URL(placeholder.dataset.fragment, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url.pathname}: HTTP ${response.status}`);
  }
  const template = document.createElement("template");
  template.innerHTML = await response.text();
  if (template.content.childElementCount !== 1) {
    throw new Error(`Expected one root element in ${url.pathname}`);
  }
  return template.content;
}

try {
  const placeholders = [...document.querySelectorAll("template[data-fragment]")];
  const fragments = await Promise.all(placeholders.map(loadFragment));
  placeholders.forEach((placeholder, index) => placeholder.replaceWith(fragments[index]));
  await import("./app.mjs");
} catch (error) {
  console.error("Could not start Revolve.", error);
  document.getElementById("startup-error").hidden = false;
}
