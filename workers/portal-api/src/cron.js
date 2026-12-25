// Pages has no timer of its own, so this tiny Worker asks the Hub to run its morning job.
// It holds no keys. The job itself refuses to run twice in the same hour.
export default { async scheduled() { const r = await fetch("https://profjerohub.pages.dev/api/portal/daily", { method: "POST" }); console.log(r.status, await r.text()); } };
