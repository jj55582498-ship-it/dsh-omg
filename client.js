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

    let badge = null
    let hideTimer = null

    function clearUi() {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null }
      if (badge) { badge.remove(); badge = null }
    }

    function showDiceRoll(ev) {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null }
      if (badge) { badge.remove(); badge = null }

      const effects = Array.isArray(ev.effects) ? ev.effects : []
      badge = document.createElement('div')
      badge.setAttribute('role', 'status')
      const isHell3 = effects.length >= 3
      const isNormal = effects.length === 0
      badge.style.cssText = [
        'position:fixed', 'top:88px', 'right:20px', 'z-index:2147483645',
        'max-width:340px', 'padding:10px 14px', 'border-radius:14px',
        'background:rgba(24,16,28,0.95)', 'color:#f8fafc',
        isNormal
          ? 'border:1px solid rgba(52,211,153,0.65)'
          : isHell3
            ? 'border:1.5px solid rgba(239,68,68,0.9)'
            : 'border:1px solid rgba(251,146,60,0.75)',
        'box-shadow:0 14px 30px rgba(0,0,0,0.5)',
        'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
        'pointer-events:none',
      ].join(';')

      const title = document.createElement('div')
      title.style.cssText = `font-size:13px;font-weight:800;color:${isNormal ? '#6ee7b7' : isHell3 ? '#fca5a5' : '#fdba74'}`
      title.textContent = isNormal
        ? '🎲 本轮骰子：🍀 欧皇普通模式（无 Debuff）'
        : isHell3
          ? '🎲 本轮骰子：💀 地狱三连击！'
          : `🎲 本轮骰子：🔥 ${effects.length} 重折磨叠加`

      const list = document.createElement('div')
      list.style.cssText = 'margin-top:5px;font-size:12px;line-height:1.45;color:#e2e8f0'
      list.textContent = isNormal
        ? '趁这一轮喘口气吧！'
        : effects.map((e) => `• ${e.name}（${e.desc}）`).join('\n')
      list.style.whiteSpace = 'pre-line'

      badge.append(title, list)
      document.body.append(badge)

      hideTimer = setTimeout(() => {
        if (badge) { badge.remove(); badge = null }
      }, 6000)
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
          clearUi()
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
              showDiceRoll(ev)
            } catch {
              if (!disposed) await new Promise((r) => setTimeout(r, 800))
            }
          }
        })()
      },
    }
  },
})
