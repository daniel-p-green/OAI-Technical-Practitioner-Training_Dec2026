import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/server/index.js";

const routes = ["/workbook.css", "/workbook.js", "/workbook-export.js", "/pdf-engine.js", "/openai-wordmark.svg"];
const visitor = {
  "oai-authenticated-user-id": "test-visitor-one",
  "oai-authenticated-user-email": "one@example.test",
};
const request = (path, headers = {}, method = "GET") =>
  worker.fetch(new Request(new URL(path, "https://workbook.example.test"), { headers, method }));

test("signed-out visitors get the ChatGPT sign-in page and no notebook assets", async () => {
  const home = await request("/");
  assert.equal(home.status, 200);
  assert.match(home.headers.get("cache-control"), /no-store/);
  const body = await home.text();
  assert.match(body, /href="\/signin-with-chatgpt\?return_to=%2F" target="_top"/);
  assert.doesNotMatch(body, /id="notebook"/);
  for (const route of routes) {
    assert.equal((await request(route)).status, 401, route);
  }
  const head = await request("/workbook.js", {}, "HEAD");
  assert.equal(head.status, 401);
  assert.equal(await head.text(), "");
});

test("signed-in visitors outside any workspace can open a browser-local notebook", async () => {
  const pageFor = async identity => {
    const home = await request("/", identity);
    assert.equal(home.status, 200);
    return home.text();
  };
  const first = await pageFor(visitor);
  assert.match(first, /id="notebook"/);
  assert.match(first, /href="\/signout-with-chatgpt\?return_to=%2F" target="_top"/);
  assert.ok(!first.includes(visitor["oai-authenticated-user-email"]));
  assert.ok(!first.includes(visitor["oai-authenticated-user-id"]));
  const storageId = page => page.match(/name="workbook-storage" content="([a-f0-9]{64})"/)?.[1];
  assert.ok(storageId(first));
  assert.equal(storageId(await pageFor(visitor)), storageId(first));
  const second = await pageFor({ ...visitor, "oai-authenticated-user-id": "test-visitor-two" });
  assert.ok(storageId(second));
  assert.notEqual(storageId(second), storageId(first));
  for (const route of routes) {
    assert.equal((await request(route, visitor)).status, 200, route);
  }
});
