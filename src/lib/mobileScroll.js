// Keep scroll feedback independent of the scrollport's layout, including inside modal dialogs.
export function installMobileScrollIndicator(root) {
  const thumb = document.createElement('span')
  thumb.className = 'mobile-scroll-thumb'
  thumb.setAttribute('aria-hidden', 'true')
  let frame = 0
  let timer = 0
  let scroller

  const hide = () => thumb.classList.remove('is-visible')

  const update = () => {
    frame = 0
    if (!scroller?.isConnected) return hide()
    const { clientHeight, scrollHeight, scrollTop } = scroller
    const range = scrollHeight - clientHeight
    if (range <= 0 || clientHeight < 24) return hide()
    const { top, right, bottom } = scroller.getBoundingClientRect()
    const trackTop = Math.max(0, top) + 4
    const trackHeight = Math.min(window.innerHeight, bottom) - trackTop - 4
    if (trackHeight < 18) return hide()
    const length = Math.min(trackHeight, Math.max(30, Math.min(68, 2 * trackHeight * clientHeight / scrollHeight)))
    const offset = Math.max(0, Math.min(1, scrollTop / range)) * (trackHeight - length)
    const layer = scroller.closest('dialog[open]') || root
    if (thumb.parentNode !== layer) layer.append(thumb)
    thumb.style.height = `${length}px`
    thumb.style.transform = `translate3d(${right - 5}px, ${trackTop + offset}px, 0)`
    thumb.classList.add('is-visible')
    window.clearTimeout(timer)
    timer = window.setTimeout(hide, 520)
  }

  const onScroll = (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.scrollHeight <= target.clientHeight) return
    scroller = target
    if (!frame) frame = window.requestAnimationFrame(update)
  }

  root.addEventListener('scroll', onScroll, { capture: true, passive: true })
  window.addEventListener('resize', hide)
  return () => {
    root.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', hide)
    window.cancelAnimationFrame(frame)
    window.clearTimeout(timer)
    thumb.remove()
  }
}
