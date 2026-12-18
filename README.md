# おっちゃんねる サイトプラグイン（Siki）

Siki で [おっちゃんねる](https://occhan-nel.com/) のスレッドを閲覧し、レスと評価（ちょべりぐ・ちょべりば）を書き込むためのサイトプラグインです。スレッドの作成と画像の投稿はできません。

> **注意**: サイトプラグインは Siki 本体と同じ権限で動作します。このプラグインが通信する先は occhan-nel.com だけです。ファイル操作や子プロセスの起動はしません。

## 導入

Siki の「設定 › プラグイン › サイトプラグイン」の「登録一覧」から「おっちゃんねる」を導入します。

以前の Siki に内蔵されていたおっちゃんねるの対応は、このプラグインに置き換わりました。内蔵の対応で保存したログは、そのまま開けます。

## 書き込むもの

書き込みは、利用者が Siki で書き込みや評価の操作をしたときだけ行います。送る先と項目は次のとおりで、以前の内蔵の対応と同じです。

| 操作 | 送る先 | 送る項目 |
| --- | --- | --- |
| レス | `POST https://occhan-nel.com/thread/comment/confirm/<スレッド>`、続けて `GET https://occhan-nel.com/thread/comment/complete/<スレッド>` | 名前（`user_name`）、本文（`content`）、スレッドのページのフォームにある `_token`、`action=投稿する` |
| ちょべりぐ | `GET https://occhan-nel.com/api/like?id=<レスの id>` | レスの id |
| ちょべりば | `GET https://occhan-nel.com/api/unlike?id=<レスの id>` | レスの id |

- レスは、書き込む前にスレッドのページを読み、フォームの `_token` を取り出します。サイトの確認のページを経て、1.5 秒後に完了のページを開きます。完了のページが開けたときに書き込めたものとします。
- サイトがエラーを表示したとき（本文がない、連続投稿など）は、その文を Siki のエラーとして表示します。
- メール欄はサイトにないため送りません。名前の後ろの `#…` はサイトのトリップになります。
- 評価は、API が HTTP 200 で JSON を返したときに成功とします（サイトの画面も応答の中身を使っていません）。応答に数は含まれないため、Siki は表示している数に 1 を足します。HTML のページが返ったときはエラーにします。

## 対応する URL

| URL | 開くもの |
| --- | --- |
| `https://occhan-nel.com/` | 新着コメント順のスレッドの一覧（板 `-`） |
| `https://occhan-nel.com/thread/detail/<スレッド>`（`?page=N` 付きも） | スレッド |
| `…/thread/detail/<スレッド>#comment_<番号>` | スレッドの指定したレス |

カテゴリのページ（`/thread/category/…`）などは、Siki のブラウザで開きます。

## 動作

- 一覧はトップページの「新着コメントスレッド」（300 件）です。件数はサイトが表示するコメント数、日付はスレッドを立てた日です。
- スレッドは 200 件ずつのページ（`?page=N`）を、最後のページまで読みます。更新では、最後に保存したレスのページから読みます。サイトでレスが消えると後ろのレスが前のページに移るため、ページの先頭が保存済みのレスになるまで前のページに戻ります。
- 消えたレスは番号を空けたまま「削除」として表示します。
- サイトは、ほぼ同時の 2 件のコメントに同じ番号を付け、次の番号を飛ばすことがあります（18、18、20 など）。このプラグインは、重なった番号の 2 件目に次の番号を振ります（18、19、20）。保存済みのレスの番号は変わりません。
- コメントの id（評価の API の id）を Siki のレスの id（`postId`）として持ちます。
- 本文のリンクとアンカー（`>>3`）は文字にします。Siki が改めてリンクにします。

## 開発

Node.js 20 以降が必要です。

| コマンド | 内容 |
| --- | --- |
| `npm test` | `test/` の試験を実行します。サイトと同じ形のページを試験の中で作り、ネットワークには接続しません。 |
| `npm run typecheck` | TypeScript の型を検査します。 |
| `npm run build` | `dist/index.js` を作ります。 |
| `npm run validate` | ビルドしたうえで、package.json と `dist/index.js` を Siki と同じ規則で検査します。 |
| `npm run pack` | 配布用の `release/occhannel-<version>.siki-site.zip` を作り、SHA-256 を表示します。 |

`v1.0.0` のようなタグを push すると、GitHub Actions（`release.yml`）が zip を作って Release に添付します。新しい版は、登録一覧（[sikiapp/siki-site-plugins](https://github.com/sikiapp/siki-site-plugins)）の `index.json` の `versions` に追加します。書き込みの宣言（`siki.post`）を変えたときは、登録一覧の `post` も合わせます。

SDK は npm の [`@romtenma/siki-site-plugin-sdk`](https://www.npmjs.com/package/@romtenma/siki-site-plugin-sdk) を使います。プラグインが SDK から使うのは型だけで、`dist/index.js` には `src/index.ts` のコードだけが入ります。書き込み（`siki.post`）を検査できる版の SDK が要ります。

## ライセンス

MIT
