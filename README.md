# SNS

答えがひとつに定まらない議題について、意見を投稿し、共有できるSNSです。

[公開β版を開く](https://sns-dev.onrender.com/)

## 使い方

ホームで議題を選ぶと、投稿された意見を読めます。議題・意見の投稿と共感にはGoogleログインが必要です。

- 議題は一文で投稿でき、タグを最大5個付けられます。
- 検索では議題の単語とタグを指定できます。両方を指定すると、両方に一致する議題を表示します。
- 意見は2000文字まで投稿できます。共感は意見ごとに追加・取り消しができます。
- トレンドには、過去7日間の意見数が多い議題を表示します。
- 自分の議題に届いた意見と、自分の意見に付いた共感を通知で確認できます。
- プロフィールでは名前・ID・画像・自己紹介を編集し、自分の投稿を確認できます。
- 設定からライト・ダーク・カスタム背景色と、5段階の文字サイズを選べます。

議題一覧には意見数・閲覧数・総共感を表示します。閲覧数は議題カードや詳細が画面に入った回数で、同じ人の再表示も含みます。総共感は、その議題内の意見に付いた共感の合計です。投稿日時は詳細画面で年月まで表示します。

## 技術構成

| 領域 | 使用技術 |
| --- | --- |
| フロントエンド | React・TypeScript・Vite |
| API | Node.js・Fastify・TypeScript |
| データベース | PostgreSQL・Prisma ORM 7 |
| 認証 | Better Auth・Google OAuth |
| 公開環境 | Render・Prisma Postgres |
| ローカルDB | Docker・PostgreSQL |

開発時はViteが画面を配信し、`/api` をFastifyに転送します。本番ではFastifyがビルド済みの画面とAPIを同じドメインから配信します。データベースには議題・意見・共感・ユーザー・セッション・プロフィール・通知を保存します。

## ローカル開発

Node.js 22.23系と、接続可能なPostgreSQLを用意してください。リポジトリ直下から依存関係をインストールします。

```bash
npm ci --prefix backend
npm ci --prefix frontend
cp backend/.env.example backend/.env
```

`backend/.env` の `DATABASE_URL` に開発用DBの接続URLを設定し、Prisma Clientの生成とマイグレーションを実行します。

```bash
cd backend
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
npm run dev
```

別のターミナルで、リポジトリ直下からフロントエンドを起動します。

```bash
cd frontend
npm run dev
```

画面は `http://localhost:5173/home`、APIは `http://127.0.0.1:3000/api/health` から確認できます。Googleログインを利用する場合は、OAuthクライアントと認証用の環境変数を設定してください。[Google認証の設定](backend/GOOGLE_AUTH.md)

## コード構成と検証

| パス | 役割 |
| --- | --- |
| `backend/prisma/schema.prisma` | データモデル |
| `backend/prisma/migrations/` | DB構造の変更履歴 |
| `backend/src/server.ts` | 認証・プロフィール・議題API、サーバー起動 |
| `backend/src/lib/discussions.ts` | 意見・共感・トレンド・通知API |
| `backend/src/lib/topics.ts` | タグの正規化、議題の集計 |
| `frontend/src/App.tsx` | ナビゲーションと各画面の組み立て |
| `frontend/src/components/` | 議題一覧・意見欄・プロフィール・設定などのUI |
| `frontend/src/lib/navigation.ts` | URL・ブラウザ履歴・スクロール位置の管理 |

フロントエンドの `npm run build` で型チェックとビルド、`npm run lint` で静的解析を実行します。バックエンドの `npm test` はDBを使う統合テストです。マイグレーションを適用した専用DBを用意し、DB名が `_test` で終わる接続URLを `TEST_DATABASE_URL` に設定して実行してください。

Renderの環境変数・ビルド・起動コマンドは公開設定の手順を参照してください。アプリのDB接続には `DATABASE_URL`、公開環境でのマイグレーションには `DIRECT_URL` を使用します。[Renderの設定](backend/RENDER.md)

## 変更履歴

### 2026-12-05

- 議題へのタグ付けと、単語・タグによる検索を追加。
- `/home` と `/議題ID` などの画面別URLを追加し、直接アクセス・再読み込み・履歴移動に対応。
- 一覧に意見数・閲覧数・総共感を表示。投稿日時の表示を詳細の年月までに変更。
- 文字サイズ設定を、Aaの表示と5つの目盛りを備えたスライダーに変更。
- 意見投稿・共感・トレンド・通知と、プロフィールの投稿一覧を追加。
- 初期アイコンへの変更が保存されない不具合を修正。
- Renderでの画面・API配信と、直接接続によるマイグレーションに対応。

### 初期実装

- 一文の議題の投稿・一覧表示とPostgreSQLへの保存を実装。
- Google認証、プロフィール編集、背景色・文字サイズの設定を追加。
