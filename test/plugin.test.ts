import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { toDatText } from '@romtenma/siki-site-plugin-sdk'
import { createTestContext, readManifest, runReply, runResolveUrl, runThread, runThreadList, runVote } from '@romtenma/siki-site-plugin-sdk/testing'
import plugin, { bodyHtml, PAGE_SIZE, siteError } from '../src/index'

// Pages are built here in the markup of occhan-nel.com (December 2026) rather than
// copied, so the tests hold no one's comments.

const { manifest } = readManifest(join(__dirname, '..'))
const domains = manifest?.domains ?? []
const ORIGIN = 'https://occhan-nel.com'
const board = { type: 'board', host: 'occhan-nel.com', board: '-' } as const
const thread = { type: 'thread', host: 'occhan-nel.com', board: '-', threadkey: '1703' } as const

type C = { num: number, seq: number, name?: string, body?: string, id?: string, at?: string, up?: number, down?: number }

const comment = (c: C) => `
            <div class="col-sm-12 col-xs-12 text-left" id="comment_${c.num}">
        <div id="popup_${c.num}" data-parent-id="${c.num}"></div>
        <div class="panel panel-default bootcards-media shadow" style="margin-bottom:5px; z-index:1000;"
        >
                <div style="width:100%; padding:10px; word-break:break-all;">
                <div class="sumBlock inlineBlock"style="color:#646464; font-size:17px; font-weight:bold; margin-bottom:0px !important;">
                        <p class="nomargin">
                                <span>${c.num}. </span>
                                <span style="color:#646464;">${c.name ?? '名無しのおっちゃん'}</span>
                        </p>
                        <div style="font-size:14px; width:100%; color:#898989; font-weight:normal; display:inline-block; min-height:30px;">
                                ${c.at ?? '2026年12月12日 09時24分'}                                ID:${c.id ?? 'b150a587e1'} （1/1）

                                <button class="btn" style="color:#898989; padding-left:3px;"
                                onclick="alerm(${c.seq})">
                                <i class="fas fa-exclamation-triangle" style="margin-right:3px;"></i>通報</button>

                                <a href="https://occhan-nel.com/thread/${c.seq}/response"
                                style="color:rgb(137, 137, 137); color:#898989; padding-left:3px;" class="btn">
                                <i class="fas fa-pen" style="margin-right:5px; margin-left:0px;"></i>返信
                                </a>
                        </div>
                </div>
                <p style="margin-top:0px; width:100%;"
                        class=" font_basic
                                                inlineBlock">
                        ${c.body ?? `comment ${c.num}`}
                </p>
                <div style="padding:10px 0px 4px 0px !important; display:inline-block;
                width:100%;">
                        <div style="width:120px;" class="inlineBlock">
                                <button class="btn btn-default"
                                 onclick="like(${c.seq})"                                 style="border:none; color:#898989; padding-left:0px;"
                                id="button_like_${c.seq}">
                                    <i class="fas fa-thumbs-up"></i>ちょべりぐ <span id="like_${c.seq}">${c.up ?? 0}</span>
                                </button>
                        </div>
                        <div style="width:120px; margin-left:5px;" class="inlineBlock">
                                <button class="btn btn-default"
                                 onclick="unlike(${c.seq})"                                 id="button_unlike_${c.seq}"
                                style="border:none; color:#898989; padding-left:0px;">
                                <i class="fas fa-thumbs-down"></i>ちょべりば <span id="unlike_${c.seq}">${c.down ?? 0}</span></button>
                        </div>
                                        </div>
                </div>
        </div>
</div>`

const page = (comments: C[], title = '【訃報】テスト &amp; スレ') => `<!DOCTYPE html><html><head>
                    <title>${title} | おっちゃんねる</title></head><body>
                            <h2 class="title fontSp14" style="margin-top:0px; margin-bottom:2px; word-break: break-all;">${title}</h2>
                                <i class="fas fa-comments"></i> <span style="color:#646464;">${comments.at(-1)?.num ?? 0}</span>
${comments.map(comment).join('\n')}
            <form action="https://occhan-nel.com/thread/comment/confirm/1703" method="post" name="form">
                        <input type="text" name="user_name" value="" size="40" class="regis41" style="width:100%;" placeholder="名無しのおっちゃん" autocomplete="off">
                <input type="hidden" name="_token" value="TvojVfYxgpjLrDDk8KQi98RktdN5zmT7ijWsIFUV">
                <textarea name="content" style="border-radius:10px; padding:5px;" rows="10"></textarea>
            </form></body></html>`

const listItem = (key: number, title: string, date: string, count: number) => `
        <div class="panel panel-default bootcards-media shadow" style=" margin-bottom:5px;">
          <a style="color:#646464;" href="https://occhan-nel.com/thread/detail/${key}">
            <div class="threadListChild">
              <div style="display:inline-block;">
                  <img src="/img/category/category_2.png" class="categoryImgMiddle">
              </div>
              <div class="inlineBlock threadList" style="margin-left:10px;">
                  <p class="threadTitle text-black" style="word-break: break-all;">
                                                ${title}
                  </p>
                  <div style="background-color:white; border-style:none;">
                    <p style="width:100%; margin-right:0px; margin-bottom:5px;" class="text-thin">
                        <span style="margin-right:20px;">${date}</span>
                        <i class="fas fa-comments"></i>
                        <span>${count}</span>
                    </p>
                  </div>
              </div>
              </div>
          </a>
          </div>`

/** Comments numbered from `from`, skipping `skip`; seq = 70000 + num. */
const run = (from: number, to: number, skip: number[] = []) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i).filter(n => !skip.includes(n)).map(num => ({ num, seq: 70000 + num }))

test('package.json is a valid manifest that writes replies and both ratings', () => {
  assert.deepEqual(readManifest(join(__dirname, '..')).errors, [])
  assert.deepEqual(domains, ['occhan-nel.com'])
  assert.deepEqual(manifest?.post, { reply: true, votes: ['up', 'down'] })
})

test('the top page, threads and comment anchors resolve; other pages are left to the browser', async () => {
  const ctx = createTestContext({ domains })
  const resolve = async (url: string) => (await runResolveUrl(plugin, url, ctx, domains)).ref
  assert.deepEqual(await resolve(`${ORIGIN}/`), board)
  assert.deepEqual(await resolve(`${ORIGIN}/thread/detail/1703`), thread)
  assert.deepEqual(await resolve(`${ORIGIN}/thread/detail/1703?page=2`), thread)
  assert.deepEqual(await resolve(`${ORIGIN}/thread/detail/1703#comment_18`), { ...thread, res: 18 })
  assert.equal(await resolve(`${ORIGIN}/thread/category/2`), null)
  assert.equal(await resolve('https://example.com/thread/detail/1'), null)
  assert.equal(plugin.buildUrl(board), `${ORIGIN}/`)
  assert.equal(plugin.buildUrl({ ...thread, res: 3, postId: '70003' }), `${ORIGIN}/thread/detail/1703`)
  assert.equal(ctx.requests.length, 0)
})

test('the top page lists each thread once with its count and start date', async () => {
  const html = [listItem(10733, '【訃報】夫婦漫才 &amp; テスト', '2026-12-12', 3), listItem(9267, '政治と芸能', '2025-06-20', 41), listItem(10733, 'dup', '2026-12-12', 3)].join('\n')
  const ctx = createTestContext({ domains, routes: { [`${ORIGIN}/`]: html } })
  const { rows, warnings } = await runThreadList(plugin, board, ctx)
  assert.deepEqual(warnings, [])
  assert.deepEqual(rows, [
    { threadkey: '10733', title: '【訃報】夫婦漫才 & テスト', resCount: 3, createdAt: new Date(2026, 11, 12).getTime() },
    { threadkey: '9267', title: '政治と芸能', resCount: 41, createdAt: new Date(2025, 5, 20).getTime() },
  ])
  assert.deepEqual(await plugin.getBoardInfo!(board, ctx), { title: 'おっちゃんねる', noname: '名無しのおっちゃん', threadLimit: 5000 })
})

test('comments become posts with trip, ID, time, ratings and the site id', async () => {
  const comments: C[] = [
    { num: 1, seq: 115555, name: 'おっちゃん#Abc123', body: 'line 1<br />\nline &amp; 2<br />\n<br />\n<a href="https://news.example.com/a?b=1&amp;c=2" class="text-blue" target="_blank" rel="nofollow noopener">https://news.example.com/a?b=1&amp;c=2</a>', up: 3, down: 1 },
    { num: 3, seq: 115557, body: '<a onmouseover="show(this);" id="response" data-id="1" class="text-blue">>>1</a> <br />\n誰？！w', at: '2026年12月12日 09時52分', id: 'fd83461edf' },
  ]
  const ctx = createTestContext({ domains, routes: { [`${ORIGIN}/thread/detail/1703`]: page(comments) } })
  const { page: result, warnings } = await runThread(plugin, thread, ctx)
  assert.deepEqual(warnings, [])
  assert.equal(result.title, '【訃報】テスト & スレ')
  assert.deepEqual(result.posts, [
    {
      num: 1, name: 'おっちゃん </b>◆Abc123<b>', body: 'line 1<br>line &amp; 2<br><br>https://news.example.com/a?b=1&amp;c=2',
      postedAt: new Date(2026, 11, 12, 9, 24).getTime(), id: 'b150a587e1', postId: '115555', votes: { up: 3, down: 1 },
    },
    { num: 2, name: '', body: '', deleted: true },
    {
      num: 3, name: '名無しのおっちゃん', body: '&gt;&gt;1<br>誰？！w',
      postedAt: new Date(2026, 11, 12, 9, 52).getTime(), id: 'fd83461edf', postId: '115557', votes: { up: 0, down: 0 },
    },
  ])
  const line = toDatText(result).text.split('\n')[0].split('<>')
  assert.deepEqual(line.slice(-3), ['115555', '3', '1'])
})

test('a repeated number takes the next free one; pages are read until one is short', async () => {
  // The site numbers 200 comments a page; 18 appears twice and 19 not at all.
  const p1 = [...run(1, 18), { num: 18, seq: 80018 }, ...run(20, 204, [66, 67, 108, 109])]
  const p2 = run(205, 230)
  assert.equal(p1.length, PAGE_SIZE)
  const routes = { [`${ORIGIN}/thread/detail/1703`]: page(p1), [`${ORIGIN}/thread/detail/1703?page=2`]: page(p2) }
  const ctx = createTestContext({ domains, routes })
  const { page: result } = await runThread(plugin, thread, ctx)
  const byNum = new Map(result.posts.map(p => [p.num, p]))
  assert.equal(byNum.get(18)?.postId, '70018')
  assert.equal(byNum.get(19)?.postId, '80018')
  assert.equal(byNum.get(66)?.deleted, true)
  assert.equal(byNum.get(109)?.deleted, true)
  assert.equal(result.posts.at(-1)?.num, 230)
  assert.equal(result.posts.length, 230)
  assert.deepEqual(ctx.requests.map(r => r.url), [`${ORIGIN}/thread/detail/1703`, `${ORIGIN}/thread/detail/1703?page=2`])
})

test('an update starts at the page of the last stored post, stepping back past deletions', async () => {
  const p1 = run(1, 210, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  const p2 = run(211, 330)
  const routes = { [`${ORIGIN}/thread/detail/1703`]: page(p1), [`${ORIGIN}/thread/detail/1703?page=2`]: page(p2) }
  const stored = (n: number) => Array.from({ length: n }, (_, i) => (i >= 4 && i < 14 ? undefined : String(70001 + i)))

  // 330 stored: page 2 starts with a stored post.
  let ctx = createTestContext({ domains, routes })
  let { page: result } = await runThread(plugin, thread, ctx, { knownCount: 330, knownPostIds: stored(330) })
  assert.deepEqual(ctx.requests.map(r => r.url), [`${ORIGIN}/thread/detail/1703?page=2`])
  assert.equal(result.posts[0].num, 211)

  // 205 stored: posts 201–210 moved to page 1, so page 2 starts after them and is not enough.
  ctx = createTestContext({ domains, routes })
  ;({ page: result } = await runThread(plugin, thread, ctx, { knownCount: 205, knownPostIds: stored(205) }))
  assert.deepEqual(ctx.requests.map(r => r.url), [`${ORIGIN}/thread/detail/1703?page=2`, `${ORIGIN}/thread/detail/1703`, `${ORIGIN}/thread/detail/1703?page=2`])
  assert.ok(result.posts.some(p => p.num === 206))
  assert.equal(result.posts.at(-1)?.num, 330)
  assert.equal(result.posts.filter(p => p.deleted).length, 0, 'gaps in the stored range are not re-sent')

  // A retry reads from page 1 and numbers afresh.
  ctx = createTestContext({ domains, routes })
  ;({ page: result } = await runThread(plugin, thread, ctx, { knownCount: 330, knownPostIds: stored(330), retry: true }))
  assert.equal(ctx.requests[0].url, `${ORIGIN}/thread/detail/1703`)
  assert.equal(result.posts.length, 330)

  ctx = createTestContext({ domains })
  await assert.rejects(runThread(plugin, { ...thread, threadkey: '9' }, ctx), /not_found|Not Found|404|no/i)
})

test('a reply sends the form with the page token, then completes after the confirmation', async () => {
  const thread1 = page([{ num: 1, seq: 115555 }])
  const calls: string[] = []
  const ctx = createTestContext({
    domains,
    routes: {
      [`${ORIGIN}/thread/detail/1703`]: thread1,
      [`POST ${ORIGIN}/thread/comment/confirm/1703`]: (url) => { calls.push(url); return { url, text: '<html>確認</html>' } },
      [`GET ${ORIGIN}/thread/comment/complete/1703`]: (url) => { calls.push(url); return { url, text: '<html>完了</html>' } },
    },
  })
  const started = Date.now()
  const { result, warnings } = await runReply(plugin, thread, ctx, { name: 'おっちゃん#trip', mail: 'sage', message: 'こんにちは\n>>1' }, domains)
  assert.deepEqual(warnings, [])
  assert.deepEqual(result, { status: 'posted' })
  assert.ok(Date.now() - started >= 1400, 'waits before completing')
  assert.deepEqual(ctx.sends.map(s => [s.init.method, s.url]), [['POST', `${ORIGIN}/thread/comment/confirm/1703`], ['GET', `${ORIGIN}/thread/comment/complete/1703`]])
  assert.deepEqual(ctx.sends[0].init.body, { user_name: 'おっちゃん#trip', _token: 'TvojVfYxgpjLrDDk8KQi98RktdN5zmT7ijWsIFUV', content: 'こんにちは\n>>1', action: '投稿する' })
  assert.equal(ctx.sends[0].init.headers?.referer, `${ORIGIN}/thread/detail/1703`)
})

test('the site error box and a missing form become error results', async () => {
  const errorPage = `<div class="alert alert-danger alert-dismissible fade show" role="alert">
    <ul><li>コメントは必須です。</li><li>連続投稿はできません。</li></ul></div>`
  let ctx = createTestContext({
    domains,
    routes: {
      [`${ORIGIN}/thread/detail/1703`]: page([{ num: 1, seq: 1 }]),
      [`POST ${ORIGIN}/thread/comment/confirm/1703`]: { url: `${ORIGIN}/thread/detail/1703`, text: errorPage },
    },
  })
  assert.deepEqual((await runReply(plugin, thread, ctx, { message: '' }, domains)).result, { status: 'error', message: 'コメントは必須です。\n連続投稿はできません。' })

  ctx = createTestContext({ domains, routes: { [`${ORIGIN}/thread/detail/1703`]: '<html>メンテナンス中</html>' } })
  assert.deepEqual((await runReply(plugin, thread, ctx, { message: 'x' }, domains)).result, { status: 'error', message: '書き込みのフォームが見つかりません' })
  assert.equal(ctx.sends.length, 0)

  ctx = createTestContext({
    domains,
    routes: { [`${ORIGIN}/thread/detail/1703`]: page([{ num: 1, seq: 1 }]), [`POST ${ORIGIN}/thread/comment/confirm/1703`]: { status: 419, text: 'Page Expired' } },
  })
  assert.deepEqual((await runReply(plugin, thread, ctx, { message: 'x' }, domains)).result, { status: 'error', message: '書き込めませんでした（HTTP 419）' })

  // The confirmation passed but the completion page did not answer.
  ctx = createTestContext({
    domains,
    routes: { [`${ORIGIN}/thread/detail/1703`]: page([{ num: 1, seq: 1 }]), [`POST ${ORIGIN}/thread/comment/confirm/1703`]: 'ok' },
  })
  assert.deepEqual((await runReply(plugin, thread, ctx, { message: 'x' }, domains)).result, { status: 'error', message: '書き込めませんでした（HTTP 404）' })
  assert.equal(siteError('<html></html>'), undefined)
})

test('a rating calls the like or unlike API with the site id', async () => {
  const ctx = createTestContext({ domains })
  const answer = (id: string) => (url: string) => ({ url, text: url.includes(`id=${id}&`) ? `"${id}"` : '"x"' })
  const route = createTestContext({
    domains,
    routes: new Proxy({}, { get: (_, key: string) => key.startsWith(`GET ${ORIGIN}/api/`) ? answer('115555') : undefined }) as any,
  })
  assert.deepEqual(await runVote(plugin, { ...thread, res: 1, postId: '115555' }, 'up', route, 3), { count: 4, warnings: [] })
  assert.match(route.sends[0].url, /^https:\/\/occhan-nel\.com\/api\/like\?id=115555&_=\d+$/)
  assert.deepEqual(await runVote(plugin, { ...thread, res: 1, postId: '115555' }, 'down', route, 0), { count: 1, warnings: [] })
  assert.match(route.sends[1].url, /\/api\/unlike\?id=115555&/)
  // Any JSON answer counts; one other than the id is logged.
  assert.deepEqual(await runVote(plugin, { ...thread, res: 2, postId: '999' }, 'up', route), { count: 1, warnings: [] })
  assert.match(String(route.logs.at(-1)?.args[0]), /vote answer for 999: "x"/)
  const html = createTestContext({
    domains,
    routes: new Proxy({}, { get: (_, key: string) => key.startsWith(`GET ${ORIGIN}/api/`) ? '<html>error</html>' : undefined }) as any,
  })
  await assert.rejects(runVote(plugin, { ...thread, res: 2, postId: '999' }, 'up', html), /JSON ではありません/)
  const down = createTestContext({ domains, routes: new Proxy({}, { get: () => ({ status: 503, text: '' }) }) as any })
  await assert.rejects(runVote(plugin, { ...thread, res: 2, postId: '999' }, 'up', down), /HTTP 503/)
  await assert.rejects(runVote(plugin, { ...thread, res: 2 }, 'up', ctx), /サイトの id がない/)
})

test('bodyHtml keeps line breaks and escapes text from the site', () => {
  assert.equal(bodyHtml('a<br />\n<b>b</b> &lt;c&gt;<br/>d'), 'a<br>b &lt;c&gt;<br>d')
})

test('getBoards returns the single site board', async () => {
  const ctx = createTestContext({ domains })
  const menu = await plugin.getBoards!(ctx)
  assert.deepEqual(menu, [{ category: 'おっちゃんねる', boards: [{ title: 'おっちゃんねる', url: `${ORIGIN}/` }] }])
  assert.equal(ctx.requests.length, 0)
})
