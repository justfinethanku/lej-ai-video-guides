class Late extends Error {}

export function withDeadline(work, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Late(`filming did not finish in ${ms / 1000} s; the browser may have been closed or run out of memory`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function filmEach(beats, { film, failed, close }, ms) {
  let ok = true;
  for (const beat of beats) {
    try {
      await withDeadline(film(beat), ms);
    } catch (e) {
      ok = false;
      if (!(e instanceof Late)) {
        await failed(beat, e);
        continue;
      }
      await close();
      console.log(`${beat.id}  FAILED: ${e.message}. Stopped filming.`);
      break;
    }
  }
  return ok;
}

export const concatFile = (path) => `file '${path.replace(/'/g, "'\\''")}'\noption framerate 60`;
