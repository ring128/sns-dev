# Googleログインのローカル設定

1. Google Cloudでプロジェクトを作成し、Google Auth Platformの同意画面を設定する。公開前はテストユーザーに自分のGoogleアカウントを追加する。
2. OAuthクライアントを「ウェブアプリケーション」として作成する。
3. 承認済みのJavaScript生成元を `http://localhost:5173`、リダイレクトURIを `http://localhost:5173/api/auth/callback/google` にする。
4. `backend/.env` に、既存の `DATABASE_URL` に加えて次を設定する。値はGitにコミットしない。

```dotenv
APP_ORIGIN=http://localhost:5173
BETTER_AUTH_SECRET=<ランダムな32文字以上の秘密鍵>
GOOGLE_CLIENT_ID=<Google CloudのクライアントID>
GOOGLE_CLIENT_SECRET=<Google Cloudのクライアントシークレット>
```

秘密鍵は `openssl rand -hex 32` で生成できる。

5. Node.js 22で、backend内で `npx prisma generate --config prisma7.config.ts` と `npx prisma migrate deploy --config prisma7.config.ts` を実行する。認証・プロフィール用テーブルを追加する。既存議題の所有者は未設定のまま残す。
6. backendとfrontendでそれぞれ `npm run dev` を実行し、`http://localhost:5173` を開く。ログイン、プロフィールの編集、再読み込み後の保存、ログアウトを確認する。

フロント側の `/api` 転送を使うため、認証の公開URLもポート5173に統一する。Viteが別ポートに自動変更されないようにしている。localhostと127.0.0.1は混ぜない。

設定後にバックエンドを再起動し、`http://localhost:5173/api/auth-status` で `googleReady` が `true` になることを確認する。これは必要な値が揃った状態を示す。ホームの「Googleでログイン」から実際に同意し、自分の名前が表示され、議題を投稿できるところまで確認する。

Renderで画面とAPIを同じURLで公開する場合は、環境変数にクライアントID・シークレット・Better Auth用の秘密鍵を登録する。認証の接続元には `APP_ORIGIN`、省略時はRenderの `RENDER_EXTERNAL_URL` を使う。Google Cloudにも、その公開URLを生成元、公開URLに `/api/auth/callback/google` を付けたものをリダイレクトURIとして登録する。

プロフィールは名前、ID、bio、詳細文、アイコン、詳細画像、テーマをDBに保存する。画像はPNG・JPEG・WebP、1枚700KBまで。現段階では小さい画像をDB内に保持する。規模を広げる段階で画像ストレージへ分離する。

未ログインでは議題の閲覧のみ可能。プロフィール編集と議題投稿にはログインが必要。Googleのメールアドレスや内部セッションIDは画面に表示しない。

参考: [Better AuthのGoogle設定](https://www.better-auth.com/docs/authentication/google)、[Fastify連携](https://www.better-auth.com/docs/integrations/fastify)。
