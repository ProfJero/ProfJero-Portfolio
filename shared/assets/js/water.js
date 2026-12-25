// The water ripple on photo heroes, shared by the portfolio and ProfJero Hub.
//
// The photo is plain CSS and shows at once. The effect is only a layer on top of it: it
// starts when the loaded page is idle, and "reduce motion", weak or slow devices keep the still photo.
const still = matchMedia("(prefers-reduced-motion: reduce)");
const SLOW = "pj_water_slow";
const slowBefore = () => { try { return sessionStorage.getItem(SLOW) === "1"; } catch { return false; } };
// Little memory, or no real graphics chip (the browser would have to draw the water on the CPU).
const softwareOnly = () => {
  const gl = document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true });
  if (!gl) return true;
  // Some browsers ignore that flag, so check the driver's name as well.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
};
const weakDevice = () => (navigator.deviceMemory || 8) <= 2 || slowBefore() || softwareOnly();
const pageIdle = async () => {
  if (document.readyState !== "complete") await new Promise(r => addEventListener("load", r, { once: true }));
  await new Promise(r => "requestIdleCallback" in window ? requestIdleCallback(r, { timeout: 5000 }) : setTimeout(r, 1500));
};

/** `enabled()` says whether the site and visitor settings allow the effect. */
export function createWater(el, enabled) {
  let ripples = null, starting = false;
  const wanted = () => el && enabled() && !still.matches;
  async function update() {
    if (!wanted()) { ripples?.destroy(); ripples = null; return; }
    if (ripples || starting) return;
    starting = true;
    try {
      await pageIdle();
      if (wanted() && !weakDevice()) {
        const { Ripples, ripplesSupported } = await import("./ripples.js");
        // Desktop draws half the pixels each way. Phones: a quarter of the screen's resolution,
        // 30 fps and a 96-cell grid; half the cells at half the frames keeps the waves moving
        // at the same speed as the original 192 cells at 60 fps.
        const lite = matchMedia("(max-width: 700px), (pointer: coarse)").matches;
        if (ripplesSupported()) ripples = new Ripples(el, {
          overlay: true, perturbance: 0.035,
          ...(lite ? { pixelRatio: Math.min(devicePixelRatio, 3) / 4, fps: 30, resolution: 96, damping: 0.99, dropRadius: 16 } : { pixelRatio: Math.min(devicePixelRatio, 1.5) / 2, fps: 60, resolution: 320, dropRadius: 22 }),
          onSlow: () => { try { sessionStorage.setItem(SLOW, "1"); } catch { } ripples?.destroy(); ripples = null; }
        });
      }
    } catch (e) { console.warn("Water effect unavailable:", e.message); }
    starting = false;
  }
  still.addEventListener?.("change", update);
  return { update, setImage: url => ripples?.setImage(url) };
}
