import { dictionary } from "cmu-pronouncing-dictionary";

const PHONES = {
  AA: "ɑ", AE: "æ", AH: "ʌ", AO: "ɔ", AW: "W", AY: "I", B: "b", CH: "ʧ", D: "d", DH: "ð", EH: "ɛ", ER: "ɜɹ", EY: "A",
  F: "f", G: "ɡ", HH: "h", IH: "ɪ", IY: "i", JH: "ʤ", K: "k", L: "l", M: "m", N: "n", NG: "ŋ", OW: "O", OY: "Y", P: "p",
  R: "ɹ", S: "s", SH: "ʃ", T: "t", TH: "θ", UH: "ʊ", UW: "u", V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ",
};
const REDUCED = { a: "ɐ", an: "ən", the: "ðə", to: "tə", of: "ʌv", and: "ænd", or: "ɔɹ", for: "fɔɹ", at: "æt", in: "ɪn", on: "ɑn", is: "ɪz", it: "ɪt", its: "ɪts", as: "æz", you: "ju", your: "jʊɹ", can: "kæn", from: "fɹʌm" };
const PREFER = { read: "R IY1 D", close: "K L OW1 Z", use: "Y UW1 Z" };
const LETTERS = ["EY1", "B IY1", "S IY1", "D IY1", "IY1", "EH1 F", "JH IY1", "EY1 CH", "AY1", "JH EY1", "K EY1", "EH1 L", "EH1 M", "EH1 N", "OW1", "P IY1", "K Y UW1", "AA1 R", "EH1 S", "T IY1", "Y UW1", "V IY1", "D AH1 B AH0 L Y UW0", "EH1 K S", "W AY1", "Z IY1"];
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function numberWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ""}`;
  for (const [size, name] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]]) {
    if (n >= size) return `${numberWords(Math.floor(n / size))} ${name}${n % size ? ` ${numberWords(n % size)}` : ""}`;
  }
}

const ORDINAL = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
export const ordinalWords = (n) => numberWords(n).replace(/[a-z]+$/, (w) => ORDINAL[w] ?? (w.endsWith("y") ? `${w.slice(0, -1)}ieth` : `${w}th`));

function ipa(arpa) {
  const list = arpa.split(" ").map((p) => ({ base: p.replace(/\d/, ""), stress: /\d/.exec(p)?.[0] }));
  return list.map(({ base, stress }, i) => {
    if (base === "AH" && stress === "0") return "ə";
    if (base === "ER" && stress === "0") return "əɹ";
    if (base === "T" && list[i - 1]?.stress !== undefined && list[i + 1]?.stress === "0") return "ɾ";
    return (stress === "1" ? "ˈ" : stress === "2" ? "ˌ" : "") + PHONES[base];
  }).join("");
}

const spell = (word) => [...word.toLowerCase()].filter((c) => c >= "a" && c <= "z").map((c) => ipa(LETTERS[c.charCodeAt(0) - 97])).join("");
const has = (w) => Object.hasOwn(dictionary, w);

function known(word) {
  const w = word.toLowerCase();
  if (PREFER[w]) return ipa(PREFER[w]);
  if (has(w)) return ipa(dictionary[w]);
  const owner = w.replace(/'s$|'$/, "");
  if (owner !== w && has(owner)) return ipa(dictionary[owner]) + (/(P|T|K|F|TH)$/.test(dictionary[owner]) ? "s" : "z");
  return null;
}

function oneWord(word, unknown) {
  if (/^[A-Z]{2,3}$/.test(word)) return spell(word);
  const direct = known(word);
  if (direct) return direct;
  if (/^[A-Z]{2,}s?$/.test(word)) return spell(word.replace(/s$/, "")) + (word.endsWith("s") ? "z" : "");
  const parts = word.split(/(?<=[a-z])(?=[A-Z])/);
  if (parts.length > 1) return parts.map((p) => oneWord(p, unknown)).join(" ");
  const w = word.toLowerCase();
  for (let i = w.length - 3; i >= 3; i--) {
    const [a, b] = [known(w.slice(0, i)), known(w.slice(i))];
    if (a && b) return a + b.replace(/ˈ/g, "ˌ");
  }
  unknown.add(word);
  return spell(word);
}

const SCALES = { k: "thousand", m: "million", b: "billion", t: "trillion" };
const AMOUNT = /\$(\d[\d,]*(?:\.\d+)?)([kmbt](?![a-z]))?/gi;
const SCALE_WORD = /^(thousand|million|billion|trillion)\b/i;

function money(_, amount, scale) {
  if (scale) return `${amount} ${SCALES[scale.toLowerCase()]} dollars`;
  const [whole, decimals] = amount.split(".");
  if (decimals && decimals.length !== 2) return `${amount} dollars`;
  const cents = Number(decimals ?? 0);
  return `${whole} dollar${whole === "1" ? "" : "s"}${cents ? ` ${cents} cent${cents === 1 ? "" : "s"}` : ""}`;
}

function expand(core) {
  return core
    .replace(AMOUNT, money)
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/%/g, " percent")
    .replace(/\b(\d{1,12})(st|nd|rd|th)\b/gi, (_, d) => ` ${ordinalWords(Number(d))} `)
    .replace(/&/g, " and ")
    .replace(/\+/g, " plus ")
    .replace(/@/g, " at ")
    .replace(/(\d+)\.(\d+)/g, (_, a, b) => `${a} point ${[...b].join(" ")}`)
    .replace(/\d+/g, (d) => (d.length > 12 || (d.length > 1 && d[0] === "0") ? [...d].map((c) => ONES[c]).join(" ") : ` ${numberWords(Number(d))} `))
    .split(/[^A-Za-z']+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

const PUNCT = { ";": ";", ":": ":", ",": ",", ".": ".", "!": "!", "?": "?", "—": "—", "…": "…", "(": "(", ")": ")", "–": "—" };

export function phonemize(text, pronounce = {}) {
  const unknown = new Set();
  const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "");
  const said = Object.fromEntries(Object.entries(pronounce).map(([k, v]) => [plain(k).toLowerCase(), v]));
  const written = text.split(/\s+/).filter(Boolean);
  let owed = false;
  const words = written.map((token, i) => {
    const clean = plain(token).replace(/[‘’]/g, "'");
    const after = [...(clean.match(/[^A-Za-z0-9%'$]+$/)?.[0] ?? "")].map((c) => PUNCT[c] ?? "").join("");
    const core = clean.replace(/^[^A-Za-z0-9$&+@]+|[^A-Za-z0-9%'&+@]+$/g, "");
    const custom = said[core.toLowerCase()];
    let phonemes;
    if (custom?.startsWith("/") && custom.endsWith("/")) phonemes = custom.slice(1, -1);
    else {
      const amount = core.match(/^\$(\d[\d,]*(?:\.\d+)?)$/);
      const scaled = amount && SCALE_WORD.test(written[i + 1] ?? "");
      const parts = expand(custom ?? (scaled ? amount[1] : core));
      if (owed) parts.push("dollars");
      owed = !!scaled && !custom;
      phonemes = parts.map((part) => {
        const low = part.toLowerCase();
        if (parts.length === 1 && Object.hasOwn(REDUCED, low) && !after && i < written.length - 1) {
          const vowelNext = /^["'(]*[aeiou]/i.test(written[i + 1]);
          if (low === "the" && vowelNext) return "ði";
          if (low === "to" && vowelNext) return "tʊ";
          return REDUCED[low];
        }
        return oneWord(part, unknown);
      }).join(" ");
    }
    return { text: token, phonemes, punct: after };
  });
  return { words, unknown: [...unknown] };
}
