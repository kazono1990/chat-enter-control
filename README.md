# chat-enter-control

Web チャットで **Enter を改行**、**Shift+Enter を送信** に入れ替える Chrome 拡張（Manifest V3）です。

| キー | 動作 |
| --- | --- |
| Enter | 改行（送信しない） |
| Shift+Enter | 送信 |
| IME 変換確定の Enter | 変更なし（確定のみ） |
| Ctrl/Cmd/Alt+Enter | 変更なし（サイト本来の動作） |

## 対応サイト

- ChatGPT (`chatgpt.com`, `chat.openai.com`)
- Claude (`claude.ai`)

他のサイトを追加する場合は `manifest.json` の `content_scripts[].matches` に URL パターンを追加してください。

## インストール

1. `chrome://extensions` を開く
2. 右上の「デベロッパーモード」を ON
3. 「パッケージ化されていない拡張機能を読み込む」からこのディレクトリを選択

## 仕組み

`src/content.js` が `document_start` で `window` の capture フェーズに `keydown` リスナーを登録し、サイトのハンドラより先に Enter を処理します。

- **Enter**: イベントをサイトに渡さないようにし、
  - `textarea` ではブラウザ標準の改行挿入に任せる
  - `contenteditable`（ProseMirror 等）ではサイトの Shift+Enter（改行）処理を合成イベントで呼び出す
- **Shift+Enter**: 元のイベントを止め、Shift なしの Enter を合成してサイトに渡す（= 送信）
- 合成イベント（`isTrusted === false`）には介入しないため、自分が発行したイベントを再処理しません。

サイトの DOM 構造やセレクタに依存しないため、送信ボタンの変更などの影響を受けにくい設計です。
一方で、サイトが合成イベントを無視する実装に変わった場合は動作しなくなる可能性があります。

## テスト

Google Chrome をヘッドレスで起動し、DevTools Protocol 経由で実キー入力（`isTrusted === true`）を送って検証します。外部依存はありません。

```bash
npm test
# Chrome の場所が異なる場合
CHROME_PATH=/path/to/chrome npm test
```

テストはサイトの挙動を模した `test/fixture.html` に対して実行します。実サイトでの動作は手動で確認してください。

## アイコン

元データは `icons/icon.svg` です。編集後、次のコマンドで PNG（16/32/48/128px）を再生成します。

```bash
./scripts/render-icons.sh
```
