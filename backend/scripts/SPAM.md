# 連続投稿スクリプト

ログイン中のユーザーとして、議題または意見の投稿APIに指定件数を送信する。成功・失敗のHTTPステータス、通信エラー、秒間リクエスト数、p50・p95の応答時間を出力する。Ctrl+Cで新しい送信を止め、送信中の応答を待って集計する。

## 実行

ブラウザでログイン後、開発者ツールのNetworkから投稿リクエストを選び、Request HeadersのCookieの値を取得する。Cookieはログイン情報として扱い、Gitや実行結果に保存しない。

backendで次を実行し、Cookieの入力を求められたら値を貼り付けてEnterを押す。入力内容は表示されない。

```bash
npm run spam
```

初期値はローカルの議題投稿APIへ100件、同時送信10件。実行ごとの識別子が投稿本文に付く。投稿データはDBに保存される。

```bash
SPAM_COUNT=500 SPAM_CONCURRENCY=20 npm run spam
```

| 環境変数 | 初期値・用途 |
| --- | --- |
| `SPAM_URL` | `http://localhost:5173/api/topics` |
| `SPAM_COOKIE` | ログイン中のCookieヘッダー。省略時は非表示で対話入力 |
| `SPAM_COUNT` | `100`。送信件数 |
| `SPAM_CONCURRENCY` | `10`。同時送信数 |
| `SPAM_TIMEOUT_MS` | `10000`。1リクエストのタイムアウト |
| `SPAM_TEXT` | `負荷テスト`。投稿本文の接頭辞 |
| `SPAM_ORIGIN` | 送信先のオリジン。画面とAPIのURLが異なる場合に指定 |

意見への連投は `SPAM_URL=http://localhost:5173/api/topics/123/opinions` のように議題IDを指定する。公開環境で実行する場合は、その環境で取得したCookieと送信先URLを使用する。`401`はログイン情報、`403`は送信元、`429`は回数制限を確認する。応答時間の集計はすべての結果を含むため、拒否されたリクエストが多い場合は成功数と合わせて読む。
