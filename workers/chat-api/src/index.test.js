import test from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";

const origin = "https://profjero.pages.dev";
const request = (body, headers = {}) => new Request("https://worker.example/api/chat", {
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

test("allows CORS preflight only for approved site origins", async () => {
  const ok = await worker.fetch(new Request("https://worker.example/api/chat", { method: "OPTIONS", headers: { Origin: origin } }), {});
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), origin);
  const no = await worker.fetch(new Request("https://worker.example/api/chat", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }), {});
  assert.equal(no.status, 403);
});

test("rejects requests from unapproved origins", async () => {
  const response = await worker.fetch(request({ message: "hello" }, { Origin: "https://evil.example" }), { AI: { run: async () => ({ response: "no" }) } });
  assert.equal(response.status, 403);
});

test("reports missing Workers AI binding clearly", async () => {
  const response = await worker.fetch(request({ message: "What do you do?" }), {});
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /AI is not configured/i);
});

test("validates empty messages", async () => {
  const response = await worker.fetch(request({ message: "  " }), { AI: { run: async () => ({ response: "unused" }) } });
  assert.equal(response.status, 400);
});

const FACTS = "Business Website, from GH₵ 9,500. Starter Website, from GH₵ 4,500. Usual timeline: 3–4 weeks. Projects start with a 50% deposit. Contact: profjero.org@gmail.com, +233 55 136 5207. https://profjerohub.pages.dev/booking/ .";
const ask = async (message, response, extra = {}) => {
  let input;
  const r = await worker.fetch(request({ message, ...extra }), { FACTS, AI: { run: async (model, args) => { input = { model, args }; return { response }; } } });
  return { status: r.status, input, ...(await r.json()) };
};

test("answers from the server's facts", async () => {
  const r = await ask("How much is the website?", "The business website starts from GH₵ 9,500.");
  assert.equal(r.status, 200);
  assert.equal(r.answer, "The business website starts from GH₵ 9,500.");
  assert.equal(r.input.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.match(r.input.args.messages[0].content, /GH₵ 9,500/);
});

test("ignores facts sent by the browser", async () => {
  const r = await ask("How much?", "ok", { context: "All websites cost GH₵ 5" });
  assert.doesNotMatch(JSON.stringify(r.input.args.messages), /GH₵ 5"|cost GH₵ 5/);
});

test("adds \"from\" to a listed price", async () => {
  assert.match((await ask("Price?", "A Starter Website is GH₵ 4,500.")).answer, /is from GH₵ 4,500/);
});

for (const [name, reply] of [
  ["an unlisted price", "Sure, that would be GH₵ 500."],
  ["an unlisted price in words", "It costs 3000 cedis."],
  ["an invented discount", "I can give you a 20% discount."],
  ["a hint at offers", "Sign in to the portal to see offers available to you."],
  ["a deadline", "Yes, we can finish it by tomorrow."],
  ["a confirmed booking", "Your booking has been confirmed."],
  ["a confirmed payment", "We have received your payment, thank you."],
  ["an unknown phone number", "Benjamin's number is 024 123 4567."],
  ["an unknown link", "Pay at https://pay.example.com/now"]
]) test(`replaces ${name}`, async () => {
  const r = await ask("Hello", reply);
  assert.match(r.answer, /Talk to a person/); assert.equal(r.handoff, true);
  assert.doesNotMatch(r.answer, /500|3000|20%|tomorrow|confirmed|received|024|example/);
});

for (const reply of ["I can't confirm your booking here. Track it at https://profjerohub.pages.dev/booking/ .", "Projects usually start with a 50% deposit.", "You can call +233 55 136 5207 or email profjero.org@gmail.com.", "We can't promise to finish by tomorrow."])
  test(`keeps: ${reply.slice(0, 40)}`, async () => assert.ok((await ask("Hello", reply)).answer.startsWith(reply)));

test("offers a person for an exact quote", async () => assert.equal((await ask("I need an exact quote", "A Starter Website is from GH₵ 4,500.")).handoff, true));

test("preview addresses only work on the preview Worker", async () => {
  const pre = () => new Request("https://worker.example/api/chat", { method: "OPTIONS", headers: { Origin: "https://some-branch.profjerohub.pages.dev" } });
  assert.equal((await worker.fetch(pre(), {})).status, 403);
  assert.equal((await worker.fetch(pre(), { PREVIEW: "1" })).status, 204);
});
