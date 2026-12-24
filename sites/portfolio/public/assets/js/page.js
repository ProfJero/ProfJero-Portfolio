// Script for simple static pages (case studies): shared header, footer and live settings.
import { initCommon, applySettings } from "./ui.js";
import { loadSettings } from "./store.js";

initCommon();
loadSettings().then(applySettings);
