// Captions use only the alignment saved with this cut, never the current voice files.
const finite = value => typeof value === "number" && Number.isFinite(value);
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Fit a sentence on one line when possible, otherwise balance two lines.
function lines(words) {
  const text = words.map(w => w.text).join(" ");
  if (text.length <= 42) return text;
  let best = null;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== " " || i > 42 || text.length - i - 1 > 42) continue;
    if (best === null || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2)) best = i;
  }
  return best === null ? null : text.slice(0, best) + "\n" + text.slice(best + 1);
}

function sentenceCues(words, cues) {
  let group = [];
  const flush = () => {
    if (group.length) cues.push({ start: group[0].start, end: group.at(-1).end, text: lines(group) });
    group = [];
  };
  for (const word of words) {
    // Split a single long identifier without losing characters or inventing spaces.
    if (word.text.length > 42) {
      flush();
      const chunks = word.text.match(/.{1,42}/gu);
      for (let i = 0; i < chunks.length; i += 2) {
        const time = n => word.start + (word.end - word.start) * Math.min(n / chunks.length, 1);
        cues.push({ start: time(i), end: time(i + 2), text: chunks.slice(i, i + 2).join("\n") });
      }
      continue;
    }
    if (group.length && (word.end - group[0].start > 7 || word.start - group.at(-1).end > 1 || !lines([...group, word]))) flush();
    group.push(word);
    if (/[.!?]["'”’)]*$/.test(word.text)) flush();
  }
  flush();
}

export function captionCues(plan) {
  const fail = message => { throw new Error(`Caption timing: ${message}. Rebuild the cut with aligned narration in a new version`); };
  if (!finite(plan?.seconds) || plan.seconds <= 0 || !Array.isArray(plan.beats) || !plan.beats.length) fail("missing final-cut duration or beats");
  const cues = [];
  let previousEnd = 0;
  for (const beat of plan.beats) {
    if (!beat || typeof beat !== "object") fail("invalid beat");
    const { start, length, vo_start: offset, narration } = beat;
    const bad = message => fail(`beat ${beat.id}: ${message}`);
    if (!finite(start) || !finite(length) || start < 0 || length <= 0 || start + length > plan.seconds + 0.001
        || !finite(offset) || offset < start || offset >= start + length) bad("missing or invalid vo_start/beat bounds");
    if (!narration || !finite(narration.seconds) || narration.seconds <= 0 || !Array.isArray(narration.words) || !narration.words.length) {
      bad("missing aligned narration (seconds, words)");
    }
    if (offset + narration.seconds > start + length + 1 / 30) bad("narration extends beyond the beat");
    let end = 0;
    const words = narration.words.map(word => {
      if (!word || typeof word.text !== "string" || !word.text.trim() || /[\r\n]/.test(word.text)
          || !finite(word.start) || !finite(word.end)) bad("missing or non-finite aligned word text/start/end");
      const begin = Math.min(Math.max(0, word.start, end), narration.seconds);
      end = Math.min(Math.max(word.end, begin + 0.001), narration.seconds);
      return { text: word.text.trim(), start: offset + begin, end: offset + end };
    }).filter(word => word.end > word.start);
    if (!words.length) continue;
    if (words[0].start < previousEnd) bad("narration overlaps the previous beat");
    if (plan.captionStyle === "sentence") {
      sentenceCues(words, cues);
      previousEnd = words.at(-1).end;
      continue;
    }
    let group = [];
    const flush = () => {
      if (!group.length) return;
      cues.push({ start: group[0].start, end: group.at(-1).end, text: group.map(w => w.text).join(" ") });
      group = [];
    };
    for (const word of words) {
      if (group.length && (group.map(w => w.text).join(" ").length + 1 + word.text.length > 42
          || word.end - group[0].start > 7 || word.start - group.at(-1).end > 1)) flush();
      group.push(word);
      if (/[.!?]["'”’)]*$/.test(word.text) && word.end - group[0].start >= 1) flush();
    }
    flush();
    previousEnd = words.at(-1).end;
  }
  return cues.map((cue, i) => ({ ...cue,
    end: Math.min(Math.max(cue.end, cue.start + 1), cues[i + 1]?.start ?? plan.seconds),
  }));
}

function timestamp(seconds) {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}

export function webVtt(plan) {
  return "WEBVTT\n\n" + captionCues(plan).map(cue => `${timestamp(cue.start)} --> ${timestamp(cue.end)}\n${escape(cue.text)}\n\n`).join("");
}
