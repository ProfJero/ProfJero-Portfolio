// Emails to the admin and to clients through Gmail (smtp.gmail.com:465 with an app password), the same way
// ProfJero Connect sends its mail. smtpSend works on plain Web streams, so tests use a fake server.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = s => { let bin = ""; for (const b of enc.encode(s)) bin += String.fromCharCode(b); return btoa(bin); };
const ascii = s => /^[\x20-\x7e]*$/.test(s);
const ADDRESS = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const lines76 = s => b64(s).replace(/.{76}/g, "$&\r\n");
const html = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function buildMessage({ user, fromName, to, subject, text, rows = [], button, links = [], foot = "" }, now = new Date(), id = crypto.randomUUID()) {
  const mark = `pj-${id}`, clean = String(subject).replace(/[\r\n]+/g, " ");
  const part = (type, body) => `--${mark}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines76(body)}\r\n`;
  const paras = (t, style = "") => t ? t.split(/\n{2,}/).map(p => `<p${style}>${html(p).replace(/\n/g, "<br>").replace(/https:\/\/[^\s<]+/g, u => `<a href="${u}">${u}</a>`)}</p>`).join("") : "";
  const table = rows.length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:18px 0">${rows.map(([k, v]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid #e3e8f1;color:#4b5568;vertical-align:top">${html(k)}</td><td style="padding:9px 0;border-bottom:1px solid #e3e8f1;text-align:right;font-weight:bold;word-break:break-word">${html(v)}</td></tr>`).join("")}</table>` : "";
  const page = `<div style="font:16px/1.6 Arial,sans-serif;color:#0b1220;max-width:560px">${button ? `<p style="font-size:20px;font-weight:bold;color:#0a3fa8;margin:0 0 18px">${html(fromName)}</p>` : ""}${paras(text)}${table}${button ? `<p style="margin:24px 0"><a href="${html(button.url)}" style="background:#0a60ee;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px;display:inline-block">${html(button.label)}</a></p>` : ""}${links.map(l => `<p style="margin:0 0 14px"><a href="${html(l.url)}" style="color:#0a50c8;font-weight:bold">${html(l.label)}</a></p>`).join("")}${paras(foot, ' style="font-size:14px;color:#4b5568"')}</div>`;
  const words = [text, rows.map(([k, v]) => `${k}: ${v}`).join("\n"), button && `${button.label}: ${button.url}`, ...links.map(l => `${l.label}: ${l.url}`), foot].filter(Boolean).join("\n\n");
  return [`Date: ${now.toUTCString().replace(/GMT$/, "+0000")}`, `From: "${fromName}" <${user}>`, `To: ${to}`, `Subject: ${ascii(clean) ? clean : `=?UTF-8?B?${b64(clean)}?=`}`, `Message-ID: <${id}@${user.split("@")[1]}>`, "MIME-Version: 1.0", "Auto-Submitted: auto-generated", `Content-Type: multipart/alternative; boundary="${mark}"`, "", part("text/plain", words) + part("text/html", page) + `--${mark}--`].join("\r\n");
}

export async function smtpSend(socket, m) {
  for (const a of [m.user, m.to]) if (!ADDRESS.test(a)) throw new Error("Invalid email address");
  const reader = socket.readable.getReader(), writer = socket.writable.getWriter();
  let buffer = "";
  const expect = async (ok, step) => {
    for (;;) {
      const nl = buffer.indexOf("\r\n");
      if (nl >= 0) {
        const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 2);
        if (!/^\d{3}(?: |$)/.test(line)) continue;                     // "250-…" continues
        if (!ok.includes(line.slice(0, 3))) throw new Error(`${step} refused: ${line.slice(0, 160)}`);
        return;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error(`${step}: the mail server closed the connection`);
      buffer += dec.decode(value, { stream: true });
    }
  };
  const say = line => writer.write(enc.encode(`${line}\r\n`));
  try {
    await expect(["220"], "Greeting");
    await say("EHLO profjerohub"); await expect(["250"], "Hello");
    await say(`AUTH PLAIN ${b64(`\u0000${m.user}\u0000${m.pass}`)}`); await expect(["235"], "Sign-in");
    await say(`MAIL FROM:<${m.user}>`); await expect(["250"], "Sender");
    await say(`RCPT TO:<${m.to}>`); await expect(["250", "251"], "Recipient");
    await say("DATA"); await expect(["354"], "Data");
    await say(`${buildMessage(m).replace(/\r\n\./g, "\r\n..")}\r\n.`); await expect(["250"], "Message");
    await say("QUIT").catch(() => { });
  } finally { reader.releaseLock(); writer.releaseLock(); }
}

export const mailOn = env => !!(env.GMAIL_USER && env.GMAIL_APP_PASSWORD);
export const emailAdmin = (env, m) => sendEmail(env, { ...m, to: env.ADMIN_EMAIL || m.to });

/** "sent", or "off" when no Gmail account is set up. Throws when Gmail refuses. */
export async function sendEmail(env, message) {
  if (!mailOn(env)) return "off";
  const m = { ...message, user: env.GMAIL_USER.trim(), pass: env.GMAIL_APP_PASSWORD.replace(/\s+/g, ""), fromName: "ProfJero Hub", to: String(message.to || "").trim() };
  if (env.MAIL) { await env.MAIL(m); return "sent"; }
  const { connect } = await import("cloudflare:sockets");
  const socket = connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on", allowHalfOpen: false });
  try {
    await Promise.race([(async () => { await socket.opened; await smtpSend(socket, m); })(), new Promise((_, no) => setTimeout(() => no(new Error("Gmail did not answer within 20 seconds")), 20_000))]);
  } finally { await socket.close().catch(() => { }); }
  return "sent";
}
