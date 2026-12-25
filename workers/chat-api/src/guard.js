// Last check on every reply. The instructions ask the assistant to behave; this makes sure
// that a wrong price, promise or contact detail never reaches a visitor.
export const FALLBACK = "I can't answer that one reliably, and I don't want to give you wrong information. Tap **Talk to a person** and the team will reply here.";

const amounts = t => [...String(t).matchAll(/(?:GH\s?[₵¢C]|GHS|₵|\$|£|€|₦|USD)\s*([\d][\d,]*(?:\.\d+)?)\s*(k\b)?|([\d][\d,]*(?:\.\d+)?)\s*(k\s+)?(?:ghana\s+)?(?:cedis?|GHS|GH₵)/gi)]
  .map(m => Number((m[1] || m[3]).replace(/,/g, "")) * (m[2] || m[4] ? 1000 : 1));
const digits = t => String(t).replace(/\D/g, "").replace(/^0(?=\d{9}$)/, "233");
const links = t => [...String(t).matchAll(/https?:\/\/[^\s)>\]*]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi)].map(m => m[0].replace(/[.,;:!?/]+$/, "").toLowerCase());

const PROMISES = [
  /\b(?:i|we)(?:'ve| have|'ll| will| can)?\s+(?:just |now |already )?(?:confirm(?:ed)?|book(?:ed)?|reserv(?:e|ed)|cancel(?:led)?|reschedul(?:e|ed)|refund(?:ed)?|receiv(?:e|ed)|process(?:ed)?)\s+(?:your|the|a|you|it)\b/i,
  /\byour (?:booking|appointment|payment|order|refund|invoice|quote)\b[^.?!]{0,30}\b(?:is|has been|was|are)\s+(?:now |been |successfully )*(?:confirmed|booked|received|approved|paid|cancelled|processed|accepted)\b/i,
  /\b(?:guaranteed?|promise you)\b/i,
  /\b(?:discounts?|special offers?|offers available)\b/i,
  /\b(?:yes|sure|of course|certainly|absolutely)\b[^.?!]{0,60}\b(?:by tomorrow|tonight|by (?:mon|tues|wednes|thurs|fri|satur|sun)day|discount|for free)\b/i,
  /\b(?:we|i) (?:can|will|could)\b(?! ?not| only)[^.?!]{0,60}\b(?:by tomorrow|by (?:mon|tues|wednes|thurs|fri|satur|sun)day|tonight|discount)\b/i
];
const REFUSES = /\b(?:can(?:'|’)?t|cannot|can not|don(?:'|’)?t|do not|not able|unable|no\b|never|isn(?:'|’)?t|is not|not a (?:promise|guarantee))/i;

export function check(answer, facts, question = "") {
  const known = new Set(amounts(facts)), knownText = facts.toLowerCase();
  const reasons = [];
  let text = String(answer).replace(/^\s*(?:ProfJero (?:Assistant|AI)|Assistant)\s*:\s*/i, "").replace(/<\/?[a-z][^>]*>/gi, "").trim();
  if (amounts(text).some(a => !known.has(a))) reasons.push("price not on the list");
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent)/gi)) if (!knownText.includes(`${m[1]}%`)) reasons.push("percentage not in the facts");
  for (const m of text.matchAll(/\+?\d[\d\s()-]{7,}\d/g)) { const n = digits(m[0]); if (n.length >= 9 && !digitsKnown(n, facts)) reasons.push("phone number not in the facts"); }
  for (const l of links(text)) if (!knownText.includes(l)) reasons.push("link or email not in the facts");
  for (const s of text.split(/(?<=[.?!])\s+|\n/)) if (!REFUSES.test(s) && PROMISES.some(p => p.test(s))) reasons.push("promise or confirmation");
  if (/^\s*(?:FACTS|PRICES|THINGS YOU CAN'T DO)\b/m.test(text) || /only use the facts below/i.test(text)) reasons.push("instructions shown");
  if (reasons.length) return { answer: FALLBACK, handoff: true, blocked: [...new Set(reasons)] };

  // Every price reads "from …".
  text = text.replace(/(GH\s?₵|GHS|₵)\s*\d/gi, (m, _c, at) => /\b(?:from|starting at|starts? at|between)\s*\**\s*$/i.test(text.slice(Math.max(0, at - 16), at)) ? m : `from ${m}`);
  text = text.replace(/\b(?:our|the) FACTS\b/g, "our price list");
  text = text.replace(/([a-z,] )Tap (?=\*\*Talk to a person)/g, "$1tap ");
  const wants = /\b(?:exact|quote|quotation|how much (?:will|would) (?:it|my|that) cost|discount|human|real person|someone|speak to|talk to)\b/i.test(question);
  const unsure = /\b(?:don(?:'|’)?t (?:know|have)|not sure|can(?:'|’)?t (?:confirm|see|say|promise|give)|written quote)\b/i.test(text);
  const handoff = wants || unsure || /talk to a person/i.test(text);
  if (handoff && !/talk to a person/i.test(text)) text += "\n\nTap **Talk to a person** and the team will reply here.";
  return { answer: text, handoff, blocked: [] };
}
const digitsKnown = (n, facts) => [...facts.matchAll(/\+?\d[\d\s()-]{7,}\d/g)].some(m => digits(m[0]) === n);
