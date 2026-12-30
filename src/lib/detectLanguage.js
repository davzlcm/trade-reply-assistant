/**
 * 根据输入文本的书写系统与常见词，粗略判断文本语言（返回 shared/languages.json 中的语言代码）。
 * 仅用于自动切换“源语言”选择器：识别不到或无法判断时返回 null，保持用户当前选择。
 */

const TRADITIONAL_ONLY = /[體臺灣這個們來對會時說與為國際電郵報價貨運確認訂單請謝車專屬於後當實現點無問題關]/u
const SIMPLIFIED_ONLY = /[体台湾这个们来对会时说与为国际电邮报价货运确认订单请谢车专属于后当实现点无问题关]/u

const LATIN_HINTS = [
  // 带语言特征字母的优先判断
  { code: 'vi', pattern: /[ơưđạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu },
  { code: 'tr', pattern: /[ğış]/iu },
  { code: 'es', pattern: /[ñ¿¡]/u },
  { code: 'de', pattern: /[äöüß]/iu },
  { code: 'pt', pattern: /[ãõ]/iu },
  { code: 'fr', pattern: /[œëÿ]/iu },
]

const LATIN_WORDS = {
  en: [
    'the', 'and', 'for', 'you', 'your', 'we', 'our', 'please', 'thank', 'thanks', 'dear', 'hi',
    'hello', 'regards', 'best', 'price', 'order', 'delivery', 'confirm', 'with', 'this', 'that',
    'have', 'has', 'is', 'are', 'will', 'can', 'would', 'could', 'from', 'about', 'sample',
  ],
  es: [
    'el', 'la', 'los', 'las', 'de', 'que', 'por', 'para', 'con', 'una', 'un', 'gracias', 'hola',
    'precio', 'pedido', 'entrega', 'buenos', 'estimado', 'estimada', 'por', 'favor', 'nosotros',
    'usted', 'y', 'es', 'son',
  ],
  fr: [
    'le', 'la', 'les', 'des', 'pour', 'avec', 'une', 'un', 'merci', 'bonjour', 'prix',
    'commande', 'livraison', 'veuillez', 'nous', 'vous', 'est', 'et', 'dans', 'votre', 'notre',
  ],
  de: [
    'der', 'die', 'das', 'und', 'mit', 'für', 'eine', 'einen', 'danke', 'hallo', 'preis',
    'bestellung', 'lieferung', 'bitte', 'wir', 'sie', 'ist', 'nicht', 'ihr', 'ihre', 'von',
  ],
  pt: [
    'o', 'os', 'as', 'ao', 'do', 'da', 'dos', 'das', 'de', 'para', 'com', 'uma', 'um',
    'obrigado', 'obrigada', 'olá', 'preço', 'pedido', 'entrega', 'favor', 'nós', 'você',
    'vocês', 'seu', 'sua', 'não', 'é', 'muito', 'bom', 'dia', 'tarde',
  ],
  it: [
    'il', 'lo', 'gli', 'le', 'di', 'per', 'con', 'una', 'un', 'grazie', 'ciao', 'prezzo',
    'ordine', 'consegna', 'favore', 'noi', 'voi', 'siamo', 'sono', 'non', 'che',
  ],
  id: [
    'dan', 'yang', 'untuk', 'dengan', 'dari', 'terima', 'kasih', 'harga', 'pesanan',
    'pengiriman', 'tolong', 'kami', 'anda', 'ini', 'itu', 'adalah', 'segera', 'bisa',
  ],
  vi: [
    'và', 'của', 'cho', 'với', 'một', 'cảm', 'ơn', 'giá', 'đơn', 'hàng', 'giao', 'xin', 'chào',
    'chúng', 'tôi', 'bạn', 'này', 'được', 'không', 'vui',
  ],
  tr: [
    've', 'için', 'ile', 'bir', 'teşekkür', 'merhaba', 'fiyat', 'sipariş', 'teslimat', 'lütfen',
    'biz', 'siz', 'bu', 'için', 'çok', 'değil', 'var',
  ],
}

const WORD_SETS = Object.fromEntries(
  Object.entries(LATIN_WORDS).map(([code, words]) => [code, new Set(words)]),
)

function countScripts(text) {
  const counts = { han: 0, kana: 0, hangul: 0, latin: 0, cyrillic: 0, arabic: 0, thai: 0 }
  for (const character of text) {
    const code = character.codePointAt(0)
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0xf900 && code <= 0xfaff)) {
      counts.han += 1
    } else if (code >= 0x3040 && code <= 0x30ff) {
      counts.kana += 1
    } else if ((code >= 0xac00 && code <= 0xd7af) || (code >= 0x1100 && code <= 0x11ff)) {
      counts.hangul += 1
    } else if (code >= 0x0400 && code <= 0x04ff) {
      counts.cyrillic += 1
    } else if ((code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f)) {
      counts.arabic += 1
    } else if (code >= 0x0e00 && code <= 0x0e7f) {
      counts.thai += 1
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || (code >= 0x00c0 && code <= 0x024f)) {
      counts.latin += 1
    }
  }
  return counts
}

function detectLatinLanguage(text) {
  for (const hint of LATIN_HINTS) {
    if (hint.pattern.test(text)) return hint.code
  }
  const tokens = text.toLowerCase().match(/[\p{L}']+/gu) || []
  if (tokens.length === 0) return null
  let best = 'en'
  let bestScore = 0
  for (const [code, words] of Object.entries(WORD_SETS)) {
    let score = 0
    for (const token of tokens) {
      if (words.has(token)) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      best = code
    }
  }
  if (bestScore >= 2) return best
  if (bestScore === 1) return best
  return 'en'
}

export function detectLanguage(text) {
  const value = String(text || '')
  if (!value.trim()) return null
  const counts = countScripts(value)

  if (counts.kana > 0 && counts.kana + counts.han >= counts.latin) return 'ja'
  if (counts.hangul > 0 && counts.hangul >= counts.latin) return 'ko'
  if (counts.han > 0 && counts.han > counts.latin) {
    const hasTraditional = TRADITIONAL_ONLY.test(value)
    const hasSimplified = SIMPLIFIED_ONLY.test(value)
    if (hasTraditional && !hasSimplified) return 'zh-TW'
    return 'zh'
  }
  if (counts.cyrillic > 0 && counts.cyrillic > counts.latin) return 'ru'
  if (counts.arabic > 0 && counts.arabic > counts.latin) return 'ar'
  if (counts.thai > 0 && counts.thai > counts.latin) return 'th'
  if (counts.latin > 0) return detectLatinLanguage(value)
  return null
}

export default detectLanguage
