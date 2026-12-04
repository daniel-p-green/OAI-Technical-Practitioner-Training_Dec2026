const dashboardStatus = document.querySelector("#dashboard-status");
const retryDashboard = document.querySelector("#retry-dashboard");
const createCohort = document.querySelector("#create-cohort");
const cohortForm = document.querySelector("#cohort-form");
const createStatus = document.querySelector("#create-status");
const cohortPanel = document.querySelector("#cohort-panel");
const cohortSelect = document.querySelector("#cohort-select");
const joinLink = document.querySelector("#cohort-link");
const copyStatus = document.querySelector("#copy-status");
const activitySelect = document.querySelector("#activity-select");
const rosterStatus = document.querySelector("#roster-status");
const rosterSummary = document.querySelector("#roster-summary");
const rosterTable = document.querySelector("#roster-table");
const rosterEmpty = document.querySelector("#roster-empty");
const rosterRows = document.querySelector("#roster-rows");
const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

let activities = [];
let cohorts = [];
let currentCohort = "";
let roster = null;
let rosterRequest;
let pendingCohort;

function setStatus(element, message, isError = false) {
  if (element.textContent !== message) element.textContent = message;
  element.toggleAttribute("data-error", isError);
}

async function requestJson(path, options) {
  const response = await fetch(path, { cache: "no-store", ...options });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || "Couldn’t reach the dashboard. Try again.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function renderRoster() {
  rosterSummary.hidden = roster === null;
  rosterEmpty.hidden = roster === null || roster.length > 0;
  rosterTable.hidden = roster === null || roster.length === 0;
  if (roster === null) {
    rosterRows.replaceChildren();
    return;
  }

  const selectedActivity = activitySelect.value;
  const selectedMask = selectedActivity === "" ? 0 : 1 << Number(selectedActivity);
  let started = 0;
  let finished = 0;
  const rows = document.createDocumentFragment();
  for (const participant of roster) {
    const { name, started: startedMask, finished: finishedMask, updatedAt } = participant;
    const startedCount = activities.filter((_, index) => (startedMask | finishedMask) & (1 << index)).length;
    const finishedCount = activities.filter((_, index) => finishedMask & (1 << index)).length;
    const hasStarted = selectedMask ? Boolean((startedMask | finishedMask) & selectedMask) : startedCount > 0;
    const hasFinished = selectedMask ? Boolean(finishedMask & selectedMask) : finishedCount === activities.length;
    started += Number(hasStarted);
    finished += Number(hasFinished);

    const row = document.createElement("tr");
    const person = document.createElement("th");
    person.scope = "row";
    person.textContent = name;
    row.append(person);
    const progressCell = row.insertCell();
    progressCell.textContent = selectedMask
      ? hasFinished ? "Finished" : hasStarted ? "Started" : "Not started"
      : `${startedCount} started · ${finishedCount} finished`;
    const timeCell = row.insertCell();
    const date = new Date(updatedAt);
    if (Number.isFinite(date.valueOf())) {
      const time = document.createElement("time");
      time.dateTime = date.toISOString();
      time.textContent = timeFormat.format(date);
      timeCell.append(time);
    } else {
      timeCell.textContent = "Unavailable";
    }
    rows.append(row);
  }
  document.querySelector("#count-joined").textContent = roster.length;
  document.querySelector("#count-started-label").textContent = selectedMask ? "Started this activity" : "Started an activity";
  document.querySelector("#count-started").textContent = started;
  document.querySelector("#count-finished-label").textContent = selectedMask ? "Finished this activity" : "Finished all activities";
  document.querySelector("#count-finished").textContent = finished;
  rosterRows.replaceChildren(rows);
}

async function refreshRoster() {
  if (!currentCohort || rosterRequest || document.hidden) return;
  const request = new AbortController();
  rosterRequest = request;
  const timeout = setTimeout(() => request.abort(), 10000);
  try {
    const { participants } = await requestJson(`/api/facilitator/${encodeURIComponent(currentCohort)}`, { signal: request.signal });
    if (rosterRequest !== request) return;
    if (JSON.stringify(roster) !== JSON.stringify(participants)) {
      roster = participants;
      renderRoster();
    }
    setStatus(rosterStatus, "Live · updates every 5 seconds");
  } catch (error) {
    if (rosterRequest !== request) return;
    if (error.status === 401 || error.status === 403 || error.status === 404) {
      roster = null;
      renderRoster();
    }
    const message = error.name === "AbortError" ? "The progress request timed out. Try again." : error.message;
    setStatus(rosterStatus, roster === null ? message : "Live updates are paused. Showing the last loaded progress.", true);
  } finally {
    clearTimeout(timeout);
    if (rosterRequest === request) rosterRequest = undefined;
  }
}

function selectCohort(id) {
  rosterRequest?.abort();
  rosterRequest = undefined;
  roster = null;
  currentCohort = id;
  cohortSelect.value = id;
  renderRoster();
  setStatus(copyStatus, "");
  if (!id) return;
  const dashboardUrl = new URL(window.location.href);
  dashboardUrl.searchParams.set("cohort", id);
  history.replaceState(null, "", dashboardUrl);
  const url = new URL("/", window.location.origin);
  url.searchParams.set("cohort", id);
  joinLink.value = url;
  setStatus(rosterStatus, "Loading progress…");
  void refreshRoster();
}

function showCohorts(preferred) {
  cohortSelect.replaceChildren(...cohorts.map(({ id, name }) => new Option(name, id)));
  cohortPanel.hidden = cohorts.length === 0;
  selectCohort(cohorts.some(({ id }) => id === preferred) ? preferred : cohorts[0]?.id ?? "");
}

async function loadDashboard() {
  retryDashboard.hidden = true;
  setStatus(dashboardStatus, "Loading cohorts…");
  try {
    const dashboard = await requestJson("/api/facilitator", { signal: AbortSignal.timeout(10000) });
    activities = dashboard.activities;
    cohorts = dashboard.cohorts;
    activitySelect.replaceChildren(new Option("All activities", ""), ...activities.map((title, index) => new Option(title, index)));
    createCohort.hidden = !dashboard.owner;
    createCohort.open = dashboard.owner && cohorts.length === 0;
    showCohorts(new URLSearchParams(window.location.search).get("cohort"));
    setStatus(dashboardStatus, cohorts.length ? "" : dashboard.owner ? "Create a cohort to get a join link." : "No cohorts are assigned to your account.");
  } catch (error) {
    setStatus(dashboardStatus, error.message, true);
    retryDashboard.hidden = false;
  }
}

cohortForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(cohortForm);
  const name = data.get("name").trim();
  const facilitatorEmail = data.get("facilitatorEmail").trim();
  if (pendingCohort?.name !== name || pendingCohort.facilitatorEmail !== facilitatorEmail) {
    pendingCohort = { name, facilitatorEmail, requestId: crypto.randomUUID() };
  }
  const button = cohortForm.querySelector('[type="submit"]');
  button.disabled = true;
  setStatus(createStatus, "Creating cohort…");
  try {
    const cohort = await requestJson("/api/facilitator", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pendingCohort),
      signal: AbortSignal.timeout(15000),
    });
    cohorts = [cohort, ...cohorts.filter(({ id }) => id !== cohort.id)];
    pendingCohort = null;
    cohortForm.reset();
    createCohort.open = false;
    setStatus(createStatus, "");
    showCohorts(cohort.id);
    setStatus(dashboardStatus, "Cohort created. Share its participant join link.");
    cohortSelect.focus();
  } catch (error) {
    setStatus(createStatus, error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#copy-cohort-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(joinLink.value);
    setStatus(copyStatus, "Join link copied.");
  } catch {
    joinLink.focus();
    joinLink.select();
    setStatus(copyStatus, "Copy the selected link.");
  }
});
retryDashboard.addEventListener("click", loadDashboard);
cohortSelect.addEventListener("change", () => selectCohort(cohortSelect.value));
activitySelect.addEventListener("change", renderRoster);
document.querySelector("#refresh-roster").addEventListener("click", refreshRoster);
document.addEventListener("visibilitychange", refreshRoster);
setInterval(refreshRoster, 5000);
void loadDashboard();
