const escapeHtml = (text) => text.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);
const WORD_KINDS = { G: "g", M: "m", T: "m", X: "x", U: "x", Z: "z", W: "z" };
const TOKEN = /(\([^)]*\)?|;.*)|([A-Za-z])[+-]?(?:\d+\.?\d*|\.\d+)/g;

// Returns one G-code line as HTML with comments and G, M, T, X and Z words marked.
export function gcodeLineHtml(line) {
  let html = "";
  let last = 0;
  for (const match of line.matchAll(TOKEN)) {
    const kind = match[1] ? "comment" : WORD_KINDS[match[2].toUpperCase()];
    const token = escapeHtml(match[0]);
    html += escapeHtml(line.slice(last, match.index)) + (kind ? `<span class="gcode-${kind}">${token}</span>` : token);
    last = match.index + match[0].length;
  }
  return html + escapeHtml(line.slice(last));
}
