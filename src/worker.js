// Misfire Customs — website Worker.
// Serves the static site from public/ and handles one API route:
//   POST /api/paring  → emails the contact-form request to the garage.
// The recipient address is a Cloudflare secret (MAIL_TO), not stored in this public repo.

const FROM = { email: "veebileht@misfire.ee", name: "Misfire veebileht" };
const LIMITS = { name: 100, phone: 40, email: 120, car: 120, plate: 20, message: 3000 };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function clean(value, max) {
  return String(value ?? "").replace(/\r/g, "").trim().slice(0, max);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function handleInquiry(request, env) {
  if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);
  if (!env.MAIL_TO) return json({ ok: false, error: "not_configured" }, 503);

  let data;
  try { data = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  // Honeypot: real visitors never see or fill this field; bots often do.
  if (clean(data.website, 200)) return json({ ok: true });

  const name = clean(data.name, LIMITS.name);
  const phone = clean(data.phone, LIMITS.phone);
  const email = clean(data.email, LIMITS.email);
  const car = clean(data.car, LIMITS.car);
  const plate = clean(data.plate, LIMITS.plate).toUpperCase();
  const message = clean(data.message, LIMITS.message);

  if (!name || phone.replace(/\D/g, "").length < 7 || !message) {
    return json({ ok: false, error: "validation" }, 400);
  }
  const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;

  const lang = clean(data.lang, 5) === "en" ? "inglise (vasta inglise keeles)" : "";
  const rows = [["Nimi", name], ["Telefon", phone], ["E-post", email || "—"], ["Auto", car || "—"], ["Reg. nr", plate || "—"]];
  if (lang) rows.push(["Keel", lang]);
  const text =
    "Uus päring kodulehelt www.misfire.ee\n\n" +
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\nSõnum:\n${message}\n`;
  const html =
    `<p>Uus päring kodulehelt <a href="https://www.misfire.ee">www.misfire.ee</a></p>` +
    `<table cellpadding="4" style="border-collapse:collapse">` +
    rows.map(([k, v]) => `<tr><td><b>${k}</b></td><td>${escapeHtml(v)}</td></tr>`).join("") +
    `</table><p><b>Sõnum:</b><br>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`;

  try {
    await env.EMAIL.send({
      from: FROM,
      to: env.MAIL_TO,
      subject: `Uus päring: ${name}${car ? " – " + car : ""}${plate ? " (" + plate + ")" : ""}`,
      text,
      html,
      ...(replyTo ? { replyTo } : {}),
    });
  } catch (e) {
    console.error("send failed", e && e.code, e && e.message);
    return json({ ok: false, error: "send_failed" }, 502);
  }
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // One address for Google: misfire.ee/... -> https://www.misfire.ee/...
    if (url.hostname === "misfire.ee") {
      url.hostname = "www.misfire.ee";
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === "/api/paring") return handleInquiry(request, env);
    // .txt files (llms.txt, robots.txt) come from public/ as "text/plain" with no charset,
    // so some AI tools would misread € and õ. Say UTF-8 explicitly.
    if (url.pathname.endsWith(".txt")) {
      const res = await env.ASSETS.fetch(request);
      if (!res.ok) return res;
      const out = new Response(res.body, res);
      out.headers.set("Content-Type", "text/plain; charset=utf-8");
      return out;
    }
    return env.ASSETS.fetch(request);
  },
};
