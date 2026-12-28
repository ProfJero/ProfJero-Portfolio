// Pages has no timer of its own, so this tiny Worker calls the Hub. It holds no keys.
//   every 15 minutes: push notifications held overnight, missed events and Finance reminders
//   on the hour, 9:00 to 12:00: the morning job, which refuses to run twice in the same hour
const call = async job => { const r = await fetch(`https://profjerohub.pages.dev/api/portal/${job}`, { method: "POST" }); console.log(job, r.status, await r.text()); };
export default {
  async scheduled(event) {
    const t = new Date(event.scheduledTime), jobs = ["tick"];
    if (t.getUTCMinutes() < 15 && t.getUTCHours() >= 9 && t.getUTCHours() <= 12) jobs.unshift("daily");
    for (const job of jobs) await call(job).catch(e => console.error(job, e.message));
  }
};
