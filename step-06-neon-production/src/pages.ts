function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

export function renderLoginPage(queryString: string): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in — Stockroom MCP</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; margin:0; padding: 1rem; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 2rem; width: 100%; max-width: 400px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.4); }
    h1 { margin: 0 0 0.25rem; font-size: 1.35rem; }
    p { margin: 0 0 1.5rem; color: #94a3b8; font-size: 0.9rem; }
    label { display: block; font-size: 0.85rem; margin-bottom: 0.35rem; color: #cbd5e1; }
    input { width: 100%; box-sizing: border-box; padding: 0.65rem 0.75rem; margin-bottom: 1rem; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #f8fafc; font-size: 0.95rem; }
    button { width: 100%; padding: 0.7rem; border: none; border-radius: 8px; background: #3b82f6; color: white; font-weight: 600; font-size: 0.95rem; cursor: pointer; }
    button:hover { background: #2563eb; }
    .toggle { margin-top: 1rem; text-align: center; font-size: 0.85rem; color: #94a3b8; }
    .toggle a { color: #60a5fa; cursor: pointer; text-decoration: underline; }
    .err { color: #fca5a5; background: #450a0a; border: 1px solid #7f1d1d; padding: 0.6rem; border-radius: 8px; font-size: 0.85rem; margin-bottom: 1rem; display:none; }
  </style>
</head>
<body>
  <div class="card">
    <h1 id="title">Sign in to Stockroom</h1>
    <p id="subtitle">Authorize your MCP client to access your account notes.</p>
    <div id="err" class="err"></div>
    <form id="auth-form">
      <div id="name-wrap" style="display:none;">
        <label for="name">Full name</label>
        <input id="name" name="name" type="text" placeholder="Asma Yaseen" />
      </div>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" required placeholder="you@company.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" required minlength="8" placeholder="At least 8 characters" />
      <button type="submit" id="submit-btn">Sign in</button>
    </form>
    <div class="toggle">
      <span id="toggle-text">Need an account?</span>
      <a id="toggle-link">Create one</a>
    </div>
  </div>
  <script>
    const rawQuery = ${JSON.stringify(queryString)};
    const oauthQuery = rawQuery.replace(/^\\?/, "");
    let mode = "signin";
    const form = document.getElementById("auth-form");
    const errBox = document.getElementById("err");
    const nameWrap = document.getElementById("name-wrap");
    const title = document.getElementById("title");
    const submitBtn = document.getElementById("submit-btn");
    const toggleText = document.getElementById("toggle-text");
    const toggleLink = document.getElementById("toggle-link");

    toggleLink.addEventListener("click", () => {
      mode = mode === "signin" ? "signup" : "signin";
      nameWrap.style.display = mode === "signup" ? "block" : "none";
      title.textContent = mode === "signup" ? "Create Stockroom Account" : "Sign in to Stockroom";
      submitBtn.textContent = mode === "signup" ? "Create account & continue" : "Sign in";
      toggleText.textContent = mode === "signup" ? "Already have an account?" : "Need an account?";
      toggleLink.textContent = mode === "signup" ? "Sign in" : "Create one";
      errBox.style.display = "none";
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errBox.style.display = "none";
      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;
      const name = document.getElementById("name").value.trim() || email.split("@")[0];
      const endpoint = mode === "signup" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
      const payload = mode === "signup" ? { email, password, name } : { email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errBox.textContent = data.message || data.error || "Authentication failed.";
        errBox.style.display = "block";
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (oauthQuery) {
        const contRes = await fetch("/api/auth/oauth2/continue", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            postLogin: true,
            created: mode === "signup",
            oauth_query: oauthQuery,
          }),
        });
        const contData = await contRes.json().catch(() => ({}));
        if (contData.url) {
          window.location.href = contData.url;
          return;
        }
        window.location.href = "/api/auth/oauth2/authorize?" + oauthQuery;
      } else {
        window.location.href = "/";
      }
    });
  </script>
</body>
</html>`;
	return new Response(html, {
		status: 200,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"x-frame-options": "DENY",
		},
	});
}

export function renderConsentPage(searchParams: URLSearchParams): Response {
	const clientId = escapeHtml(searchParams.get("client_id") || "MCP Client");
	const scopes = escapeHtml(searchParams.get("scope") || "openid profile email");
	const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize Client — Stockroom MCP</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; margin:0; padding: 1rem; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 2rem; width: 100%; max-width: 420px; }
    h1 { margin: 0 0 0.5rem; font-size: 1.3rem; }
    p { color: #94a3b8; font-size: 0.9rem; line-height: 1.5; }
    code { background: #0f172a; padding: 0.15rem 0.4rem; border-radius: 4px; color: #38bdf8; word-break: break-all; }
    .actions { display: flex; gap: 0.75rem; margin-top: 1.5rem; }
    button { flex: 1; padding: 0.7rem; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .approve { background: #22c55e; color: #052e16; }
    .deny { background: #334155; color: #f8fafc; }
    .err { color: #fca5a5; margin-top: 1rem; font-size: 0.85rem; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Authorize MCP Access</h1>
    <p>Client <code>${clientId}</code> is requesting access to your Stockroom workspace with scopes: <code>${scopes}</code>.</p>
    <div class="actions">
      <button class="deny" id="deny-btn">Deny</button>
      <button class="approve" id="approve-btn">Approve</button>
    </div>
    <div id="err" class="err"></div>
  </div>
  <script>
    const oauthQuery = window.location.search.replace(/^\\?/, "");
    const errBox = document.getElementById("err");

    async function submitConsent(accept) {
      errBox.style.display = "none";
      const res = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accept,
          oauth_query: oauthQuery,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (!res.ok) {
        errBox.textContent = data.error_description || data.message || data.error || "Consent submission failed.";
        errBox.style.display = "block";
      }
    }

    document.getElementById("approve-btn").addEventListener("click", () => submitConsent(true));
    document.getElementById("deny-btn").addEventListener("click", () => submitConsent(false));
  </script>
</body>
</html>`;
	return new Response(html, {
		status: 200,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"x-frame-options": "DENY",
		},
	});
}
