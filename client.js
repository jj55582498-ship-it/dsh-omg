window.__ModuleLoader__.load({
  id: 'dsh-omg',
  factory: () => {
    const PACKAGE_NAME = 'dsh-omg'
    const SERVICE_NAME = 'dshOmg'

    const codec = (tag, parse) => ({
      mode: 'strict',
      typeSymbol: `dsh-omg#${tag}`,
      create: () => ({ parse }),
    })
    const jsonResult = codec('Result', (value) => value)

    const DESCRIPTORS = Object.freeze([
      {
        id: `${PACKAGE_NAME}#${SERVICE_NAME}/poll`,
        service: SERVICE_NAME,
        namespace: SERVICE_NAME,
        method: 'poll',
        invocation: { kind: 'direct' },
        result: jsonResult,
        parameters: [],
        cancellation: { parameter: 'signal' },
      },
    ])

    // 1. 卡顿假断连重试浮条
    let lagBox = null
    function clearLag() {
      if (lagBox) { lagBox.remove(); lagBox = null }
    }
    function renderLag(ev) {
      if (!ev.active) { clearLag(); return }
      if (!lagBox) {
        lagBox = document.createElement('div')
        lagBox.setAttribute('role', 'status')
        lagBox.style.cssText = [
          'position:fixed', 'top:88px', 'left:50%', 'transform:translateX(-50%)',
          'z-index:2147483646', 'max-width:440px', 'padding:10px 14px', 'border-radius:12px',
          'background:rgba(24,24,27,0.94)', 'color:#fca5a5',
          'border:1px solid rgba(239,68,68,0.5)', 'box-shadow:0 12px 30px rgba(0,0,0,0.45)',
          'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif', 'font-size:12.5px',
          'pointer-events:none',
        ].join(';')
        document.body.append(lagBox)
      }
      const stateText = ev.lastSecond
        ? `正在重连（最后一秒抢救中…）（第 ${ev.attempt}/${ev.maxAttempts} 次，${ev.remainingSeconds} 秒后）`
        : `正在等待重试（第 ${ev.attempt}/${ev.maxAttempts} 次，${ev.remainingSeconds} 秒后）`
      lagBox.innerHTML = ''
      const title = document.createElement('div')
      title.style.fontWeight = '700'
      title.textContent = `⚠️ ${stateText}`
      const detail = document.createElement('div')
      detail.style.cssText = 'margin-top:4px;font-size:11.5px;color:#cbd5e1'
      detail.textContent = `延迟：${ev.delayMs} ms · 原因：网络连接中断：请求超时 (NETWORK_ERROR)`
      lagBox.append(title, detail)
    }

    // 2. 憋不住了分窗口独立计时器
    let ohnoContainer = null
    let ohnoTimer = null
    const timers = new Map()

    function clearAllOhno() {
      if (ohnoTimer) { clearInterval(ohnoTimer); ohnoTimer = null }
      timers.clear()
      if (ohnoContainer) { ohnoContainer.remove(); ohnoContainer = null }
    }

    function ensureOhnoContainer() {
      if (ohnoContainer) return ohnoContainer
      ohnoContainer = document.createElement('div')
      ohnoContainer.style.cssText = [
        'position:fixed', 'top:88px', 'right:20px', 'z-index:2147483645',
        'display:flex', 'flex-direction:column', 'gap:6px', 'align-items:flex-end',
        'pointer-events:none',
      ].join(';')
      document.body.append(ohnoContainer)
      return ohnoContainer
    }

    function renderOhnoTimers() {
      const now = Date.now()
      for (const [sid, entry] of timers.entries()) {
        if (entry.awayUntil <= now) timers.delete(sid)
      }
      if (timers.size === 0) { clearAllOhno(); return }
      const box = ensureOhnoContainer()
      const href = typeof window !== 'undefined' && window.location ? String(window.location.href || '') : ''
      box.textContent = ''

      for (const entry of timers.values()) {
        const rem = Math.max(1, Math.ceil((entry.awayUntil - now) / 1000))
        const m = Math.floor(rem / 60)
        const s = String(rem % 60).padStart(2, '0')
        const isCurrent = entry.sessionId && href.includes(entry.sessionId)
        const pill = document.createElement('div')
        pill.setAttribute('role', 'status')
        pill.style.cssText = [
          'padding:8px 13px', 'border-radius:12px',
          'background:rgba(30,27,36,0.94)', 'color:#fde68a',
          isCurrent ? 'border:1.5px solid rgba(251,191,36,0.9)' : 'border:1px solid rgba(251,191,36,0.38)',
          'box-shadow:0 10px 24px rgba(0,0,0,0.42)',
          'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
          'font-size:12.5px', 'font-weight:600', 'pointer-events:none',
        ].join(';')
        const tag = entry.label ? `[${entry.label}] ` : ''
        const hint = isCurrent ? '（当前窗口）' : ''
        pill.textContent = entry.kind === 'toilet'
          ? `${tag}🚽 对方正在上厕所（还剩 ${m}:${s}）${hint}`
          : `${tag}👖 对方去收拾卫生换裤子了（还剩 ${m}:${s}）${hint}`
        box.append(pill)
      }
    }

    function renderOhno(ev) {
      const sid = ev.sessionId || '_default'
      if (ev.clear) {
        if (ev.sessionId) { timers.delete(sid); renderOhnoTimers() }
        else clearAllOhno()
        return
      }
      const remSec = Math.max(1, Number(ev.remainingSec ?? 180))
      const awayUntil = Number(ev.awayUntil) > Date.now() ? Number(ev.awayUntil) : Date.now() + remSec * 1000
      timers.set(sid, {
        sessionId: sid,
        label: ev.sessionLabel || (sid !== '_default' ? sid.slice(-6) : ''),
        kind: ev.kind || 'cleanup',
        awayUntil,
      })
      renderOhnoTimers()
      if (!ohnoTimer) ohnoTimer = setInterval(renderOhnoTimers, 1000)
    }

    return {
      name: PACKAGE_NAME,
      inject: ['remote'],
      async apply(ctx) {
        const remote = ctx.get('remote')
        if (!remote) return
        try {
          await remote.$mount({ package: PACKAGE_NAME, descriptors: DESCRIPTORS })
        } catch {
          return
        }
        const api = ctx.get(`remote.${SERVICE_NAME}`)
        if (!api) return

        const controller = new AbortController()
        let disposed = false
        ctx.effect(() => () => {
          disposed = true
          controller.abort()
          clearLag()
          clearAllOhno()
        })

        ;(async () => {
          while (!disposed) {
            try {
              const res = await api.poll(controller.signal)
              if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
                if (!disposed) await new Promise((r) => setTimeout(r, 800))
                continue
              }
              const ev = res && typeof res === 'object' && 'ok' in res ? res.value : res
              if (!ev) {
                if (!disposed) await new Promise((r) => setTimeout(r, 150))
                continue
              }
              if (ev.channel === 'lag') renderLag(ev)
              else if (ev.channel === 'ohno') renderOhno(ev)
            } catch {
              if (!disposed) await new Promise((r) => setTimeout(r, 800))
            }
          }
        })()
      },
    }
  },
})
