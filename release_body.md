# Super FURU AI 4-koma System v8.3.9

## Automatic panel layout in STEP2 / 全自動のSTEP2でコマ割りを検査

When STEP2 selects a panel count for a story, a foreground figure can span a large panel and one or more smaller panels. Earlier, an invalid foreground specification could stop full-auto immediately after the first successful text API response. / STEP2が物語に合わせてコマ数を選ぶと、大ゴマの人物を周囲の小コマに重ねることがあります。以前は、この前景の指定に誤りがあると、文章APIから最初の台本を受け取った直後に全自動が停止する場合がありました。

The progress log now reports the failed layout check. STEP2 sends it back with the request for a corrected script and checks the new candidate. It makes up to three script-generation attempts, including the first. Each additional attempt uses the text API. / 配置のどこで検査に通らなかったかを進捗欄に表示します。STEP2はその理由を付けて台本の修正を依頼し、次の候補を検査します。台本の生成は初回を含めて最大3回で、再生成ごとに文章APIを使用します。

A valid script can proceed to the next stage. If all candidates have an invalid layout, open the diagnostic log to inspect the rejected script and the reason. The exported log may include writing from the project. / 検査に通った台本で次の工程に進みます。どの候補にも配置の誤りが残った場合は、「不具合調査ログ」で不採用の台本と判定理由を確認できます。書き出したログには作品の文章が含まれる場合があります。

When the script names a single receiving panel by number, STEP2 converts the number to the expected list before checking it. A valid single-panel overlap can therefore proceed on the first response. / 前景人物が重なる先として台本がコマ番号を一つ返した場合は、その番号を一覧形式に整えてから検査します。配置が正しければ、初回の応答で先へ進めます。

The GPT-5.6 Sol selector now shows the Standard short-context rates per million tokens at US$5 for input, US$0.50 for cached input and US$30 for output. / GPT-5.6 Solの表示料金を、100万トークン当たり入力5米ドル、キャッシュ読取0.50米ドル、出力30米ドルに訂正しました。 [OpenAI pricing / OpenAI公式料金表](https://developers.openai.com/api/docs/pricing)

## Saving editable SVG and PSD files / 編集用SVG・PSDの保存

The SVG and PSD save buttons identify the three layers and warn about the cost of a new background edit. The format and layer names stay visible on retry. A charge applies only when the selected image provider receives a new request to reconstruct artwork behind a balloon. The two formats can reuse the reconstruction for the same page, provider and settings. / SVGとPSDの保存ボタンには三つのレイヤーと「API料金あり」を表示し、再試行時も形式とレイヤー名が残ります。料金がかかるのは、フキダシの裏を新しく補完するよう画像AIに依頼するときです。同じ原稿・プロバイダー・設定では、両形式で補完済みの絵を使えます。

While a file is being prepared, Emergency Stop cancels the remaining work and the app locks other editing and generation controls. A prepared SVG or PSD can be downloaded again without another API charge. Check the browser’s download list for the transfer and its destination. The browser controls a transfer that has already started, and the provider may bill a request it has already accepted. / 手動保存の準備中は編集や生成がロックされ、残りの処理は「緊急停止」で中断できます。準備済みのSVG・PSDは追加料金なしで再ダウンロードできます。転送状況と保存先は、ブラウザーのダウンロード一覧で確認します。転送開始後の操作はブラウザーで行い、画像APIがすでに受理した処理には料金がかかる場合があります。

[Web app / Web版](https://furuyan1234.github.io/nano-banana-pro/) · [User manual / 使い方マニュアル](https://furuyan1234.github.io/nano-banana-pro/downloads/super-furu-ai-4koma-full-manual-2026-10-01.pdf) · [Guide on note / noteの解説](https://note.com/happy_duck780/n/ndf063558c1f5)
