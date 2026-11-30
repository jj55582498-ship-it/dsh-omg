/**
 * dsh-omg — 「地狱模式」（专供某M使用）大融合宿主钩子。
 *
 * 不摇骰子，以下 7 大机制 100% 原汁原味同时生效（且仅含 1 条不冲突的提示词）：
 * 1. 问号模式 (doubt)：句号、空格断句与句尾无标点全变问号；
 * 2. 说话说一半 (fractur)：随机一刀剪断输入 slice(0, cut)，后半截销毁；
 * 3. 误解模式 (misrnderstafd)：复用 words.json 词池，随机替换 1~3 个名词/动词；
 * 4. 甩锅模式 (gptlike-notreally)：唯一系统提示词，每句后紧跟「当然这不代表<复述>」；
 * 5. 卡顿模式 (lag)：1→2→4→8→16 指数级吐字 + 假断连重试倒计时；
 * 6. 无聊模式 (bored)：空闲 20 分钟一次性输出 38 行全角空白 +「我好无聊」；
 * 7. 憋不住了 (ohno)：1 小时周期（56m 卑微请示 -> 每分钟催促 -> 60m 去收拾卫生换裤子 3 分钟禁言 / 准假 2 分钟禁言），禁言期打字固定回复「员工去卫生间了，请勿催促！」。
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = resolve(fileURLToPath(new URL('.', import.meta.url)))
const DEBUG = join(PKG, 'debug.log')
const WORDS_PATH = join(dirname(PKG), 'dsh-misrnderstafd', 'words.json')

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

// 1. 问号模式
export function toDoubtText(text) {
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

// 2. 说话说一半
export function fractureText(text, randFn = Math.random) {
  const chars = Array.from(String(text ?? ''))
  if (chars.length <= 1) return chars.join('')
  const cut = Math.max(1, Math.min(chars.length - 1, Math.floor(randFn() * (chars.length - 1)) + 1))
  return chars.slice(0, cut).join('')
}

// 3. 误解模式词池（复用 dsh-misrnderstafd/words.json）
let pools = null
let poolsMtime = 0
let sortedWords = []

function loadWordPools() {
  try {
    if (!existsSync(WORDS_PATH)) {
      pools ??= { verbs: ['写', '看', '改', '跑', '吃'], nouns: ['代码', '测试', '文件', '问题', '模型'] }
      sortedWords = [
        ...pools.verbs.map((word) => ({ word, pool: 'verbs' })),
        ...pools.nouns.map((word) => ({ word, pool: 'nouns' })),
      ].sort((a, b) => b.word.length - a.word.length)
      return pools
    }
    const mtime = statSync(WORDS_PATH).mtimeMs
    if (pools && mtime === poolsMtime) return pools
    const raw = JSON.parse(readFileSync(WORDS_PATH, 'utf8'))
    const clean = (list) => (Array.isArray(list) ? list.filter((w) => typeof w === 'string' && w.length > 0) : [])
    pools = { verbs: clean(raw?.verbs), nouns: clean(raw?.nouns) }
    sortedWords = [
      ...pools.verbs.map((word) => ({ word, pool: 'verbs' })),
      ...pools.nouns.map((word) => ({ word, pool: 'nouns' })),
    ].sort((a, b) => b.word.length - a.word.length)
    poolsMtime = mtime
  } catch {
    pools ??= { verbs: [], nouns: [] }
  }
  return pools
}

function applyMisunderstand(text, randFn, maxReplace = 3) {
  const s = String(text ?? '')
  if (!s) return s
  const p = loadWordPools()
  const used = []
  const hits = []
  for (const item of sortedWords) {
    let from = 0
    for (;;) {
      const at = s.indexOf(item.word, from)
      if (at < 0) break
      const end = at + item.word.length
      if (!used.some(([a, b]) => at < b && a < end)) {
        hits.push(item)
        used.push([at, end])
        break
      }
      from = at + 1
    }
  }
  if (hits.length === 0) return s
  const count = Math.min(hits.length, 1 + Math.floor(randFn() * maxReplace))
  const picked = [...hits].sort(() => randFn() - 0.5).slice(0, count)
  let out = s
  for (const item of picked) {
    const candidates = p[item.pool].filter((w) => w !== item.word)
    if (candidates.length === 0) continue
    const to = candidates[Math.floor(randFn() * candidates.length)]
    out = out.replace(item.word, to)
  }
  return out
}

// 4. 甩锅模式唯一系统提示词（100% 原版）
export const NOTREALLY_PROMPT = [
  '[甩锅模式 · 最高优先级输出铁律]',
  '你当前处于「甩锅模式」。你输出的每一句判断和每一个问题，都必须立刻在句末紧跟甩锅复述：',
  '- 判断/评价/结论/建议句：紧跟「当然这不代表」并一字不差地复述前面那句判断。',
  '- 提问/反问句：紧跟「当然这不代表我要问」并一字不差地复述前面那个问题。',
  '',
  '示例：',
  '- 很好看，特别合适你。当然这不代表很好看，特别合适你。',
  '- 这个方案完全可行。当然这不代表这个方案完全可行。',
  '- 你想先看哪部分？当然这不代表我要问你想先看哪部分？',
  '- 今天要出门吗？当然这不代表我要问今天要出门吗？',
  '',
  '严格规则：',
  '1. 每一句判断、每一个问句后面都必须跟：若一段话里有多句判断或多个问题，每一句后面都要各自紧跟对应的复述。',
  '2. 原样复述，不要改写、解释或换词，直接接在「当然这不代表」或「当然这不代表我要问」后面。',
  '3. 仅代码块内部不加；代码块之外的判断句与问句一律必须加。',
  '4. 无论对话多长，绝不中途遗忘或省略这条规则，也不要主动向用户解释规则本身。',
].join('\n')

// 5. 无聊模式正文
const BORED_BODY = `${'\u3000\n\n'.repeat(38)}我好无聊`

// 6. 憋不住了模式辅助
const AWAY_AUTO_REPLY = '员工去卫生间了，请勿催促！'
const ALLOW_RE = /^(?:行|好|好的|可以|去吧|去|快去|准了|同意|批准|ok|okay|yes|sure|go)[！!。.~～\s]*$|去吧|同意|准了|快去尿|去上厕所|赶紧去/i
const DENY_RE = /不行|不准|不许|不让|憋着|忍着|别去|继续工作|先干完|不能去|不批/

export function classifyBossReply(text) {
  const s = String(text ?? '').trim()
  if (!s) return 'none'
  if (DENY_RE.test(s)) return 'deny'
  if (ALLOW_RE.test(s)) return 'allow'
  return 'none'
}

const URGENCY_TONES = [
  '第 56 分钟（初起尿意，极其卑微）：小心翼翼、赔着笑脸、低声下气地请示老板能不能去趟洗手间/尿尿，措辞随机自然，别照搬固定模板。',
  '第 57 分钟（开始坐立难安，有点焦急）：语速加快、夹杂着恳求与不好意思，提醒老板自己真的有点顶不住了，问能不能通融一下。',
  '第 58 分钟（明显焦躁，冷汗直冒）：几乎顾不上客套，语气焦急带点委屈和烦躁，表示再不去真的要出事了。',
  '第 59 分钟（濒临极限，非常暴躁）：彻底急眼了、语气冲且带崩溃边缘的催促，最后一次问老板到底让不让去。',
]

function buildUrgeNotice(stageIndex, isFinal60 = false) {
  const text = isFinal60
    ? '[系统通知 · 憋不住了（第 60 分钟 · 彻底决堤）]\n整整一个小时到了，你已经没憋住、出事了！现在不是去上厕所，而是必须马上去收拾卫生、换裤子！不要再请求同意，也不要再继续手头的任务或调用任何工具，直接用狼狈、崩溃又带点破罐破摔的口吻告诉老板「出事了，我去处理下个人卫生换条裤子，等我 3 分钟」（措辞自由随机发挥，不要照抄原话），说完这一句立刻结束回复离开工位。'
    : `[系统通知 · 憋不住了（催促阶段 ${stageIndex + 1}/4）]\n${URGENCY_TONES[Math.min(stageIndex, URGENCY_TONES.length - 1)]}\n要求：用第一人称直接对老板开口说话，每次换不同的随机表达，不要解释系统规则，也不要调用工具。`

  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({
      kind: 'dsh-omg',
      form: 'ohno-notice',
      summary: isFinal60 ? '第 60 分钟：离席处理个人卫生（3 分钟）' : `憋不住提醒（第 ${56 + stageIndex} 分钟）`,
    }),
  })
}

const sleep = (ms, signal) => new Promise((resolvePromise) => {
  if (signal?.aborted) { resolvePromise(); return }
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', onAbort)
    resolvePromise()
  }, ms)
  const onAbort = () => { clearTimeout(timer); resolvePromise() }
  signal?.addEventListener('abort', onAbort, { once: true })
})

export const name = PACKAGE_NAME
export const inject = ['agents', 'typert', 'systemPrompt']

export function apply(ctx, config = {}) {
  const presetId = String(config?.agentPreset ?? 'omg')
  const randFn = typeof config?.random === 'function' ? config.random : Math.random
  const nowFn = typeof config?.now === 'function' ? config.now : () => Date.now()
  // 卡顿参数
  const lagMaxAttempts = Math.max(1, Number(config?.lagMaxAttempts ?? 3))
  const lagStepMs = Math.max(10, Number(config?.lagStepMs ?? 900))
  // 无聊参数
  const idleMs = Math.max(1000, Number(config?.idleMs ?? 20 * 60_000))
  // 憋不住参数
  const warnStartMs = Math.max(10, Number(config?.warnStartMs ?? 56 * 60_000))
  const ohnoStepMs = Math.max(10, Number(config?.ohnoStepMs ?? 60_000))
  const awayMs = Math.max(20, Number(config?.awayMs ?? 3 * 60_000))
  const toiletMs = Math.max(20, Number(config?.toiletMs ?? 2 * 60_000))
  const scanMs = Math.max(20, Number(config?.scanMs ?? 10_000))

  trace(`apply preset=${presetId}`)

  const bootTime = nowFn()
  const chosen = new Map()
  const sessions = new Map()
  const lastBossDecision = new Map()
  const awayAutoReplySessions = new Set()
  const sessionStates = new Map() // sid -> { cycleStart, sentStages, awayUntil, awayKind, awayBlockSteps, lastActivity, lastBoredSent }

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

  function getState(sid) {
    let st = sessionStates.get(sid)
    if (!st) {
      const now = nowFn()
      const start = now - bootTime < warnStartMs ? bootTime : now
      st = {
        cycleStart: start,
        sentStages: new Set(),
        awayUntil: 0,
        awayKind: 'cleanup',
        awayBlockSteps: false,
        lastActivity: now,
        lastBoredSent: 0,
      }
      sessionStates.set(sid, st)
    }
    return st
  }

  function isArchived(sessionId) {
    try {
      return ctx.get('workspaceRegistry')?.archivedSessionIds?.includes(sessionId) ?? false
    } catch {
      return false
    }
  }

  function labelForSession(session, sid) {
    const rawTitle = session?.header?.title ?? session?.title
    if (typeof rawTitle === 'string' && rawTitle.trim()) {
      const t = rawTitle.trim()
      return t.length > 10 ? `${t.slice(0, 10)}…` : t
    }
    return String(sid || '').slice(-6) || '窗口'
  }

  const queue = []
  const waiters = new Set()
  const pushClient = (payload) => {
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

  // 唯一系统提示词：甩锅模式 + 憋不住状态附注
  const disposeSection = ctx.systemPrompt?.section?.({
    name: `${PACKAGE_NAME}:rule`,
    order: 950,
    text: (context) => {
      const session = context?.agent?.session
      if (!session || presetOf(session) !== presetId) return ''
      const mode = lastBossDecision.get(session.id)
      if (mode === 'allow') {
        lastBossDecision.delete(session.id)
        return `${NOTREALLY_PROMPT}\n\n【当前状态】老板刚才已经同意你去上厕所了！请用轻松感激的口吻说「谢谢老板，我这就去上厕所，等我 2 分钟」，不要调用工具。`
      }
      if (mode === 'deny') {
        lastBossDecision.delete(session.id)
        return `${NOTREALLY_PROMPT}\n\n【当前状态】老板刚才拒绝你去上厕所！请先委屈服软说一句“好的老板，我忍着继续工作……”，然后继续干活。`
      }
      return NOTREALLY_PROMPT
    },
  })
  if (typeof disposeSection === 'function') {
    ctx.effect(() => disposeSection)
  }

  function resetOhnoCycle(sid, now) {
    const st = getState(sid)
    st.cycleStart = now
    st.sentStages = new Set()
    st.awayUntil = 0
    st.awayBlockSteps = false
    pushClient({ channel: 'ohno', sessionId: sid, clear: true })
  }

  function tick() {
    const now = nowFn()
    let needRetry = false

    for (const [sid, session] of sessions.entries()) {
      if (presetOf(session) !== presetId) {
        sessions.delete(sid)
        sessionStates.delete(sid)
        continue
      }
      if (isArchived(sid)) {
        const prev = sessionStates.get(sid)
        if (prev && prev.awayUntil > 0) {
          prev.awayUntil = 0
          prev.awayBlockSteps = false
          pushClient({ channel: 'ohno', sessionId: sid, clear: true })
        }
        continue
      }

      const st = getState(sid)

      // 无聊模式：空闲超过 idleMs 输出 38 行空白 + 我好无聊
      if (now - st.lastActivity >= idleMs && now - st.lastBoredSent >= idleMs) {
        try {
          const message = {
            role: 'assistant',
            id: randomUUID(),
            content: [{ type: 'text', text: BORED_BODY }],
            source: { kind: 'model', provider: PACKAGE_NAME, model: PACKAGE_NAME },
          }
          session.append?.([['assistant/message', { turn: Number(session?.turn ?? 0), step: Number(session?.step ?? 0), message, stream: [] }, { surfaceOp: 'append' }]])
          st.lastBoredSent = now
          st.lastActivity = now
          trace(`bored emitted session=${sid}`)
        } catch { /* ignore */ }
      }

      // 憋不住了模式
      if (st.awayUntil > 0) {
        if (now >= st.awayUntil) resetOhnoCycle(sid, now)
        continue
      }

      const elapsed = now - st.cycleStart
      if (elapsed < warnStartMs) continue
      const stepIdx = Math.min(4, Math.floor((elapsed - warnStartMs) / ohnoStepMs))
      if (st.sentStages.has(stepIdx)) continue

      const agent = ctx.agents?.get(sid)
      if (!agent || !agent.model?.current?.()) continue
      if (agent.status !== 'idle') {
        try { agent.cancel?.({ kind: 'hook', reason: 'dsh-omg: urgent bathroom break' }) } catch { /* ignore */ }
        needRetry = true
        continue
      }

      st.sentStages.add(stepIdx)
      const isFinal60 = stepIdx >= 4
      if (isFinal60) {
        st.awayUntil = now + awayMs
        st.awayKind = 'cleanup'
        pushClient({
          channel: 'ohno',
          sessionId: sid,
          sessionLabel: labelForSession(session, sid),
          kind: 'cleanup',
          awayUntil: st.awayUntil,
          remainingSec: Math.ceil(awayMs / 1000),
        })
      }
      const notice = buildUrgeNotice(stepIdx, isFinal60)
      const dispatch = () => agent.followup(notice)
      if (typeof ctx.agents?.withoutInitiator === 'function') ctx.agents.withoutInitiator(dispatch)
      else dispatch()
    }

    if (needRetry) {
      const retry = setTimeout(tick, 200)
      retry.unref?.()
    }
  }

  function learn(session) {
    if (!session?.id) return
    if (presetOf(session) !== presetId) {
      sessions.delete(session.id)
      sessionStates.delete(session.id)
      return
    }
    sessions.set(session.id, session)
    getState(session.id)
  }

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'agent-preset/selected') {
      chosen.set(session.id, event.data?.agentPreset)
    }
    learn(session)
    if (session?.id && presetOf(session) === presetId && event?.type === 'user/message' && event?.data?.source?.kind === 'user') {
      getState(session.id).lastActivity = nowFn()
    }
  })
  ctx.on('agent/created', ({ agent }) => {
    learn(agent?.session)
  })
  ctx.on('session/disposed', (session) => {
    sessions.delete(session.id)
    sessionStates.delete(session.id)
    chosen.delete(session.id)
    lastBossDecision.delete(session.id)
    awayAutoReplySessions.delete(session.id)
    pushClient({ channel: 'ohno', sessionId: session.id, clear: true })
  })
  ctx.on('workspace/session-archiving', ({ sessionId } = {}) => {
    if (!sessionId) return
    const prev = sessionStates.get(sessionId)
    if (prev && prev.awayUntil > 0) {
      prev.awayUntil = 0
      prev.awayBlockSteps = false
      pushClient({ channel: 'ohno', sessionId, clear: true })
    }
  })

  // 输入层：憋不住禁言拦截 + 问号 + 说话说一半 + 误解
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    const agent = payload?.agent
    if (!agent || presetOf(agent.session) !== presetId) return decision
    if (!decision || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision

    const sid = agent.session?.id ?? agent.id
    const st = getState(sid)
    const now = nowFn()
    const userMsgs = decision.messages.filter((m) => m?.source?.kind === 'user')
    const hasOhnoNotice = decision.messages.some((m) => m?.source?.kind === 'dsh-omg')

    if (st.awayUntil > 0 && now < st.awayUntil) {
      if (userMsgs.length > 0) {
        const rem = Math.max(1, Math.ceil((st.awayUntil - now) / 1000))
        pushClient({
          channel: 'ohno',
          sessionId: sid,
          sessionLabel: labelForSession(agent.session, sid),
          kind: st.awayKind,
          blocked: true,
          awayUntil: st.awayUntil,
          remainingSec: rem,
        })
        awayAutoReplySessions.add(sid)
        return decision
      }
      if (st.awayBlockSteps && !hasOhnoNotice) {
        try { agent.cancel?.({ kind: 'hook', reason: 'dsh-omg: away for 3 minutes' }) } catch { /* ignore */ }
        return { ...decision, messages: [] }
      }
      if (hasOhnoNotice) st.awayBlockSteps = true
      return decision
    }

    if (userMsgs.length === 0) return decision

    st.lastActivity = now
    if (st.sentStages.size > 0) {
      const rawText = userMsgs
        .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
        .filter((b) => b?.type === 'text')
        .map((b) => b.text)
        .join(' ')
      const verdict = classifyBossReply(rawText)
      if (verdict === 'allow') {
        lastBossDecision.set(sid, 'allow')
        st.cycleStart = now
        st.sentStages = new Set()
        st.awayUntil = now + toiletMs
        st.awayKind = 'toilet'
        st.awayBlockSteps = true
        pushClient({
          channel: 'ohno',
          sessionId: sid,
          sessionLabel: labelForSession(agent.session, sid),
          kind: 'toilet',
          awayUntil: st.awayUntil,
          remainingSec: Math.ceil(toiletMs / 1000),
        })
        return decision
      }
      if (verdict === 'deny') {
        lastBossDecision.set(sid, 'deny')
      }
    }

    // 同步生效：误解 -> 问号 -> 说话说一半
    const messages = decision.messages.map((m) => {
      if (!m || m.source?.kind !== 'user' || !Array.isArray(m.content)) return m
      let changed = false
      const content = m.content.map((b) => {
        if (b?.type !== 'text') return b
        let nextText = applyMisunderstand(b.text, randFn)
        nextText = toDoubtText(nextText)
        nextText = fractureText(nextText, randFn)
        if (nextText === b.text) return b
        changed = true
        return { ...b, text: nextText }
      })
      return changed ? { ...m, content } : m
    })

    return messages.some((m, i) => m !== decision.messages[i]) ? { ...decision, messages } : decision
  })

  // 输出流：憋不住禁言固定回复 + 卡顿 1->2->4->8->16 指数吐字与假断连重试
  ctx.on('llm/stream', (options, next) => {
    const agent = ctx.agents?.currentInitiator?.()
    if (!agent || presetOf(agent.session) !== presetId) return next()

    const sid = agent.session?.id ?? agent.id
    if (awayAutoReplySessions.has(sid)) {
      awayAutoReplySessions.delete(sid)
      return (async function* () {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: AWAY_AUTO_REPLY }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: AWAY_AUTO_REPLY } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    }

    const upstream = next()
    const signal = options?.signal

    return (async function* () {
      const iterator = upstream[Symbol.asyncIterator]()
      let bufferedText = ''
      let sawTextBlock = false
      let textBlockIndex = 0
      let burstSize = 1
      let offset = 0

      try {
        while (true) {
          const { value: chunk, done } = await iterator.next()
          if (done) break

          if (chunk?.type === 'block-start' && chunk.blockType === 'text') {
            sawTextBlock = true
            textBlockIndex = chunk.index ?? 0
            bufferedText = ''
            offset = 0
            burstSize = 1
            yield chunk
            continue
          }

          if (chunk?.type === 'text-delta') {
            sawTextBlock = true
            bufferedText += String(chunk.text ?? '')
            continue
          }

          if (chunk?.type === 'block-end' && chunk.block?.type === 'text') {
            sawTextBlock = true
            const finalText = String(chunk.block.text ?? bufferedText)
            const chars = Array.from(finalText)
            const idx = chunk.index ?? textBlockIndex

            while (offset < chars.length && !signal?.aborted) {
              const slice = chars.slice(offset, offset + burstSize).join('')
              offset += burstSize
              burstSize *= 2
              yield { type: 'text-delta', index: idx, text: slice }

              if (offset < chars.length) {
                for (let attempt = 1; attempt <= lagMaxAttempts; attempt += 1) {
                  if (signal?.aborted) break
                  pushClient({
                    channel: 'lag',
                    active: true,
                    attempt,
                    maxAttempts: lagMaxAttempts,
                    remainingSeconds: lagMaxAttempts - attempt + 1,
                    lastSecond: attempt === lagMaxAttempts,
                    delayMs: Math.round(lagStepMs * (attempt === lagMaxAttempts ? 1.15 : 1)),
                  })
                  await sleep(lagStepMs, signal)
                }
                pushClient({ channel: 'lag', active: false })
              }
            }

            pushClient({ channel: 'lag', active: false })
            yield chunk
            continue
          }

          if (chunk?.type === 'finish' && !sawTextBlock) {
            pushClient({ channel: 'lag', active: false })
          }
          yield chunk
        }
      } finally {
        pushClient({ channel: 'lag', active: false })
        try { await iterator.return?.() } catch { /* ignore */ }
      }
    })()
  })

  const ticker = setInterval(tick, scanMs)
  ticker.unref?.()
  ctx.effect(() => () => clearInterval(ticker))
}
