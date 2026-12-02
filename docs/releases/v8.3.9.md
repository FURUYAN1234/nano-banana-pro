# Super FURU AI 4-koma System v8.3.9

## Automatic panel layout in STEP2 / 全自動のSTEP2でコマ割りを検査

When STEP2 selects a panel count for a story, a foreground figure can span a large panel and one or more smaller panels. Earlier, an invalid foreground specification could stop full-auto immediately after the first successful text API response. / STEP2が物語に合わせてコマ数を選ぶと、大ゴマの人物を周囲の小コマに重ねることがあります。以前は、この前景の指定に誤りがあると、文章APIから最初の台本を受け取った直後に全自動が停止する場合がありました。

The progress log now reports the failed layout check. STEP2 sends it back with the request for a corrected script and checks the new candidate. It makes up to three script-generation attempts, including the first. Each additional attempt uses the text API. / 配置のどこで検査に通らなかったかを進捗欄に表示します。STEP2はその理由を付けて台本の修正を依頼し、次の候補を検査します。台本の生成は初回を含めて最大3回で、再生成ごとに文章APIを使用します。

A valid script can proceed to the next stage. If all candidates have an invalid layout, open the diagnostic log to inspect the rejected script and the reason. The exported log may include writing from the project. / 検査に通った台本で次の工程に進みます。どの候補にも配置の誤りが残った場合は、「不具合調査ログ」で不採用の台本と判定理由を確認できます。書き出したログには作品の文章が含まれる場合があります。

When the script names a single receiving panel by number, STEP2 converts the number to the expected list before checking it. A valid single-panel overlap can therefore proceed on the first response. / 前景人物が重なる先として台本がコマ番号を一つ返した場合は、その番号を一覧形式に整えてから検査します。配置が正しければ、初回の応答で先へ進めます。

The GPT-5.6 Sol selector now shows the Standard short-context rates per million tokens at US$5 for input, US$0.50 for cached input and US$30 for output. / GPT-5.6 Solの表示料金を、100万トークン当たり入力5米ドル、キャッシュ読取0.50米ドル、出力30米ドルに訂正しました。 [OpenAI pricing / OpenAI公式料金表](https://developers.openai.com/api/docs/pricing)

[Web app / Web版](https://furuyan1234.github.io/nano-banana-pro/) · [User manual / 使い方マニュアル](https://furuyan1234.github.io/nano-banana-pro/downloads/super-furu-ai-4koma-full-manual-2026-10-01.pdf) · [Guide on note / noteの解説](https://note.com/happy_duck780/n/ndf063558c1f5)
