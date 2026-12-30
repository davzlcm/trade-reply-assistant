import { useCallback, useEffect, useRef, useState } from 'react'

const FOCUSABLE_OPTIONS = '[role="option"]:not([disabled]), [role="menuitem"]:not([disabled])'

/**
 * 自绘下拉菜单的打开、关闭、外部点击与键盘导航逻辑。
 * 原生 <select> 在深色模式下依赖系统主题，容易出现浅色文字配浅色浮层；
 * 因此语言、模型菜单都改用受主题变量控制的 React 浮层。
 */
export function useDropdown(disabled = false) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }, [])

  useEffect(() => {
    if (disabled && open) setOpen(false)
  }, [disabled, open])

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [close, open])

  useEffect(() => {
    if (!open) return undefined
    const frame = window.requestAnimationFrame(() => {
      const menu = menuRef.current
      if (!menu) return
      const selected = menu.querySelector('[aria-selected="true"]') || menu.querySelector(FOCUSABLE_OPTIONS)
      selected?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  const onMenuKeyDown = (event) => {
    const menu = menuRef.current
    if (!menu) return
    if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = Array.from(menu.querySelectorAll(FOCUSABLE_OPTIONS))
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement)
    let next = current
    if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
    items[next]?.focus()
  }

  return {
    open,
    setOpen,
    toggle: () => setOpen((value) => !value),
    close,
    rootRef,
    triggerRef,
    menuRef,
    onMenuKeyDown,
  }
}
