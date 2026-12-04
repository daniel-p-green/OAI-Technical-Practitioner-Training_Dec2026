async function cohortRequest(path, data, keepalive = false) {
  const options = data === undefined ? { signal: AbortSignal.timeout(12000) } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    keepalive,
    signal: keepalive ? undefined : AbortSignal.timeout(12000),
  };
  const response = await fetch(path, options);
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const error = new Error(detail.error || "Cohort progress is temporarily unavailable.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export function setupCohorts(sections, sectionStarted, refreshNotebook) {
  const id = document.querySelector('meta[name="workbook-cohort"]').content;
  const selector = document.querySelector("#workbook-cohort");
  const notice = document.querySelector("#cohort-status");
  const join = document.querySelector("#join-cohort");
  const name = document.querySelector("#participant-name");
  const facilitator = document.querySelector("#facilitator-link");
  const completion = sections.map(section => section.querySelector("[data-mark-finished]"));
  const endpoint = `/api/cohorts/${id}`;
  const sharingNotice = "Your facilitator can see your name and activity progress. Your answers stay in this browser.";
  let activeName = "";
  let joined = false;
  let finished = 0;
  let syncTimer;

  function option(value, label) {
    const existing = [...selector.options].find(item => item.value === value);
    if (existing) existing.textContent = label;
    else selector.add(new Option(label, value));
  }

  function applyMembership(cohort) {
    activeName = cohort.name;
    joined = cohort.joined;
    finished |= cohort.finished;
    option(id, activeName);
    selector.value = id;
    join.hidden = joined;
    notice.textContent = joined ? sharingNotice : `Join ${activeName} to share progress. ${sharingNotice}`;
    showCompletion();
  }

  function showCompletion() {
    for (const [index, button] of completion.entries()) {
      const done = Boolean(finished & (1 << index));
      button.hidden = !joined;
      button.disabled = done;
      button.textContent = done ? "Finished" : "Mark finished";
    }
    refreshNotebook();
  }

  function startedMask() {
    return sections.reduce((mask, section, index) =>
      sectionStarted(section) ? mask | (1 << index) : mask, finished);
  }

  async function sendProgress(marked = finished, keepalive = false) {
    if (!joined) return;
    const result = await cohortRequest(`${endpoint}/progress`, { started: startedMask() | marked, finished: marked }, keepalive);
    if ((finished | result.finished) !== finished) {
      finished |= result.finished;
      showCompletion();
    }
    notice.textContent = sharingNotice;
  }

  function scheduleProgress(delay = 750) {
    if (!joined) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      syncTimer = undefined;
      try {
        await sendProgress();
      } catch (error) {
        notice.textContent = `${error.message} Your draft is still saved here.`;
        if (!error.status || error.status >= 500) scheduleProgress(8000);
      }
    }, delay);
  }

  selector.addEventListener("change", () => {
    location.assign(selector.value ? `/?cohort=${encodeURIComponent(selector.value)}` : "/");
  });
  join.addEventListener("click", async () => {
    const displayName = name.value.trim();
    if (!displayName || displayName.length > 80) {
      notice.textContent = "Enter a name of 1 to 80 characters to join your cohort.";
      name.focus();
      return;
    }
    join.disabled = true;
    try {
      applyMembership(await cohortRequest(`${endpoint}/join`, { name: displayName }));
      scheduleProgress();
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      join.disabled = false;
    }
  });

  for (const [index, button] of completion.entries()) {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await sendProgress(finished | (1 << index));
      } catch (error) {
        notice.textContent = error.message;
        button.disabled = false;
      }
    });
  }

  window.addEventListener("pagehide", () => {
    if (syncTimer === undefined) return;
    clearTimeout(syncTimer);
    syncTimer = undefined;
    sendProgress(finished, true).catch(() => {});
  });

  if (id) {
    option(id, "Loading cohort…");
    selector.value = id;
    cohortRequest(endpoint).then(applyMembership).then(() => {
      if (startedMask()) scheduleProgress();
    }).catch(error => {
      option(id, "Cohort unavailable");
      notice.textContent = `${error.message} You can switch to the independent notebook.`;
    });
  }
  cohortRequest("/api/cohorts").then(({ cohorts, facilitator: permitted }) => {
    for (const item of cohorts) option(item.id, item.name);
    facilitator.hidden = !permitted;
  }).catch(() => {});

  return {
    scheduleProgress,
    cohortName: () => activeName,
    isFinished: index => Boolean(finished & (1 << index)),
  };
}
