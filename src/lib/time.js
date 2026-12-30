function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function formatRelativeTime(timestamp, now = Date.now(), lang = 'zh') {
  const diff = Math.max(0, now - timestamp)
  const minute = 60000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return lang === 'en' ? 'Just now' : '刚刚'
  if (diff < hour) {
    const minutes = Math.floor(diff / minute)
    return lang === 'en' ? `${minutes} min ago` : `${minutes} 分钟前`
  }
  if (diff < day && startOfDay(new Date(timestamp)) === startOfDay(new Date(now))) {
    const hours = Math.floor(diff / hour)
    return lang === 'en' ? `${hours} hr ago` : `${hours} 小时前`
  }
  const date = new Date(timestamp)
  const current = new Date(now)
  if (date.getFullYear() === current.getFullYear()) return `${date.getMonth() + 1}/${date.getDate()}`
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}

export function groupHistory(items, now = Date.now(), lang = 'zh') {
  const today = startOfDay(new Date(now))
  const yesterday = today - 24 * 60 * 60 * 1000
  const groups = [
    { key: 'today', label: lang === 'en' ? 'Today' : '今天', items: [] },
    { key: 'yesterday', label: lang === 'en' ? 'Yesterday' : '昨天', items: [] },
    { key: 'earlier', label: lang === 'en' ? 'Earlier' : '更早', items: [] },
  ]
  for (const item of items) {
    const day = startOfDay(new Date(item.createdAt))
    if (day >= today) groups[0].items.push(item)
    else if (day >= yesterday) groups[1].items.push(item)
    else groups[2].items.push(item)
  }
  return groups.filter((group) => group.items.length > 0)
}
