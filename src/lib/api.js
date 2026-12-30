export const PRESETS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    id: 'custom',
    name: '自定义接口',
    baseUrl: '',
    model: '',
  },
]

export function buildEndpointPreview(baseUrl) {
  const raw = String(baseUrl || '').trim()
  if (!raw) return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username || url.password) return ''
    url.hash = ''
    let pathname = url.pathname.replace(/\/+$/, '')
    if (!/\/chat\/completions$/i.test(pathname)) pathname += '/chat/completions'
    url.pathname = pathname
    return url.toString()
  } catch {
    return ''
  }
}

export function isLocalEndpoint(baseUrl) {
  try {
    const hostname = new URL(String(baseUrl).trim()).hostname.toLowerCase()
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  } catch {
    return false
  }
}
