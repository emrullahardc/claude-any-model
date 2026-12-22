export const MODEL_BODY_MAX_BYTES = 32 * 1024 * 1024

export async function readBody(request: Pick<Request, 'body' | 'headers'>, max: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (request.body === null) return new Uint8Array()
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > max) return undefined
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = request.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel()
      return undefined
    }
    chunks.push(value)
  }
  const body = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    body.set(chunk, at)
    at += chunk.byteLength
  }
  return body
}

export async function readCapped(response: Response, max: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const bytes = await readBody(response, max)
  if (bytes === undefined && response.body?.locked === false) await response.body.cancel().catch(() => undefined)
  return bytes
}
