# Frontend tests

Node.jsはリポジトリの `.nvmrc` に合わせてください。以下は `frontend` で実行します。

```sh
npm ci
npm test
npm run test:types
npm run lint
npm run build
```

`npm run test:watch` は変更時に再実行し、`npm run test:oracle` はOraclesの検査だけを実行します。

## 一覧の応答分離

`infiniteList.oracle.test.tsx` はTanStack Oracles・fast-check・Vitestを使い、実際の `useInfiniteList` をReactとjsdomで描画します。HTTP通信は保留可能なモックに置き換え、外部サーバーやDBへ接続しません。

検査する不変条件は「現在の一覧に対応する最新のリクエストだけが、表示するデータ・エラー・読み込み状態を更新できる」です。

- アカウント別一覧と検索条件を最大8回選択し、その後に応答を任意の順番で返します。
- 成功・空一覧・HTTPエラー・通信失敗を生成します。
- 連続する同じURLでは再取得せず、A→B→Aでは最初のAの応答を採用しないことを検証します。
- 独立した期待モデルと、描画された一覧・読み込み状態・エラー・リクエスト先を比較します。
- 7つの固定シナリオに加え、固定seedとランダムseedでそれぞれ64履歴を生成します。
- Calibrationでは古い投稿・エラーを観測結果に混入し、不変条件がそれを拒否することも確認します。

これは一覧Hookの最初のページを対象とする検査です。ページング・再試行・refresh・nullの取得先、応答と選択の交互実行、実際のアカウントメニュー・認証処理は対象に含みません。バックエンドの認可テストと負荷試験は引き続き別に実行します。

## 再現

失敗時はOraclesが出力する `SNS_ORACLE_SEED`・`SNS_ORACLE_PATH`・`SNS_ORACLE_PROPERTY`・`SNS_ORACLE_UNIT` を含むreplayコマンドを使用します。PATHは縮小された反例の識別に使用するため、値を省略せず、同じ依存バージョン・テスト定義で再実行してください。

固定seedの生成キャンペーンだけを実行する例です。

```sh
npm run test:oracle -- -t 'fixed seed 20261211: generated'
```

## ミューテーションによる検査範囲の確認

OraclesのCLIは実装を変更した一時コピーを検査し、検出できなかった変更をgapとして報告します。通常のテストは変更しません。

```sh
npx oracle-gaps --package . --source src/lib/infiniteList.ts \
  --config vitest.config.ts --tsconfig tsconfig.test.json \
  --env-prefix SNS_ORACLE --seed 20261211 --sample 6 --contexts 1
```

`--sample` は一部の変更だけを選ぶ指定です。全候補を確認する場合は外してください。結果はCLIが表示する `summary.md` と `results.json` で確認します。終了コード0は処理の完了を表し、gapが0件とは限りません。

初期導入時の6候補の検査では3候補を検出し、追加ページの重複除去・loadMoreの実行条件・retryの公開に3件のgapが残りました。これらの操作は上記の初期検査範囲に含まれず、Hook全体の検証完了は意味しません。

本検査は応答順による表示の正しさを扱い、スループットや本番環境のレイテンシを測定しません。
