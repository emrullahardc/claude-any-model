const BEARER = /\b(bearer\s+)[^\s"']+/gi
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/\/[^:/@\s]*):[^@\s]+@/gi
const API_KEY = /\bsk-[A-Za-z0-9_-]{8,}/g
const WEB_TOKEN = /\b(https?:\/\/)[^:/@\s]+@/gi

export function maskSecrets(text: string): string {
  return text.replace(BEARER, '$1***').replace(URL_PASSWORD, '$1:***@').replace(WEB_TOKEN, '$1***@').replace(API_KEY, 'sk-***')
}
