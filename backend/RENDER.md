# Renderの設定

既存のWeb Serviceで次の設定を使う。画面とAPIを同じドメインで配信する。

| 項目 | 値 |
|---|---|
| Root Directory | 空欄 |
| Branch | main |
| Build Command | 下記 |
| Start Command | `cd backend && npm start` |
| Health Check Path | `/api/health` |
| NODE_VERSION | `22.23.3` |
| NODE_ENV | `production` |

Build Command

```sh
cd frontend && npm ci --include=dev && npm run build && cd ../backend && npm ci --include=dev && npx prisma generate --config prisma7.config.ts
```

環境変数にはPrisma Postgresのプール接続を `DATABASE_URL`、直接接続を `DIRECT_URL` として登録する。起動時にマイグレーションが成功するとAPIを開始する。公開環境では `DIRECT_URL` が必要。

Google認証には `GOOGLE_CLIENT_ID`・`GOOGLE_CLIENT_SECRET`・`BETTER_AUTH_SECRET` を登録する。`APP_ORIGIN` は公開URLにする。省略時はRenderの `RENDER_EXTERNAL_URL` を使う。

PRをmainにマージし、設定を保存して再デプロイする。公開URLの `/` で画面、`/api/health` で正常応答、`/api/topics` で議題一覧を確認する。

Google OAuthがテスト中の場合はGoogle Auth PlatformのAudienceで試すアカウントをテストユーザーに追加する。応募先にもログインしてもらう段階で本番公開の設定を行い、必要な審査があるかGoogleの画面で確認する。未ログインでの議題閲覧はアプリ側で許可している。

漏えいしたGoogleクライアントシークレットの切り替えは別作業として必要。Renderに新しい値を保存して再デプロイし、実際のログインを確認してから旧値を無効化する。値をログやチャットへ出さない。
