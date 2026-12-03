import { downloadExport, markdownExport, pdfExport } from "/workbook-export.js";

const sections = [...document.querySelectorAll("[data-activity]")];
const links = [...document.querySelectorAll("#activities a")];
const fields = [...document.querySelectorAll("[data-response]")];
const participantFields = [...document.querySelectorAll("[data-participant]")];
const notebookFields = [...fields, ...participantFields];
const progress = document.querySelector("#progress");
const status = document.querySelector("#save-status");
const storageId = document.querySelector('meta[name="workbook-storage"]').content;
const storageKey = "tec01-v3:" + storageId;
const legacyKey = "tec01-v2:" + storageId;
const sidebarKey = "tec01-sidebar:" + storageId;
const notebook = document.querySelector("#notebook");
const sidebar = document.querySelector("#activity-sidebar");
const sidebarToggle = document.querySelector(".sidebar-toggle");
const blocks = [];
const dirtyFields = new Set();

function applyNotebook(snapshot) {
  for (const field of notebookFields) {
    if (dirtyFields.has(field)) continue;
    const source = field.hasAttribute("data-participant") ? snapshot.$participant : snapshot;
    const value = typeof source?.[field.id] === "string" ? source[field.id] : "";
    const displayed = field.type === "text" ? value.replace(/\r\n?|\n/g, " ") : value;
    if (field.value !== displayed) field.value = displayed;
  }
}

try {
  const current = localStorage.getItem(storageKey);
  const snapshot = JSON.parse(current ?? localStorage.getItem(legacyKey) ?? "{}") ?? {};
  applyNotebook(snapshot);
  if (current === null) localStorage.setItem(storageKey, JSON.stringify(snapshot));
} catch {
  status.textContent = "Saved notebook could not be loaded or migrated in this browser.";
}
function updateProgress() {
  let started = 0;
  for (const section of sections) {
    const hasAnswers = [...section.querySelectorAll("[data-response]")].some(field => field.value.trim());
    const indicator = document.getElementById("state-" + section.id);
    indicator.textContent = hasAnswers ? "Started" : "";
    if (hasAnswers) started += 1;
  }
  progress.value = started;
  document.querySelector("#progress-count").textContent = started + " of " + sections.length + " sections started";
  for (const { button, answers } of blocks) {
    button.hidden = !answers.some(field => field.value.trim());
  }
}

function persistNotebook(excludedFields = []) {
  try {
    const snapshot = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem(legacyKey) ?? "{}") ?? {};
    snapshot.$participant ??= {};
    for (const field of dirtyFields) {
      const target = field.hasAttribute("data-participant") ? snapshot.$participant : snapshot;
      if (field.value.trim()) target[field.id] = field.value;
      else delete target[field.id];
    }
    for (const field of excludedFields) delete snapshot[field.id];
    localStorage.setItem(storageKey, JSON.stringify(snapshot));
    dirtyFields.clear();
    applyNotebook(snapshot);
    return true;
  } catch {
    status.textContent = "Browser storage is unavailable. Download your notebook before leaving.";
    return false;
  }
}

function save(message) {
  if (persistNotebook() && status.textContent !== message) status.textContent = message;
  updateProgress();
}

for (const section of sections) {
  const groups = new Map();
  for (const field of section.querySelectorAll("[data-response]")) {
    const group = field.dataset.group;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(field);
  }
  for (const [group, answers] of groups) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "clear-block";
    button.textContent = "Clear block";
    const label = group || section.querySelector("h2").textContent.trim();
    button.setAttribute("aria-label", "Clear block: " + label);
    button.addEventListener("click", () => {
      if (!window.confirm("Clear answers in “" + label + "”?")) return;
      if (!persistNotebook(answers)) return;
      updateProgress();
      status.textContent = "Block cleared.";
      answers[0].focus();
    });
    answers.at(-1).closest(".response").after(button);
    blocks.push({ button, answers });
  }
}

function showActivity() {
  const selected = sections.find(section => "#" + section.id === location.hash) ?? sections[0];
  for (const section of sections) section.hidden = section !== selected;
  for (const link of links) {
    if (link.hash === "#" + selected.id) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  return selected;
}

function sectionStarted(section) {
  return [...section.querySelectorAll("[data-response]")].some(field => field.value.trim());
}

function showSidebar(visible) {
  sidebar.hidden = !visible;
  notebook.classList.toggle("sidebar-hidden", !visible);
  sidebarToggle.setAttribute("aria-expanded", String(visible));
  const label = visible ? "Hide activities" : "Show activities";
  sidebarToggle.setAttribute("aria-label", label);
  sidebarToggle.title = label;
}

try {
  showSidebar(localStorage.getItem(sidebarKey) !== "hidden");
} catch {
  showSidebar(true);
}
sidebarToggle.addEventListener("click", () => {
  showSidebar(sidebar.hidden);
  try {
    localStorage.setItem(sidebarKey, sidebar.hidden ? "hidden" : "visible");
  } catch {
    // The toggle still works when browser storage is unavailable.
  }
});

window.addEventListener("hashchange", () => {
  showActivity().querySelector("h2").focus();
  notebook.scrollIntoView();
});
window.addEventListener("storage", event => {
  if (event.key !== storageKey) return;
  applyNotebook(JSON.parse(event.newValue ?? "{}") ?? {});
  updateProgress();
});
for (const field of notebookFields) {
  field.addEventListener("input", () => {
    dirtyFields.add(field);
    save("Notebook saved in this browser.");
  });
}
document.querySelector("#save-notebook").addEventListener("click", () => {
  save("Saved. Your notebook is stored in this browser.");
});

function unansweredPrompt(section) {
  return [...section.querySelectorAll("[data-response]")].find(field => {
    const label = field.labels[0].textContent.trim();
    if (field.value.trim() || label === "Reason (optional note):") return false;
    if (label !== "If conditional, what is missing?") return true;
    const block = blocks.find(item => item.answers.includes(field));
    const choice = block?.answers.find(answer => answer.tagName === "SELECT");
    return choice?.value.startsWith("C ") ?? false;
  });
}

document.querySelector("#resume-writing").addEventListener("click", () => {
  const selected = sections.find(section => "#" + section.id === location.hash);
  const started = sections.filter(sectionStarted);
  const preferred = selected ?? started.at(-1) ?? sections[0];
  const candidates = [preferred, ...started.filter(section => section !== preferred)];
  const next = candidates.map(unansweredPrompt).find(Boolean);
  const section = next?.closest("[data-activity]") ?? preferred;
  if (section !== selected) {
    history.pushState(null, "", "#" + section.id);
    showActivity();
  }
  const target = next ?? section.querySelector("h2");
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center" });
  if (!next) status.textContent = "No unanswered prompts in your started activities.";
});

function exportData() {
  const entries = fieldList => [...fieldList]
    .filter(field => field.value.trim())
    .map(field => ({
      group: field.dataset.group ?? "",
      label: field.labels[0].textContent.trim(),
      value: field.value.trim(),
    }));
  const details = entries(participantFields);
  const activities = sections.map(section => ({
    title: section.querySelector("h2").textContent.trim(),
    answers: entries(section.querySelectorAll("[data-response]")),
  })).filter(activity => activity.answers.length);
  if (!details.length && !activities.length) {
    status.textContent = "Add participant details or an answer before downloading your notebook.";
    return null;
  }
  return { details, activities };
}

document.querySelector("#export").addEventListener("click", () => {
  const data = exportData();
  if (data) downloadExport(markdownExport(data), "md");
});
const pdfButton = document.querySelector("#export-pdf");
pdfButton.addEventListener("click", async () => {
  const data = exportData();
  if (!data) return;
  pdfButton.disabled = true;
  status.textContent = "Preparing PDF…";
  try {
    downloadExport(await pdfExport(data), "pdf");
    status.textContent = "PDF ready.";
  } catch {
    status.textContent = "Could not create the PDF. Try again or download Markdown.";
  } finally {
    pdfButton.disabled = false;
  }
});
for (const block of document.querySelectorAll(".activity pre")) {
  const code = block.querySelector("code");
  if (!code) continue;
  const button = document.createElement("button");
  button.className = "copy";
  button.type = "button";
  button.textContent = "Copy text";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent.trimEnd());
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = "Copy text"; }, 1600);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "Text selected";
    }
  });
  block.before(button);
}
showActivity();
updateProgress();
