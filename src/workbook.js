const sections = [...document.querySelectorAll("[data-activity]")];
const links = [...document.querySelectorAll("#activities a")];
const fields = [...document.querySelectorAll("[data-response]")];
const progress = document.querySelector("#progress");
const status = document.querySelector("#save-status");
const storageKey = "tec01-v2:" + document.querySelector('meta[name="workbook-storage"]').content;

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
  for (const field of fields) {
    if (typeof saved?.[field.id] === "string") field.value = saved[field.id];
  }
} catch {
  status.textContent = "Saved answers could not be loaded on this browser.";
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
}

function save() {
  updateProgress();
  const answers = Object.fromEntries(fields.filter(field => field.value.trim()).map(field => [field.id, field.value]));
  try {
    localStorage.setItem(storageKey, JSON.stringify(answers));
    if (status.textContent !== "Answers saved in this browser.") status.textContent = "Answers saved in this browser.";
  } catch {
    status.textContent = "Browser storage is unavailable. Download your answers before leaving.";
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

window.addEventListener("hashchange", () => {
  showActivity().querySelector("h2").focus();
  document.querySelector("#notebook").scrollIntoView();
});
for (const field of fields) field.addEventListener("input", save);

document.querySelector("#export").addEventListener("click", () => {
  const lines = ["# OpenAI Technical Practitioner Workbook", ""];
  for (const section of sections) {
    const answers = [...section.querySelectorAll("[data-response]")].filter(field => field.value.trim());
    if (!answers.length) continue;
    lines.push("## " + section.querySelector("h2").textContent.trim(), "");
    let lastGroup = null;
    for (const field of answers) {
      if (field.dataset.group && field.dataset.group !== lastGroup) {
        lines.push("### " + field.dataset.group, "");
      }
      lastGroup = field.dataset.group;
      lines.push("**" + field.labels[0].textContent.trim() + "**", "", field.value.trim(), "");
    }
  }
  if (lines.length === 2) {
    status.textContent = "Add an answer before downloading your notebook.";
    return;
  }
  const url = URL.createObjectURL(new Blob([lines.join("\n")], {type: "text/markdown;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "technical-practitioner-answers.md";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
