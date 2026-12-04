const cohortIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const cohortBodyLimit = 1024;

function cohortJSON(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...sharedHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function cohortError(status, error) {
  return cohortJSON({ error }, status);
}

async function readCohortBody(request, url) {
  if (request.headers.get("Origin") !== url.origin) {
    return cohortError(403, "This request must come from the notebook.");
  }
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return cohortError(415, "Send a JSON request.");
  }
  if (Number(request.headers.get("Content-Length")) > cohortBodyLimit) {
    return cohortError(413, "The request is too large.");
  }
  if (!request.body) return cohortError(400, "A JSON request object is required.");

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let content = "";
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cohortBodyLimit) {
        await reader.cancel().catch(() => {});
        return cohortError(413, "The request is too large.");
      }
      content += decoder.decode(value, { stream: true });
    }
    const body = JSON.parse(content + decoder.decode());
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // A malformed stream or JSON body must never reach the database.
  } finally {
    reader.releaseLock();
  }
  return cohortError(400, "A valid JSON request object is required.");
}

function cohortFields(body, required, optional = []) {
  return required.every(key => Object.hasOwn(body, key)) &&
    Object.keys(body).every(key => required.includes(key) || optional.includes(key));
}

function cohortName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

function normalizeCohortEmail(email) {
  return email.trim().toLowerCase();
}

async function canFacilitate(env, email, owner) {
  if (!env?.DB || !email) return false;
  if (owner) return true;
  const assigned = await env.DB.prepare(
    "SELECT 1 AS assigned FROM cohorts WHERE facilitator_email = ? LIMIT 1"
  ).bind(normalizeCohortEmail(email)).first();
  return Boolean(assigned);
}

async function cohortMembership(db, cohortId, storageId) {
  const row = await db.prepare(
    `SELECT cohorts.id, cohorts.name, members.participant_key IS NOT NULL AS joined,
            COALESCE(members.finished, 0) AS finished
     FROM cohorts
     LEFT JOIN cohort_members AS members
       ON members.cohort_id = cohorts.id AND members.participant_key = ?
     WHERE cohorts.id = ?`
  ).bind(storageId, cohortId).first();
  return row && { id: row.id, name: row.name, joined: Boolean(row.joined), finished: row.finished };
}

async function workbookCohortAPI(request, url, env, actor, cohortId, action) {
  const { storageId, accountEmail, owner } = actor;
  const db = env.DB;
  if (request.method === "GET" && !action) {
    if (!cohortId) {
      const [memberships, facilitator] = await Promise.all([
        db.prepare(
          `SELECT cohorts.id, cohorts.name FROM cohort_members AS members
           JOIN cohorts ON cohorts.id = members.cohort_id
           WHERE members.participant_key = ?
           ORDER BY cohorts.name COLLATE NOCASE, cohorts.id`
        ).bind(storageId).all(),
        canFacilitate(env, accountEmail, owner),
      ]);
      return cohortJSON({ cohorts: memberships.results, facilitator });
    }
    const cohort = await cohortMembership(db, cohortId, storageId);
    return cohort ? cohortJSON(cohort) : cohortError(404, "This cohort link could not be found.");
  }

  if (request.method !== "POST" || !cohortId || !["join", "progress"].includes(action)) {
    return cohortError(404, "Cohort route not found.");
  }

  const body = await readCohortBody(request, url);
  if (body instanceof Response) return body;

  if (action === "join") {
    const name = cohortFields(body, ["name"]) && cohortName(body.name);
    if (!name) return cohortError(400, "Enter a display name of up to 80 characters.");
    await db.prepare(
      `INSERT INTO cohort_members (cohort_id, participant_key, name, updated_at)
       SELECT id, ?, ?, ? FROM cohorts WHERE id = ?
       ON CONFLICT (cohort_id, participant_key) DO UPDATE
       SET name = excluded.name, updated_at = MAX(cohort_members.updated_at, excluded.updated_at)
       WHERE cohort_members.name <> excluded.name`
    ).bind(storageId, name, new Date().toISOString(), cohortId).run();
    const membership = await cohortMembership(db, cohortId, storageId);
    return membership ? cohortJSON(membership) : cohortError(404, "This cohort link could not be found.");
  }

  const maxMask = 2 ** activityTitles.length - 1;
  const validMask = mask => Number.isInteger(mask) && mask >= 0 && mask <= maxMask;
  if (!cohortFields(body, ["started", "finished"]) || !validMask(body.started) || !validMask(body.finished)) {
    return cohortError(400, "Only valid activity progress can be submitted.");
  }
  const progress = await db.prepare(
    `UPDATE cohort_members SET started = started | ?1 | ?2, finished = finished | ?2,
                               updated_at = MAX(updated_at, ?3)
     WHERE cohort_id = ?4 AND participant_key = ?5 RETURNING finished`
  ).bind(body.started, body.finished, new Date().toISOString(), cohortId, storageId).first();
  return progress ? cohortJSON(progress) : cohortError(403, "Join the cohort before sharing progress.");
}

async function facilitatorCohortAPI(request, url, db, actor, cohortId) {
  const { accountEmail, owner } = actor;
  const email = normalizeCohortEmail(accountEmail);
  if (request.method === "POST" && !cohortId) {
    if (!owner) return cohortError(403, "Only the notebook owner can create a cohort.");
    const body = await readCohortBody(request, url);
    if (body instanceof Response) return body;
    const name = cohortFields(body, ["name"], ["facilitatorEmail", "requestId"]) && cohortName(body.name);
    if (!name) return cohortError(400, "Enter a cohort name of up to 80 characters.");
    const facilitatorEmail = Object.hasOwn(body, "facilitatorEmail") ? body.facilitatorEmail : "";
    if (typeof facilitatorEmail !== "string") return cohortError(400, "Enter a valid facilitator email.");
    const facilitator = normalizeCohortEmail(facilitatorEmail);
    if (facilitator && (facilitator.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(facilitator))) {
      return cohortError(400, "Enter a valid facilitator email.");
    }
    const id = body.requestId ?? crypto.randomUUID();
    if (typeof id !== "string" || !cohortIdPattern.test(id)) return cohortError(400, "Invalid request ID.");
    const created = await db.prepare(
      "INSERT INTO cohorts (id, name, facilitator_email) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING id"
    ).bind(id, name, facilitator || null).first();
    if (!created) {
      const previous = await db.prepare("SELECT name, facilitator_email FROM cohorts WHERE id = ?").bind(id).first();
      if (!previous || previous.name !== name || previous.facilitator_email !== (facilitator || null)) {
        return cohortError(409, "That request ID was already used. Reload and try again.");
      }
    }
    return cohortJSON({ id, name }, 201);
  }

  if (request.method !== "GET") return cohortError(404, "Facilitator route not found.");
  if (cohortId) {
    const allowed = await db.prepare(
      "SELECT id FROM cohorts WHERE id = ? AND (? = 1 OR facilitator_email = ?)"
    ).bind(cohortId, Number(owner), email).first();
    if (!allowed) return cohortError(403, "Facilitator access is required for this cohort.");
    const { results: participants } = await db.prepare(
      `SELECT name, started, finished, updated_at AS updatedAt FROM cohort_members
       WHERE cohort_id = ? ORDER BY name COLLATE NOCASE, participant_key`
    ).bind(cohortId).all();
    return cohortJSON({ participants });
  }

  const { results: cohorts } = await db.prepare(
    "SELECT id, name FROM cohorts WHERE ? = 1 OR facilitator_email = ? ORDER BY name COLLATE NOCASE, id"
  ).bind(Number(owner), email).all();
  if (!owner && !cohorts.length) return cohortError(403, "Facilitator access is required.");
  return cohortJSON({ owner, cohorts, activities: activityTitles });
}

async function cohortAPI(request, env, actor) {
  const url = new URL(request.url);
  const route = /^\/api\/(cohorts|facilitator)(?:\/([^/]+)(?:\/([^/]+))?)?$/.exec(url.pathname);
  if (!route) return cohortError(404, "Cohort route not found.");
  if (!env?.DB) return cohortError(503, "Cohort services are temporarily unavailable.");
  const [, resource, cohortId, action] = route;
  if (cohortId && !cohortIdPattern.test(cohortId)) return cohortError(404, "This cohort link could not be found.");

  try {
    if (resource === "cohorts") return await workbookCohortAPI(request, url, env, actor, cohortId, action);
    if (!action) return await facilitatorCohortAPI(request, url, env.DB, actor, cohortId);
    return cohortError(404, "Facilitator route not found.");
  } catch (error) {
    console.error("Cohort service request failed", error?.name ?? "Error");
    return cohortError(503, "Cohort services are temporarily unavailable.");
  }
}
