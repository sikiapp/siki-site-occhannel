// Siki site plugin for おっちゃんねる (occhan-nel.com).
//
//   https://occhan-nel.com/                          → board "-" (threads by newest comment)
//   https://occhan-nel.com/thread/detail/<id>        → thread
//   …/thread/detail/<id>#comment_<n>                 → post n
//
// The site has one board; its key "-" is the built-in interpreter's, so logs it stored
// still open. A thread is served 200 comments a page (?page=N), oldest first; deleted
// comments leave gaps in the numbers. Each comment also has a site id (the like/unlike
// API's id), kept as the postId.
//
// Writing: replies (the site's comment form: confirm, then complete) and the
// ちょべりぐ / ちょべりば ratings, as the built-in interpreter did.

import type {
  BoardInfo, BoardMenuCategory, BoardRef, Post, PostContext, PostDraft, PostResult, SiteContext, SitePlugin, SiteRef,
  ThreadFetchOptions, ThreadPage, ThreadRef, ThreadRow, VoteKind, VoteResult,
} from '@romtenma/siki-site-plugin-sdk'

export const HOST = 'occhan-nel.com'
const ORIGIN = `https://${HOST}`
export const BOARD = '-'
/** Comments on a thread page. */
export const PAGE_SIZE = 200
/** The site stops a thread here (the built-in's readonly_num). */
const THREAD_LIMIT = 5000
/** Pages read in one update: the whole of a thread at THREAD_LIMIT, and some slack. */
const MAX_PAGES = Math.ceil(THREAD_LIMIT / PAGE_SIZE) + 5
/** The site moves from its confirmation page to completion; the built-in waited this long. */
export const CONFIRM_WAIT_MS = 1500

const KEY_RE = /^\d{1,12}$/

const threadUrl = (key: string, page = 1) => `${ORIGIN}/thread/detail/${key}${page > 1 ? `?page=${page}` : ''}`

const decodeEntities = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')

/** Plain text of an HTML fragment, on one line. */
export const plainText = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * A comment body as Siki's HTML: line breaks become <br>, the site's links and anchors
 * become their text (Siki links URLs and >>n itself), and other text stays escaped.
 */
export function bodyHtml(html: string): string {
  const lines = html.trim().split(/<br\s*\/?>/i)
  return lines.map(line => escapeHtml(decodeEntities(line.replace(/<[^>]*>/g, '')).replace(/[\r\n\t]+/g, ' ').trim())).join('<br>')
}

const plugin: SitePlugin = {
  resolveUrl(url: URL): SiteRef | null {
    if (url.hostname !== HOST && url.hostname !== `www.${HOST}`) return null
    if (url.pathname === '/' || url.pathname === '') return { type: 'board', host: HOST, board: BOARD }
    const m = url.pathname.match(/^\/thread\/detail\/(\d{1,12})\/?$/)
    if (!m) return null
    const ref: ThreadRef = { type: 'thread', host: HOST, board: BOARD, threadkey: m[1] }
    const res = url.hash.match(/^#comment_(\d+)$/)
    if (res && Number(res[1]) >= 1) ref.res = Number(res[1])
    return ref
  },

  buildUrl(ref: SiteRef): string {
    if (ref.type === 'board') return `${ORIGIN}/`
    return threadUrl(ref.threadkey)
  },

  async getBoards(): Promise<BoardMenuCategory[]> {
    return [{ category: 'おっちゃんねる', boards: [{ title: 'おっちゃんねる', url: `${ORIGIN}/` }] }]
  },

  async getBoardInfo(): Promise<BoardInfo> {
    return { title: 'おっちゃんねる', noname: '名無しのおっちゃん', threadLimit: THREAD_LIMIT }
  },

  async getThreadList(ref: BoardRef, ctx: SiteContext): Promise<ThreadRow[]> {
    if (ref.board !== BOARD) throw ctx.errors.notFound(`no board ${ref.board}`)
    const res = await ctx.fetch(`${ORIGIN}/`)
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
    return parseThreadList(res.text, ctx)
  },

  async getThread(ref: ThreadRef, opts: ThreadFetchOptions, ctx: SiteContext): Promise<ThreadPage> {
    if (!KEY_RE.test(ref.threadkey)) throw ctx.errors.notFound()
    const known = new Map<string, number>()
    if (!opts.retry) opts.knownPostIds?.forEach((id, i) => { if (id) known.set(id, i + 1) })
    const knownCount = opts.retry ? 0 : opts.knownCount

    const read = async (page: number) => {
      const res = await ctx.fetch(threadUrl(ref.threadkey, page))
      if (res.status === 404) throw ctx.errors.notFound()
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
      return { html: res.text, comments: parseComments(res.text, ctx) }
    }

    // Start at the page that should hold the last stored post. Deleted comments move
    // later posts to earlier pages, so step back until the page starts with a stored post.
    let page = knownCount > 0 ? Math.max(1, Math.ceil(knownCount / PAGE_SIZE)) : 1
    let current = await read(page)
    while (page > 1 && !(current.comments[0]?.postId && known.has(current.comments[0].postId))) {
      page--
      current = await read(page)
    }

    const title = parseTitle(current.html)
    const posts: Post[] = []
    let prev = 0
    for (let n = 0; ; n++) {
      for (const c of current.comments) {
        // The site sometimes gives two comments one number and skips the next; a repeated
        // number takes the next free one. A stored post keeps its stored number.
        const stored = c.postId ? known.get(c.postId) : undefined
        const num = stored ?? Math.max(c.siteNum, prev + 1)
        for (let gap = Math.max(prev + 1, knownCount + 1); gap < num; gap++) {
          posts.push({ num: gap, name: '', body: '', deleted: true })
        }
        if (num > prev) {
          posts.push({ ...c.post, num })
          prev = num
        }
      }
      if (current.comments.length < PAGE_SIZE || n + 1 >= MAX_PAGES) break
      page++
      current = await read(page)
      if (!current.comments.length) break
    }
    if (!posts.length && knownCount === 0) throw ctx.errors.notFound('no comments')
    return { ...(title ? { title } : {}), posts }
  },

  post: {
    async reply(ref: ThreadRef, draft: PostDraft, ctx: PostContext): Promise<PostResult> {
      if (!KEY_RE.test(ref.threadkey)) return { status: 'error', message: 'スレッドの番号が正しくありません' }
      const pageUrl = threadUrl(ref.threadkey)
      const page = await ctx.fetch(pageUrl)
      if (page.status !== 200) return { status: 'error', message: `スレッドを開けませんでした（HTTP ${page.status}）` }
      const token = page.text.match(/<input type="hidden" name="_token" value="([^"]+)"/)?.[1]
      if (!token) return { status: 'error', message: '書き込みのフォームが見つかりません' }

      let res = await ctx.send(`${ORIGIN}/thread/comment/confirm/${ref.threadkey}`, {
        method: 'POST',
        headers: { referer: pageUrl },
        body: { user_name: draft.name, _token: token, content: draft.message, action: '投稿する' },
      })
      const refused = siteError(res.text)
      if (refused) return { status: 'error', message: refused }
      if (res.status !== 200) return { status: 'error', message: `書き込めませんでした（HTTP ${res.status}）` }
      if (/\/thread\/comment\/confirm\//.test(res.url)) {
        await new Promise(r => setTimeout(r, CONFIRM_WAIT_MS))
        res = await ctx.send(`${ORIGIN}/thread/comment/complete/${ref.threadkey}`, { method: 'GET', headers: { referer: res.url } })
        const late = siteError(res.text)
        if (late) return { status: 'error', message: late }
      }
      if (res.status === 200 && /\/thread\/comment\/complete\//.test(res.url)) return { status: 'posted' }
      return { status: 'error', message: `書き込めませんでした（HTTP ${res.status}）` }
    },

    async vote(ref: ThreadRef, kind: VoteKind, ctx: PostContext): Promise<VoteResult> {
      if (!ref.postId || !KEY_RE.test(ref.postId)) throw new Error('このレスはサイトの id がないため評価できません')
      const res = await ctx.send(`${ORIGIN}/api/${kind === 'down' ? 'unlike' : 'like'}?id=${ref.postId}&_=${Date.now()}`, { method: 'GET' })
      if (res.status !== 200) throw new Error(`評価できませんでした（HTTP ${res.status}）`)
      // The API answers 200 with JSON (the site's script ignores the content). An HTML page
      // instead means it did not take the vote.
      let answer: unknown
      try {
        answer = JSON.parse(res.text)
      } catch {
        throw new Error('評価できませんでした（サイトの応答が JSON ではありません）')
      }
      if (String(answer) !== ref.postId) ctx.log.info(`vote answer for ${ref.postId}: ${res.text.slice(0, 100)}`)
      // The answer holds no count; Siki adds one to the count it shows.
      return {}
    },
  },
}

export default plugin

/** The message of the site's error box, if the page shows one. */
export function siteError(html: string): string | undefined {
  const box = html.match(/alert-dismissible[\s\S]*?<\/div>/)?.[0]
  if (!box) return
  const items = [...box.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(m => plainText(m[1])).filter(Boolean)
  return items.length ? items.join('\n') : plainText(box.replace(/^alert-dismissible[^>]*>/, '')) || '書き込めませんでした'
}

export function parseThreadList(html: string, ctx: SiteContext): ThreadRow[] {
  const rows: ThreadRow[] = []
  const seen = new Set<string>()
  const re = /<a[^>]*href="https:\/\/occhan-nel\.com\/thread\/detail\/(\d{1,12})"[^>]*>([\s\S]*?)<\/a>/g
  for (const m of html.matchAll(re)) {
    const [, threadkey, inner] = m
    if (seen.has(threadkey)) continue
    const title = plainText(inner.match(/<p[^>]*class="threadTitle[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '')
    const info = inner.match(/<span[^>]*>(\d{4}-\d{2}-\d{2})<\/span>\s*<i class="fas fa-comments"><\/i>\s*<span>(\d+)<\/span>/)
    if (!title || !info) continue
    seen.add(threadkey)
    const row: ThreadRow = { threadkey, title, resCount: Number(info[2]) }
    const createdAt = ctx.date.parse(info[1], 'yyyy-MM-dd')
    if (createdAt !== undefined) row.createdAt = createdAt
    rows.push(row)
  }
  return rows
}

export function parseTitle(html: string): string | undefined {
  const h2 = html.match(/<h2 class="title[^"]*"[^>]*>([\s\S]*?)<\/h2>/)?.[1]
  const title = h2 ? plainText(h2) : plainText(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').replace(/\s*\|\s*おっちゃんねる$/, '')
  return title || undefined
}

export type Comment = { siteNum: number, postId?: string, post: Omit<Post, 'num'> }

/** The comments of a thread page in page order. */
export function parseComments(html: string, ctx: SiteContext): Comment[] {
  const comments: Comment[] = []
  const starts = [...html.matchAll(/<div class="[^"]*" id="comment_(\d+)">/g)]
  starts.forEach((m, i) => {
    const block = html.slice(m.index!, starts[i + 1]?.index ?? html.length)
    const head = block.match(/<span>(\d+)\.\s*<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/)
    const when = block.match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})時(\d{1,2})分/)
    if (!head || !when) return
    let name = plainText(head[2])
    let trip: string | undefined
    const t = name.match(/#(\S+)$/)
    if (t) {
      trip = t[1]
      name = name.slice(0, t.index).trim()
    }
    const post: Omit<Post, 'num'> = {
      name: escapeHtml(name) + (trip ? ` </b>◆${escapeHtml(trip)}<b>` : ''),
      body: bodyHtml(block.match(/<p[^>]*class="[^"]*\binlineBlock\b[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? ''),
    }
    const postedAt = ctx.date.parse(`${when[1]}/${when[2]}/${when[3]} ${when[4]}:${when[5]}`, 'yyyy/M/d H:m')
    if (postedAt !== undefined) post.postedAt = postedAt
    const id = block.match(/ID:([A-Za-z0-9+/._-]+)/)?.[1]
    if (id) post.id = id
    const postId = block.match(/id="like_(\d+)"/)?.[1] ?? block.match(/\/thread\/(\d+)\/response/)?.[1]
    if (postId) post.postId = postId
    const up = block.match(/id="like_\d+">(\d+)</)?.[1]
    const down = block.match(/id="unlike_\d+">(\d+)</)?.[1]
    if (up !== undefined || down !== undefined) post.votes = { up: Number(up ?? 0), down: Number(down ?? 0) }
    comments.push({ siteNum: Number(m[1]), postId, post })
  })
  return comments
}
