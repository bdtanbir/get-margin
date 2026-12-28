import type { OcrImage } from '@margin/pdf-core'
import type { OcrEngine, OcrReading } from './engine'

/** Read the right way up, even a poor photograph is above this... */
const SURE = 70
/** ...and read any other way, clean print stays below this. */
const LOST = 50

/**
 * Read a page whichever way up it lies.
 *
 * The picture shows whether the lines run across or down, but not which end
 * is the top, so the likely ways are tried until one makes sense. An upright
 * page is read once.
 */
export async function readPage(
  draw: (turn: number) => Promise<OcrImage>, engine: Pick<OcrEngine, 'read'>,
  onProgress: (part: number) => void, signal: AbortSignal,
): Promise<OcrReading> {
  let best: OcrReading | undefined
  let missedBangla = 0
  const image = await draw(0)
  const turns = image.sideways ? [270, 90, 0, 180] : [0, 180, 270, 90]
  for (const [i, turn] of turns.entries()) {
    // Both ends tried: go on to the other pair only if neither made sense.
    if (i === 2 && best && best.certainty >= LOST) break
    signal.throwIfAborted()
    const reading = await engine.read(turn === 0 ? image : await draw(turn), onProgress)
    missedBangla = Math.max(missedBangla, reading.missedBangla)
    if (!best || reading.certainty > best.certainty) best = reading
    if (best.certainty >= SURE) break
  }
  return { ...best!, missedBangla }
}
