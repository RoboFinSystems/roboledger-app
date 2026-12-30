/** The most a form route reads: its fields total about 6,000 characters. */
export const MAX_JSON_BODY_BYTES = 64 * 1024

export type JsonBody =
  { ok: true; body: any } | { ok: false; reason: 'too_large' | 'invalid' }

/**
 * Read a request's JSON body, giving up once it passes `maxBytes`.
 *
 * A declared length over the limit is refused unread. The bytes are counted as
 * well, because a chunked request declares no length.
 */
export async function readJsonBody(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<JsonBody> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    return { ok: false, reason: 'too_large' }
  }
  if (!request.body) return { ok: false, reason: 'invalid' }

  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        // Not awaited: the answer must not wait on the sender.
        reader.cancel().catch(() => {})
        return { ok: false, reason: 'too_large' }
      }
      text += decoder.decode(value, { stream: true })
    }
    return { ok: true, body: JSON.parse(text + decoder.decode()) }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}
