# 開発と検証

## Node.js と依存関係

WSL のリポジトリ直下から実行する。Node.js は [.nvmrc](../.nvmrc) に合わせる。
初回は `nvm install`、以後は次の手順で切り替える。

```sh
nvm use
node -v
npm -v
npm --prefix frontend ci
npm --prefix backend ci
```

ルートは検証コマンドだけを管理する。依存関係とロックファイルは各パッケージで管理する。

## 開発用 PostgreSQL

既存のローカルコンテナを使う場合は `docker start sns-dev-db` で再開する。
新規環境では次の例で PostgreSQL 18 を作成する。ポートとコンテナ名の重複に注意する。

```sh
docker run -d --name sns-dev-db -p 127.0.0.1:5432:5432 \
  -v sns-dev-db-data:/var/lib/postgresql \
  -e POSTGRES_DB=sns_dev -e POSTGRES_PASSWORD=local_only postgres:18
docker exec sns-dev-db pg_isready -U postgres -d sns_dev
```

[変数一覧](../backend/.env.example)を参考に、ローカル専用の設定を `backend/.env` に用意する。
新規作成例ではユーザーは `postgres`、ホストは `127.0.0.1:5432`、DB は `sns_dev`。
既存コンテナでは作成時の設定を使う。アプリの `DATABASE_URL` と、Prisma が優先する
`DIRECT_URL` の両方が同じ開発用DBを指すことを確認してから実行する。

```sh
(
  cd backend || exit 1
  npx prisma generate --config prisma7.config.ts &&
  npx prisma migrate deploy --config prisma7.config.ts
)
```

別々のターミナルで `npm --prefix backend run dev` と `npm --prefix frontend run dev` を実行する。
画面は http://localhost:5173 で開く。Googleログインの設定は [認証手順](../backend/GOOGLE_AUTH.md)
を参照し、旧手順の Node 22 の記載よりも現在の .nvmrc を優先する。

## テスト専用DBと verify

開発DBと別のコンテナを起動する。以下の固定パスワードはループバック限定の一時DB用。
DB名は必ず `_test` で終える。起動確認が成功するまで待つ。

```sh
docker run --rm -d --name sns-test-db -p 127.0.0.1:55432:5432 \
  -e POSTGRES_DB=sns_test -e POSTGRES_PASSWORD=ci_only postgres:18
docker exec sns-test-db pg_isready -U postgres -d sns_test
```

テストはアプリの設定読み込み前に `TEST_DATABASE_URL` を確認するため、同じシェルで export する。
以下は新しく作った一時DB専用の手順。Prisma の接続先はサブシェル内で両方とも上書きする。

```sh
export TEST_DATABASE_URL=postgresql://postgres:ci_only@127.0.0.1:55432/sns_test
(
  cd backend || exit 1
  export DIRECT_URL="$TEST_DATABASE_URL" DATABASE_URL="$TEST_DATABASE_URL"
  npx prisma generate --config prisma7.config.ts &&
  npx prisma migrate deploy --config prisma7.config.ts
) && npm run verify
```

準備済みならルートの `npm run verify` だけで再検証できる。frontend の lint、型検査、
テスト、ビルド、backend の型検査、統合テストを順に実行し、最初の失敗で停止する。
DBの作成・マイグレーション・負荷試験は含まない。統合テストはユーザーや議題を作成して
終了時に削除するため、手動のデータ投入は不要。Googleへの通信はテスト用応答で代替する。
一時DBを使い終えたら `docker stop sns-test-db` でコンテナと一時データを破棄する。

## CI とローカルの違い

[GitHub Actions](../.github/workflows/verify.yml) は PR と main への push ごとに
新しい PostgreSQL をポート5432で起動する。両パッケージの依存復元、Prisma生成、
テストDBへの変更適用後にローカルと同じ `npm run verify` を実行する。
ローカルではコンテナの起動と終了を手動で管理し、開発用との競合を避けるため55432を使う。

## staging 確認チェックリスト

本番から独立した検証環境が用意された時点で使う。以下の `<staging-url>` は実際の検証先に置き換える。

- [ ] Render のサービス名、対象コミット、URL、デプロイ設定を確認する。実際の `NODE_VERSION` は
  .nvmrc より優先される。[旧設定書](../backend/RENDER.md)の22系と異なるためビルドログでも照合する。
- [ ] 起動時にマイグレーションが走る。起動前に `DATABASE_URL` と `DIRECT_URL` が同じ検証専用DBを
  指し、本番・自動テストと異なることを確認する。秘密値は記録しない。
- [ ] 画面配信用に `NODE_ENV=production` を使い、`APP_ORIGIN`、Better Auth の秘密鍵、
  Google OAuth のクライアントと秘密鍵は検証環境専用にする。戻り先は `<staging-url>/api/auth/callback/google`。
- [ ] `<staging-url>/` から `/home` へ移動し、未ログインで議題一覧と詳細を開ける。
- [ ] `GET /api/health` でAPIの応答、`GET /api/topics` でDB読み取りを個別に確認する。
- [ ] `GET /api/auth-status` の設定判定に加えて、Googleログイン後の `GET /api/me`、
  テスト議題の投稿と再読み込み後の表示、ログアウト後の `GET /api/me` の401を確認する。
