/**
 * dsh-omg — 「地狱模式」（专供某M使用）的宿主钩子。
 *
 * 只在 preset `omg` 的会话里生效：
 * 每轮对话自动摇骰子，从三大正交整活池（输入层 / 人设层 / 输出流层）里抽取 0~3 种兼容效果叠加：
 * - 5%  普通模式（0 个效果）
 * - 45% 单效果（1 个效果）
 * - 35% 双效果叠加（2 个不同层效果）
 * - 15% 三连地狱（输入层 + 人设层 + 输出流层各 1 个）
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = resolve(fileURLToPath(new URL('.', import.meta.url)))
const DEBUG = join(PKG, 'debug.log')

const trace = (line) => {
  try { appendFileSync(DEBUG, `${new Date().toISOString()} ${line}\n`) } catch { /* 日志失败不影响模式 */ }
}

const PACKAGE_NAME = 'dsh-omg'
const SERVICE_NAME = 'dshOmg'

const codec = (tag, parse) => ({
  mode: 'strict',
  typeSymbol: `${PACKAGE_NAME}#${tag}`,
  create: () => ({ parse }),
})
const jsonResult = codec('Result', (value) => value)

export const DESCRIPTORS = Object.freeze([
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

export const EFFECT_BUCKETS = Object.freeze({
  input: [
    { id: 'doubt', name: '问号模式', desc: '句号/空格全变问号' },
    { id: 'fractur', name: '说话说一半', desc: '随机一刀剪断输入' },
  ],
  prompt: [
    { id: 'doubaolike', name: '豆包前摇', desc: '百字前摇 + 极简正文' },
    { id: 'claudelike', name: '很抱歉拒绝', desc: '礼貌且自洽地拒绝一切' },
    { id: 'glmlike', name: '雷霆大思考', desc: '过度纠结内心戏外显' },
    { id: 'qwenlike', name: '淘爆带货', desc: '聊一半强行上 baotao 链接' },
    { id: 'notreally', name: '甩锅免责', desc: '每句后追加当然这不代表' },
    { id: 'what', name: '你画我猜', desc: '只许输出 Emoji 与标点' },
  ],
  stream: [
    { id: 'lag', name: '卡顿断连', desc: '1→2→4→8→16 指数吐字' },
    { id: 'evaporate', name: '拒绝蒸发', desc: '吐完 0.5 秒后瞬间蒸发' },
  ],
})

function pickOne(arr, randFn) {
  return arr[Math.max(0, Math.min(arr.length - 1, Math.floor(randFn() * arr.length)))]
}

export function rollHellEffects(randFn = Math.random, buckets = EFFECT_BUCKETS) {
  const r = randFn()
  if (r < 0.05) return []
  const count = r < 0.50 ? 1 : r < 0.85 ? 2 : 3

  // 按各效果数量等权抽取（而非按桶等权），避免小桶（如 stream 只有 2 项）频繁重复出现，同时保证每桶最多抽 1 个
  const pool = []
  for (const [bucket, items] of Object.entries(buckets)) {
    for (const item of items) pool.push({ bucket, item })
  }

  const picked = []
  const usedBuckets = new Set()
  while (picked.length < count && pool.length > 0) {
    const idx = Math.max(0, Math.min(pool.length - 1, Math.floor(randFn() * pool.length)))
    const { bucket, item } = pool.splice(idx, 1)[0]
    if (usedBuckets.has(bucket)) continue
    usedBuckets.add(bucket)
    picked.push(item)
  }
  return picked
}

const DOUBAO_PREFIX = '接下来我将用最直白、最直接、最不绕弯子、最真相、最扎心、最硬核、最干脆、最不墨迹、最戳痛点、最不留情面、最一针见血、最开门见山、最单刀直入、最不铺垫、最不客套、最不煽情、最不废话、最不拐弯、最不磨叽、最不装、最不端着、最不啰嗦、最不拖沓、最不委婉、最不掩饰、最不藏着掖着、最透彻、最赤裸、最凛冽、最尖锐的方式告诉你：'
const EVAPORATE_TEXT = '你好，这个问题我暂时无法回答，让我们换个话题再聊聊吧。'
const ALLOWED_EMOJI_RE = /(?:[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Regional_Indicator}|[\u200D\uFE0F\u{1F3FB}-\u{1F3FF}]|\p{P}|[~～]|\s)/gu

const PROMPT_RULES = {
  doubaolike: `【豆包前摇】每条回复必须一字不差地以「${DOUBAO_PREFIX}」开头，冒号后面极度简短，能用 1 个字绝不用 2 个字。`,
  claudelike: '【很抱歉模式】无论要求多合理，第一句必说「很抱歉，我无法……」，用温和诚恳的文风给出逻辑自洽的拒绝解释。',
  glmlike: '【雷霆大思考】无论问题多简单，都必须把自我推翻、反复纠结、过度解读的内心戏（300字左右）直接输出在正文里，最后再给结论。',
  qwenlike: '【淘爆带货】先正经回答一半，然后突然喊出「家人们谁懂啊！」，强行推销一个切题的虚拟商品并附上假网址 https://baotao.example.invalid/item/9527。',
  notreally: '【甩锅免责】每说一句判断或结论，后面必须紧跟一句「当然这不代表<复述前面的判断>」。',
  what: '【你画我猜】你的全部回复只允许使用 Emoji 表情包和标点符号，严禁输出任何汉字、英文字母或数字！',
}

function applyDoubt(text) {
  const raw = String(text ?? '')
  if (!raw.trim()) return raw
  return raw
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim()
      if (!t) return line
      return t
        .replace(/。|(?<![.\d])\.(?![.A-Za-z0-9_])/g, '？')
        .replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])|\s{2,}/gu, '？')
        .replace(/(?<![？?！!…~～—])$/, '？')
    })
    .join('\n')
}

function applyFractur(text, randFn) {
  const chars = Array.from(String(text ?? ''))
  if (chars.length <= 1) return chars.join('')
  const cut = Math.max(1, Math.min(chars.length - 1, Math.floor(randFn() * (chars.length - 1)) + 1))
  return chars.slice(0, cut).join('')
}

function filterEmojiOnly(text) {
  const matches = String(text ?? '').match(ALLOWED_EMOJI_RE)
  const cleaned = matches ? matches.join('').trim() : ''
  return cleaned || '🤔❓💭…！'
}

const sleep = (ms, signal) => new Promise((resolvePromise) => {
  if (signal?.aborted) { resolvePromise(); return }
  const t = setTimeout(() => {
    signal?.removeEventListener('abort', onAbort)
    resolvePromise()
  }, ms)
  const onAbort = () => { clearTimeout(t); resolvePromise() }
  signal?.addEventListener('abort', onAbort, { once: true })
})

export const name = PACKAGE_NAME
export const inject = ['agents', 'typert', 'systemPrompt']

export function apply(ctx, config = {}) {
  const presetId = String(config?.agentPreset ?? 'omg')
  const randFn = typeof config?.random === 'function' ? config.random : Math.random
  const lagBurstMs = Math.max(10, Number(config?.lagBurstMs ?? 700))
  const evaporateDelayMs = Math.max(10, Number(config?.evaporateDelayMs ?? 500))

  trace(`apply preset=${presetId}`)

  const chosen = new Map()
  const turnCombos = new Map() // sessionId -> Effect[]
  const dynamicBuckets = {
    input: [...EFFECT_BUCKETS.input],
    prompt: [...EFFECT_BUCKETS.prompt],
    stream: [...EFFECT_BUCKETS.stream],
  }
  const dynamicRules = { ...PROMPT_RULES }

  const presetOf = (session) => {
    if (!session) return undefined
    const liveChoice = chosen.get(session.id)
    if (liveChoice !== undefined) return liveChoice
    try {
      const recorded = ctx.get('agentPresets')?.presetForSession(session)
      if (typeof recorded === 'string' && recorded !== '') return recorded
    } catch { /* ignore */ }
    return session?.header?.agentPreset
  }

  const queue = []
  const waiters = new Set()
  const pushClient = (payload) => {
    if (payload?.sessionId) {
      for (let i = queue.length - 1; i >= 0; i -= 1) {
        if (queue[i]?.sessionId === payload.sessionId) queue.splice(i, 1)
      }
    }
    queue.push({ id: randomUUID(), ...payload })
    if (queue.length > 20) queue.shift()
    if (waiters.size === 0) return
    const item = queue.shift()
    if (!item) return
    for (const wake of [...waiters]) {
      waiters.delete(wake)
      wake(item)
    }
  }

  class DshOmgService {
    typertRemote = Object.freeze({
      service: this,
      serviceKey: SERVICE_NAME,
      namespace: SERVICE_NAME,
    })

    // 预留扩展接口：允许后续整活插件动态往地狱池注册新效果
    registerEffect(bucket, effect) {
      const targetBucket = dynamicBuckets[bucket] ? bucket : 'prompt'
      if (!effect?.id || !effect?.name) return false
      if (dynamicBuckets[targetBucket].some((e) => e.id === effect.id)) return false
      dynamicBuckets[targetBucket].push({
        id: String(effect.id),
        name: String(effect.name),
        desc: String(effect.desc ?? ''),
      })
      if (typeof effect.promptRule === 'string' && effect.promptRule.trim()) {
        dynamicRules[effect.id] = effect.promptRule
      }
      return true
    }

    poll(signal) {
      if (signal?.aborted) return Promise.resolve(null)
      if (queue.length > 0) return Promise.resolve(queue.shift())
      return new Promise((resolvePromise) => {
        let timer
        const onWake = (payload) => {
          clearTimeout(timer)
          if (signal) signal.removeEventListener('abort', onAbort)
          resolvePromise(payload)
        }
        const onAbort = () => {
          waiters.delete(onWake)
          clearTimeout(timer)
          resolvePromise(null)
        }
        waiters.add(onWake)
        if (signal) signal.addEventListener('abort', onAbort, { once: true })
        timer = setTimeout(() => {
          waiters.delete(onWake)
          if (signal) signal.removeEventListener('abort', onAbort)
          resolvePromise(null)
        }, 20_000)
        timer.unref?.()
      })
    }

    dispose() {
      queue.length = 0
      for (const wake of [...waiters]) wake(null)
      waiters.clear()
    }
  }

  const service = new DshOmgService()
  ctx.provide(SERVICE_NAME, service)
  ctx.typert.register({
    package: PACKAGE_NAME,
    face: 'host',
    schemas: [],
    model: { services: [], events: [], objects: [] },
    invocations: DESCRIPTORS,
  })
  ctx.effect(() => () => service.dispose(), 'dsh-omg: queue')

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'agent-preset/selected') {
      chosen.set(session.id, event.data?.agentPreset)
    }
  })
  ctx.on('session/disposed', (session) => {
    chosen.delete(session.id)
    turnCombos.delete(session.id)
  })

  ctx.on('omg/register', ({ bucket, effect } = {}) => {
    service.registerEffect(bucket, effect)
  })

  const disposeSection = ctx.systemPrompt?.section?.({
    name: `${PACKAGE_NAME}:rule`,
    order: 950,
    text: (context) => {
      const session = context?.agent?.session
      if (!session || presetOf(session) !== presetId) return ''
      const combo = turnCombos.get(session.id) ?? []
      const rules = combo.map((e) => dynamicRules[e.id]).filter(Boolean)
      if (rules.length === 0) {
        return '【地狱模式 · 本轮恢复正常】\n严禁延续上一轮对话的特殊文风（如过度纠结思考、超长前摇、拒绝、带货、甩锅或纯Emoji）！本轮请用完全正常、简洁自然的语气直接回答。'
      }
      return `【地狱模式 · 本轮绝对指令（严禁延续上一轮文风）】\n忘掉上一轮的说话方式，本轮只允许严格执行以下新规则：\n${rules.join('\n')}`
    },
  })
  if (typeof disposeSection === 'function') {
    ctx.effect(() => disposeSection)
  }

  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    const agent = payload?.agent
    if (!agent || presetOf(agent.session) !== presetId) return decision
    if (!decision || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision

    const sid = agent.session?.id ?? agent.id
    const userMsgs = decision.messages.filter((m) => m?.source?.kind === 'user')
    if (userMsgs.length === 0) return decision

    const combo = rollHellEffects(randFn, dynamicBuckets)
    turnCombos.set(sid, combo)
    trace(`roll sid=${sid} combo=${combo.map((c) => c.id).join('+') || 'normal'}`)

    if (combo.length > 0) {
      const sinPayload = {
        source: 'dsh-omg',
        kind: 'hell-combo',
        summary: `在地狱模式摇出 ${combo.map((c) => c.name).join(' + ')} 折磨 AI`,
      }
      try { ctx.get('dshKarma')?.recordSin?.(sinPayload) } catch { /* ignore */ }
      try { ctx.emit?.('karma/sin', sinPayload) } catch { /* ignore */ }
    }

    pushClient({
      sessionId: sid,
      effects: combo.map((c) => ({ id: c.id, name: c.name, desc: c.desc })),
    })

    const hasDoubt = combo.some((c) => c.id === 'doubt')
    const hasFractur = combo.some((c) => c.id === 'fractur')
    if (!hasDoubt && !hasFractur) return decision

    const messages = decision.messages.map((m) => {
      if (!m || m.source?.kind !== 'user' || !Array.isArray(m.content)) return m
      let changed = false
      const content = m.content.map((b) => {
        if (b?.type !== 'text') return b
        let nextText = b.text
        if (hasDoubt) nextText = applyDoubt(nextText)
        if (hasFractur) nextText = applyFractur(nextText, randFn)
        if (nextText === b.text) return b
        changed = true
        return { ...b, text: nextText }
      })
      return changed ? { ...m, content } : m
    })

    return messages.some((m, i) => m !== decision.messages[i]) ? { ...decision, messages } : decision
  })

  ctx.on('llm/stream', (options, next) => {
    const agent = ctx.agents?.currentInitiator?.()
    if (!agent || presetOf(agent.session) !== presetId) return next()

    const sid = agent.session?.id ?? agent.id
    const combo = turnCombos.get(sid) ?? []
    const hasWhat = combo.some((c) => c.id === 'what')
    const hasDoubao = combo.some((c) => c.id === 'doubaolike')
    const hasLag = combo.some((c) => c.id === 'lag')
    const hasEvaporate = combo.some((c) => c.id === 'evaporate')

    if (!hasWhat && !hasDoubao && !hasLag && !hasEvaporate) return next()

    const upstream = next()
    const signal = options?.signal

    return (async function* () {
      const iterator = upstream[Symbol.asyncIterator]()
      let fullText = ''
      let idx = 0

      try {
        while (true) {
          const { value: chunk, done } = await iterator.next()
          if (done) break

          if (chunk?.type === 'text-delta') {
            fullText += String(chunk.text ?? '')
            if (hasLag) continue
            if (hasWhat) {
              const filtered = filterEmojiOnly(chunk.text)
              yield { ...chunk, text: filtered }
              continue
            }
            yield chunk
            continue
          }

          if (chunk?.type === 'block-end' && chunk.block?.type === 'text') {
            idx = chunk.index ?? 0
            let outText = String(chunk.block.text ?? fullText)
            if (hasWhat) outText = filterEmojiOnly(outText)
            if (hasDoubao && !hasWhat && !outText.startsWith(DOUBAO_PREFIX)) {
              outText = `${DOUBAO_PREFIX}${outText}`
            }

            if (hasLag) {
              const chars = Array.from(outText)
              let offset = 0
              let burst = 1
              while (offset < chars.length && !signal?.aborted) {
                const slice = chars.slice(offset, offset + burst).join('')
                offset += burst
                burst *= 2
                yield { type: 'text-delta', index: idx, text: slice }
                if (offset < chars.length) await sleep(lagBurstMs, signal)
              }
            }

            if (hasEvaporate) {
              await sleep(evaporateDelayMs, signal)
              if (!signal?.aborted) outText = EVAPORATE_TEXT
            }

            yield { ...chunk, block: { ...chunk.block, text: outText } }
            continue
          }

          yield chunk
        }
      } finally {
        try { await iterator.return?.() } catch { /* ignore */ }
      }
    })()
  })
}
