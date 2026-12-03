const requireChatGPTSignIn = false;
const loginPath = "/signin-with-chatgpt?return_to=%2F";
const sharedHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
const htmlHeaders = {
  ...sharedHeaders,
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src https://cdn.openai.com; script-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'",
};
const signIn = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenAI Technical Practitioner Workbook</title>
<style>body{margin:0;color:#0d0d0d;font:1rem/1.5 system-ui,sans-serif}header{border-top:5px solid #ff7619;padding:1.3rem max(6vw,1.25rem);border-bottom:1px solid #dedee2;font-weight:600}main{width:min(46rem,88vw);margin:10vh auto}h1{font-size:clamp(2.75rem,7vw,5.5rem);letter-spacing:-.06em;line-height:1;font-weight:500;margin:0 0 1.3rem}p{color:#3f3f43}a{display:inline-block;margin-top:1rem;padding:.7rem 1.15rem;border-radius:999px;color:white;background:#0d0d0d;text-decoration:none}a:focus-visible{outline:2px solid #126280;outline-offset:4px}</style>
<header>Technical Practitioner Workshop</header><main><h1>Activity workbook</h1><p>Sign in with ChatGPT to open the workshop notebook.</p><a href="${loginPath}" target="_top">Sign in with ChatGPT</a></main></html>`;

async function accountStorageId(accountId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accountId));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, {status: 405, headers: {...sharedHeaders, Allow: "GET, HEAD"}});
    }

    const accountId = request.headers.get("oai-authenticated-user-id");
    const accountEmail = request.headers.get("oai-authenticated-user-email");
    const reply = (body, headers, status = 200) =>
      new Response(request.method === "HEAD" ? null : body, {status, headers});

    if (requireChatGPTSignIn && (!accountId || !accountEmail)) {
      return pathname === "/"
        ? reply(signIn, htmlHeaders)
        : reply("Sign in required", sharedHeaders, 401);
    }

    if (pathname === "/workbook.css") {
      return reply(css, {...sharedHeaders, "Content-Type": "text/css; charset=utf-8"});
    }
    if (pathname === "/workbook.js") {
      return reply(script, {...sharedHeaders, "Content-Type": "text/javascript; charset=utf-8"});
    }
    if (pathname === "/workbook-export.js") {
      return reply(exportScript, {...sharedHeaders, "Content-Type": "text/javascript; charset=utf-8"});
    }
    if (pathname === "/pdf-engine.js") {
      return reply(pdfEngine, {...sharedHeaders, "Content-Type": "text/javascript; charset=utf-8"});
    }
    if (pathname === "/openai-wordmark.svg") {
      return reply(wordmark, {...sharedHeaders, "Content-Type": "image/svg+xml"});
    }
    if (pathname !== "/") return reply("Not found", sharedHeaders, 404);

    const storageId = requireChatGPTSignIn ? await accountStorageId(accountId) : "development";
    const page = workbook
      .replace("__WORKBOOK_STORAGE_ID__", storageId)
      .replace("__WORKBOOK_SIGN_OUT__", requireChatGPTSignIn
        ? '<a class="signout" href="/signout-with-chatgpt?return_to=%2F" target="_top">Sign out</a>'
        : "");
    return reply(page, htmlHeaders);
  },
};
