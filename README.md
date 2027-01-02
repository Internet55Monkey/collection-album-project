# コレクションアルバム

自分のコレクションを写真から切り抜いて、iPhoneの中のアルバムに並べて眺めるWebアプリ(試作品)。

- 開く場所: https://internet55monkey.github.io/collection-album-project/
- iPhoneのSafariで開き、共有ボタン →「ホーム画面に追加」してから、**そのアイコンから**使う。
- 写真は全部iPhoneの中だけに保存する。外には送らない。このリポジトリにも入らない。
- ホーム画面のアイコンを消すとアルバムも消える。「控えと容量」からときどき控え(ZIPファイル)を書き出しておく。

## しくみ

組み立て作業(ビルド)なしの素のHTML/CSS/JavaScript。`main` に入れた内容がそのまま公開される。

| 場所 | 役割 |
| --- | --- |
| `js/app.js` | 本棚、全部の品、控えの画面 |
| `js/album.js` | アルバムをめくる・編集する・一点を眺める |
| `js/cut.js`, `js/segment.worker.js` | 切り抜き |
| `js/effects.js`, `js/effect.worker.js` | 写真の加工(イラスト調・油絵調)。元の写真は残す |
| `js/image.js` | 縮小、保存用データ作り、白フチ |
| `js/state.js`, `js/db.js` | iPhone内への保存(IndexedDB) |
| `js/backup.js`, `js/zip.js` | 控えの書き出しと復元 |
| `js/layout.js` | ページ上の配置の計算 |
| `js/designs.js` | ページのデザイン、紙の色、文字の色の一覧。デザインはここと `style.css` に足す |
| `sw.js` | 電波がなくても開けるようにする |

**`sw.js` 以外を直したときも、必ず `sw.js` の `SHELL` の番号を上げる。** 上げないと、iPhoneに前の版が残り続ける。

試すとき: `npm start` → http://localhost:8080 / 自動テスト: `npm test`

## 使っている部品

- 切り抜き: [U²-Net](https://github.com/xuebinqin/U-2-Net) の軽量版 u2netp(Apache-2.0)。ファイルは [rembg](https://github.com/danielgatis/rembg) の配布物。
- 計算: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1(MIT)
