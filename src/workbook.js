import { downloadExport, markdownExport, pdfExport } from "/workbook-export.js";
import { setupCohorts } from "/workbook-cohorts.js";

const sections = [...document.querySelectorAll("[data-activity]")];
const links = [...document.querySelectorAll("#activities a")];
const fields = [...document.querySelectorAll("[data-response]")];
const participantFields = [...document.querySelectorAll("[data-participant]")];
const diagramFields = [...document.querySelectorAll("[data-diagram-field]")];
const notebookFields = [...fields, ...participantFields, ...diagramFields];
const progress = document.querySelector("#progress");
const status = document.querySelector("#save-status");
const storageId = document.querySelector('meta[name="workbook-storage"]').content;
const storageKey = "tec01-v4:" + storageId;
const legacyKeys = ["tec01-v3:" + storageId, "tec01-v2:" + storageId];
const sidebarKey = "tec01-sidebar:" + storageId;
const masthead = document.querySelector(".masthead");
const notebook = document.querySelector("#notebook");
const sidebar = document.querySelector("#activity-sidebar");
const sidebarToggle = document.querySelector(".sidebar-toggle");
const downloadMenu = document.querySelector("#download-menu");
const diagrams = new Map([...document.querySelectorAll("[data-diagram]")].map(diagram => [
  diagram.closest("[data-activity]").id, diagram,
]));
const blocks = [];
const dirtyFields = new Set();
const cohortControls = setupCohorts(sections, sectionStarted, updateProgress);

function fieldStorage(snapshot, field) {
  if (field.hasAttribute("data-participant")) return snapshot.$participant;
  if (field.hasAttribute("data-diagram-field")) return snapshot.$diagrams;
  return snapshot;
}

function applyNotebook(snapshot) {
  for (const field of notebookFields) {
    if (dirtyFields.has(field)) continue;
    const source = fieldStorage(snapshot, field);
    const value = typeof source?.[field.id] === "string" ? source[field.id] : "";
    const displayed = field.type === "text" ? value.replace(/\r\n?|\n/g, " ") : value;
    if (field.value !== displayed) field.value = displayed;
  }
}

function readDiagram(diagram) {
  const inputs = [...diagram.querySelectorAll("[data-diagram-step]")];
  const steps = inputs.map(input => input.value.trim() || input.placeholder);
  const from = diagram.querySelector("select").value;
  const condition = diagram.querySelector('[id$="-branch-condition"]').value.trim();
  const destination = diagram.querySelector('[id$="-branch-destination"]').value.trim();
  const branch = from !== "" || condition || destination
    ? { from: from === "" ? null : Number(from), condition, destination }
    : null;
  return { steps, branch, edited: inputs.some(input => input.value.trim()) || Boolean(branch) };
}

function renderDiagrams() {
  for (const diagram of diagrams.values()) {
    const { steps, branch } = readDiagram(diagram);
    const nodes = diagram.querySelectorAll("[data-diagram-node]");
    const origin = diagram.querySelector("select");
    for (const [index, label] of steps.entries()) {
      nodes[index].textContent = label;
      origin.options[index + 1].textContent = (index + 1) + ". " + label;
    }
    diagram.querySelector("[data-diagram-branch]").hidden = !branch;
    if (!branch) continue;
    diagram.querySelector("[data-diagram-branch-from]").textContent = steps[branch.from] ?? "Choose a branch step";
    diagram.querySelector("[data-diagram-branch-condition]").textContent = branch.condition;
    diagram.querySelector("[data-diagram-branch-destination]").textContent = branch.destination || "Add a destination";
  }
}

function sectionStarted(section) {
  return [...section.querySelectorAll("[data-response], [data-diagram-field]")].some(field => field.value.trim());
}

function readNotebook() {
  for (const key of [storageKey, ...legacyKeys]) {
    const saved = localStorage.getItem(key);
    if (saved !== null) return JSON.parse(saved) ?? {};
  }
  return {};
}

try {
  applyNotebook(readNotebook());
} catch {
  status.textContent = "Saved notebook could not be loaded or migrated in this browser.";
}
function updateProgress() {
  let started = 0;
  for (const [index, section] of sections.entries()) {
    const finished = cohortControls.isFinished(index);
    const hasAnswers = finished || sectionStarted(section);
    const indicator = document.getElementById("state-" + section.id);
    indicator.textContent = finished ? "Finished" : hasAnswers ? "Started" : "";
    if (hasAnswers) started += 1;
  }
  progress.value = started;
  document.querySelector("#progress-count").textContent = started + " of " + sections.length + " sections started";
  for (const { button, answers } of blocks) {
    button.hidden = !answers.some(field => field.value.trim());
  }
  renderDiagrams();
}

async function persistNotebook(excludedFields = []) {
  const write = () => {
    const snapshot = readNotebook();
    snapshot.$participant ??= {};
    snapshot.$diagrams ??= {};
    for (const field of dirtyFields) {
      const target = fieldStorage(snapshot, field);
      if (field.value.trim()) target[field.id] = field.value;
      else delete target[field.id];
    }
    for (const field of excludedFields) delete snapshot[field.id];
    localStorage.setItem(storageKey, JSON.stringify(snapshot));
    dirtyFields.clear();
    applyNotebook(snapshot);
    return true;
  };
  try {
    return navigator.locks ? await navigator.locks.request(storageKey, write) : write();
  } catch {
    status.textContent = "Browser storage is unavailable. Download your notebook before leaving.";
    return false;
  }
}

async function save(message) {
  if (await persistNotebook()) {
    if (status.textContent !== message) status.textContent = message;
    cohortControls.scheduleProgress();
  }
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
    button.addEventListener("click", async () => {
      if (!window.confirm("Clear answers in “" + label + "”?")) return;
      if (!await persistNotebook(answers)) return;
      cohortControls.scheduleProgress();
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
  try {
    applyNotebook(readNotebook());
    updateProgress();
  } catch {
    status.textContent = "Saved notebook could not be loaded in this browser.";
  }
});

function updateMasthead() {
  const threshold = masthead.classList.contains("is-compact") ? 24 : 120;
  masthead.classList.toggle("is-compact", window.scrollY > threshold);
}

window.addEventListener("scroll", updateMasthead, { passive: true });
updateMasthead();
for (const field of notebookFields) {
  field.addEventListener("input", () => {
    dirtyFields.add(field);
    save("Autosaved");
  });
}
document.querySelector("#save-notebook").addEventListener("click", () => {
  save("Saved in this browser.");
});

function closeDownloadMenu() {
  downloadMenu.open = false;
  downloadMenu.querySelector("summary").focus();
}

downloadMenu.addEventListener("keydown", event => {
  if (event.key === "Escape" && downloadMenu.open) closeDownloadMenu();
});
document.addEventListener("click", event => {
  if (!downloadMenu.contains(event.target)) downloadMenu.open = false;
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
  const cohortName = cohortControls.cohortName();
  if (cohortName) details.push({ label: "Cohort", value: cohortName });
  const activities = sections.flatMap(section => {
    const answers = entries(section.querySelectorAll("[data-response]"));
    const diagram = diagrams.has(section.id) ? readDiagram(diagrams.get(section.id)) : null;
    if (!answers.length && !diagram?.edited) return [];
    return [{ title: section.querySelector("h2").textContent.trim(), answers, diagram }];
  });
  if (!details.length && !activities.length) {
    status.textContent = "Add an answer, diagram edit, or participant details to download.";
    return null;
  }
  return { details, activities };
}

document.querySelector("#export").addEventListener("click", () => {
  closeDownloadMenu();
  const data = exportData();
  if (data) downloadExport(markdownExport(data), "md");
});
const pdfButton = document.querySelector("#export-pdf");
pdfButton.addEventListener("click", async () => {
  closeDownloadMenu();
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
