import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/server/index.js";
import { cohortTestDatabase } from "./cohort-test-db.js";

const origin = "https://workbook.example.test";
const owner = "owner@example.test";
const facilitator = "facilitator@example.test";
const participant = "participant@example.test";
const otherParticipant = "other@example.test";

test("cohort links preserve sign-in and scope browser drafts to the cohort", async () => {
  const id = crypto.randomUUID();
  const path = `/?cohort=${id}`;
  const anonymous = await worker.fetch(new Request(origin + path));
  assert.match(await anonymous.text(), new RegExp(`/signin-with-chatgpt\\?return_to=%2F%3Fcohort%3D${id}`));
  const headers = { "oai-authenticated-user-id": "participant", "oai-authenticated-user-email": participant };
  const content = async url => (await worker.fetch(new Request(origin + url, { headers }))).text();
  const storagePattern = /name="workbook-storage" content="([^\"]+)"/;
  const independent = (await content("/")).match(storagePattern)[1];
  assert.equal((await content(path)).match(storagePattern)[1], `${independent}:${id}`);
  assert.match(await content(path), /<label for="workbook-cohort">Cohort/);
  assert.doesNotMatch(await content(path), /id="training-location"/);
});

test("the dashboard is cohort-scoped and receives only enrollment and progress", async t => {
  const DB = cohortTestDatabase();
  t.after(() => DB.close());
  const env = { DB, COHORT_OWNER_EMAIL: owner };
  const request = (path, email, data, from = origin) => {
    const headers = email ? { "oai-authenticated-user-id": email, "oai-authenticated-user-email": email } : {};
    if (data !== undefined) Object.assign(headers, { Origin: from, "Content-Type": "application/json" });
    return worker.fetch(new Request(origin + path, {
      method: data === undefined ? "GET" : "POST", headers, body: JSON.stringify(data),
    }), env);
  };
  const create = "/api/facilitator";
  const draft = { name: "Cohort A", facilitatorEmail: facilitator, requestId: crypto.randomUUID() };
  assert.equal((await request(create, null)).status, 401);
  assert.equal((await request(create, participant, draft)).status, 403);
  assert.equal((await request(create, owner, draft, "https://elsewhere.example.test")).status, 403);
  const first = await request(create, owner, draft);
  assert.equal(first.status, 201);
  const cohort = await first.json();
  const retry = await request(create, owner, draft);
  assert.equal(retry.status, 201);
  assert.deepEqual(await retry.json(), cohort);
  const { id: otherCohort } = await (await request(create, owner, { name: "Cohort B" })).json();
  assert.equal((await request("/facilitator", participant)).status, 403);
  const facilitatorPage = await request("/facilitator", facilitator);
  assert.equal(facilitatorPage.status, 200);
  assert.match(facilitatorPage.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  const dashboard = await (await request(create, facilitator)).json();
  assert.deepEqual(dashboard.cohorts, [cohort]);
  assert.equal(dashboard.activities.length, 10);
  assert.equal((await request(`${create}/${otherCohort}`, facilitator)).status, 403);

  const member = `/api/cohorts/${cohort.id}`;
  assert.equal((await (await request(member, participant)).json()).joined, false);
  assert.equal((await request(`${member}/progress`, participant, { started: 1, finished: 0 })).status, 403);
  const join = await request(`${member}/join`, participant, { name: "Sample participant" });
  assert.equal((await join.json()).joined, true);
  assert.equal((await request(`${member}/progress`, participant, { started: 1, finished: 0, answers: "never share" })).status, 400);
  assert.equal((await request(`${member}/progress`, otherParticipant, { started: 0, finished: 1 })).status, 403);
  assert.equal((await request(`${member}/progress`, participant, { started: 0, finished: 2 })).status, 200);
  assert.equal((await request(`${member}/progress`, participant, { started: 4, finished: 0 })).status, 200);
  assert.equal((await request(`${member}/join`, participant, { name: "Updated participant" })).status, 200);
  const roster = await (await request(`${create}/${cohort.id}`, facilitator)).json();
  assert.equal(roster.participants.length, 1);
  const { updatedAt, ...person } = roster.participants[0];
  assert.equal(new Date(updatedAt).toISOString(), updatedAt);
  assert.deepEqual(person, { name: "Updated participant", started: 6, finished: 2 });
});
