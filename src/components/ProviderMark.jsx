const MARKS = {
  deepseek: 'DS',
  glm: 'GLM',
  openai: 'AI',
  anthropic: 'AN',
  google: 'GG',
  qwen: 'QW',
  openrouter: 'OR',
  deepl: 'DL',
  microsoft: 'MS',
  google_translate: 'GT',
  custom: '接',
}

export default function ProviderMark({ providerId, size = 22, lang = 'zh' }) {
  const mark = providerId === 'custom' && lang === 'en' ? 'CU' : MARKS[providerId] || 'AI'
  return (
    <span
      className={`provider-mark provider-mark-${providerId}`}
      style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.4)) }}
      aria-hidden="true"
    >
      {mark}
    </span>
  )
}
