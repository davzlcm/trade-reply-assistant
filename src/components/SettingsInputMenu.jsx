import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tr } from '../lib/i18n.js'

export default function SettingsInputMenu({ formRef, providerId, uiLang, showToast }) {
  const [menu, setMenu] = useState(null)
  const menuRef = useRef(null)
  const providerRef = useRef(providerId)
  providerRef.current = providerId

  useEffect(() => {
    const form = formRef.current
    const openMenu = (event) => {
      const input = event.target
      if (!(input instanceof HTMLInputElement) || input.disabled || input.readOnly || input.selectionStart === null) return
      event.preventDefault()
      const bounds = input.getBoundingClientRect()
      const atPointer = Number.isFinite(event.clientX) && Number.isFinite(event.clientY) &&
        (event.clientX !== 0 || event.clientY !== 0)
      setMenu({
        input,
        providerId,
        value: input.value,
        start: input.selectionStart,
        end: input.selectionEnd,
        x: atPointer ? event.clientX : bounds.left,
        y: atPointer ? event.clientY : bounds.bottom,
      })
    }
    form.addEventListener('contextmenu', openMenu)
    return () => form.removeEventListener('contextmenu', openMenu)
  }, [formRef, providerId])

  useLayoutEffect(() => {
    if (!menu) return
    const element = menuRef.current
    const { width, height } = element.getBoundingClientRect()
    element.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - width - 4))}px`
    element.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - height - 4))}px`
    element.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const closeOutside = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenu(null)
    }
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMenu(null)
      menu.input.focus({ preventScroll: true })
    }
    const close = () => setMenu(null)
    document.addEventListener('pointerdown', closeOutside, true)
    document.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true)
      document.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  if (!menu) return null

  const apply = async (action) => {
    const { input, value, start, end } = menu
    setMenu(null)
    input.focus({ preventScroll: true })
    try {
      const clipboard = window.desktop?.clipboard ?? navigator.clipboard
      let replacement = ''
      if (action === 'paste') {
        replacement = (await clipboard.readText()).replace(/[\r\n]/g, '')
        if (!replacement) return
      } else {
        const copied = await clipboard.writeText(value.slice(start, end))
        if (copied === false) throw new Error('Clipboard write failed')
        if (action === 'copy') return
      }
      if (providerRef.current !== menu.providerId || !input.isConnected || input.disabled || input.value !== value) return
      // Notify React's controlled input without bypassing its normal onChange handler.
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setValue.call(input, value.slice(0, start) + replacement + value.slice(end))
      input.setSelectionRange(start + replacement.length, start + replacement.length)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    } catch {
      showToast(tr(uiLang, '无法访问剪贴板', 'Could not access the clipboard'), 'error')
    }
  }

  const hasSelection = menu.start !== menu.end
  return (
    <div
      ref={menuRef}
      className="settings-input-menu"
      role="group"
      aria-label={tr(uiLang, '编辑文本', 'Edit text')}
      data-testid="settings-input-menu"
      onClick={(event) => event.stopPropagation()}
    >
      <button type="button" disabled={!hasSelection} onClick={() => void apply('copy')}>
        {tr(uiLang, '复制', 'Copy')}
      </button>
      <button type="button" onClick={() => void apply('paste')}>
        {tr(uiLang, '粘贴', 'Paste')}
      </button>
      <button type="button" disabled={!hasSelection} onClick={() => void apply('cut')}>
        {tr(uiLang, '剪切', 'Cut')}
      </button>
    </div>
  )
}
