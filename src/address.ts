const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function isLocalHost(host: string): boolean {
  if (host === 'localhost' || host === '[::1]') return true
  const v4 = IPV4.exec(host)
  if (v4 !== null) {
    const [a = 0, b = 0] = v4.slice(1).map(Number)
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  return /^\[f[cd][0-9a-f]{2}:/.test(host)
}

export function normaliseBaseUrl(value: string): string | undefined {
  if (!URL.canParse(value)) return undefined
  const url = new URL(value)
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return undefined
  if (url.protocol === 'http:' ? !isLocalHost(url.hostname) : url.protocol !== 'https:') return undefined
  return url.href.replace(/\/+$/, '')
}
