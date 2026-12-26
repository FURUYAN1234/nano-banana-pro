# Earlier release notes / 過去の更新履歴

[Current version and installation / 最新版の説明と導入手順](README.md)

### v8.8.3 (2026-12-24)

- [Foreground continuity, camera direction and review / 枠を越える人物の連続性、撮影方向と査読](docs/releases/v8.8.3.md)

### v8.8.2 (2026-12-23)

- [Muse export, Gemini layouts and controls / Muse用コピー、Geminiのコマ割り、操作画面の整理](docs/releases/v8.8.2.md)

### v8.8.1 (2026-12-22)
- **[Fix & UX]** The manga skill now checks layout and panel crossings in new scripts, applied pages and final prompts, then reviews the saved artwork. Drawing behavior is unchanged from 8.8.0. / 作画本体は8.8.0のまま、漫画制作スキルで新作のコマ割りと人物の枠越えを台本・適用後・最終作画指示で照合。保存原稿で身体のつながりを確認。

### v8.8.0 (2026-12-21)
- **[Drawing]** For a foreground figure crossing a narrow gutter, the page and both panels now identify the exit edge, entry edge and destination. The direction keeps the face and gesture readable while preserving the scripted camera. / 白い溝をまたぐ前景人物について、ページ全体と両コマに越える辺と受け側の位置を示します。台本の画角を保ち、手前の部位だけが過大にならないよう調整しました。
- **[Fix & UX]** STEP4 keeps numbered previs thumbnails in the progress pane after API drawing and follows the selected manuscript. / STEP4のAPI作画後も、進捗窓で表示中の原稿に使ったプレビズをコマ番号とともに確認できます。

### v8.7.9 (2026-12-20)

- **Monochrome drawing and PNG / 白黒描画とPNG** — STEP4 offers Standard, open highlights, directional hatching and grouped blacks for monochrome pages. The app prepares a 600 dpi, portrait A4, 1-bit screentone PNG locally for display and ordinary PNG saving. Edits continue from the source in history. At some zoom levels the screen can show moiré. Inspect the saved PNG at 100% if needed. / 白黒ページのSTEP4に「標準」「光の余白」「彫りの陰影」「墨の重心」を追加しました。表示と通常のPNG保存では端末内でA4縦・600dpi・1ビットの高画質網点原稿を作ります。再編集は履歴の元画像から始めます。表示倍率によってモアレが見えるときは、保存PNGを100％表示で確かめてください。
- **Background detail and action panels / 背景と動作コマ** — Choose Let AI decide, Draw detailed backgrounds or Emphasize simplification. When removing scenery leaves an awkward one-sided gap in an action panel, the drawing model can use a fitting hand-drawn sound effect, a small fragment from an existing object or a foreground detail. The script controls purposeful space for silence, dialogue and frame crossings. / 背景は「AIおまかせ」「背景をしっかり描く」「省略を強める」から選べます。背景を省いて動作コマの片側に不自然な空きが出た場合、作画AIは手描きの擬音、既存物からの小さな飛散、前景で構図を整えることがあります。台本で意図した静寂・余韻、台詞・枠越えの余白は保ちます。
- **3D background and GLB previs / 背景・GLBプレビズ** — STEP3 prepares a recurring location and camera views. Just before STEP4 API drawing, suitable previs renders locally. The progress pane shows its status and numbered panel thumbnails. Create previs starts on, with an independent option to save the used reference and layout. STEP1 accepts supported static GLB 2.0 backgrounds and props. / STEP3で同じ場所の配置と視点を用意し、STEP4のAPI作画直前に必要なプレビズを端末内で作ります。進捗窓には作成状況と使用コマの番号付き縮小画像が出ます。「プレビズを作る」は既定オンで、作画に使った参照画像と配置データの保存は別の設定です。STEP1では対応する静的GLB 2.0の背景・小物を取り込めます。
- **STEP2 camera validation / STEP2の撮影位置判定** — STEP2 recognizes a viewpoint described relative to a visible surface, such as a close-up from the front right, slightly above the display table top. The validator preserves the specified horizontal direction and shot size. / STEP2では「展示台の天板より少し高い右前方からの寄り」のように、物の面を基準にした撮影の高さを読み取ります。水平方向の指定と寄りの画角も保持します。

### v8.7.8 (2026-12-18)

STEP2 restores unchanged page settings omitted by a text revision and checks the approved geometry. STEP3 keeps readable inscriptions on clothing, signs and objects in the scene description and preserves the balloon count. / STEP2の構成修正で省略されたページ設定は採用済みの台本から補い、元のコマ配置と一致するかを検査します。STEP3では衣装や看板、小道具の読める文字を絵の指示に残し、吹き出しの台詞と分けます。

### v8.7.7 (2026-12-17)
- **[STEP4]** Added a separate repair decision step, with GPT-6.3 Astra as the OpenAI default. The page shows the evidence and reasons for repair, retention or further review. / STEP4に修正要否の判断を独立して追加し、OpenAI接続時はGPT-6.3 Astraを初期値にしました。修正・維持・要確認の根拠と理由を原稿に表示します。
- **[STEP2]** Corrects mismatches between the four corners of a slanted panel and the page frame while preserving panel placement. / 斜めコマの四隅と外枠が一致しない場合、紙面上のコマの位置を保ったまま自動補正します。
- **[MCP]** The job list returns a lightweight page of up to 100 statuses and can read older jobs by cursor. The SDK regression covers 80 large records, exactly 100 records, and 127 records across pages, with full details available by job ID. / ジョブ一覧を最大100件ずつの軽量な状態一覧にし、カーソルで過去のジョブを取得できるようにしました。SDKの回帰検証は大型履歴80件、100件ちょうど、127件の複数ページと、ジョブIDによる詳細取得を対象とします。

### v8.7.6 (2026-12-16)
- **[CLIP]** Windows export fits finer editable strokes and adjusts the raster underlay at neutral edges. The CLIP section includes a comparison and an editing example. / Windows版で細い筆線をベクターとして取り出し、無彩色の縁で下絵の濃さを調整します。CLIPの節に比較図と編集例を掲載しました。

### v8.7.5 (2026-12-16)
- **[Security]** Move Gemini credentials out of request URLs in the bundled FourPanel node, reject redirects, and update the development dependency semver to 6.3.2. / 付属のFourPanelノードでGeminiの認証情報をURLからヘッダーに移し、転送を拒否します。開発用のsemverを6.3.2に更新しました。
- **[Camera]** STEP2 now accepts compound Japanese exclusions such as 「魚眼歪みなし」. Drawing instructions retain the intended perspective without adding fisheye distortion. / STEP2で「魚眼歪みなし」を魚眼の使用指示と誤認して止まる問題を修正しました。指定した遠近感を保ち、描画指示に魚眼の歪みを加えません。

### v8.7.4 (2026-12-13)
- **[Fix & UX]** Fix STEP2 inset and bleed boundary handling and distinguish subject gaze from camera pitch. When color free layouts exceed the STEP3 image prompt budget, shorten shared instructions and retain the authored scenes and effects. / STEP2の差し込み小コマ・タチキリの境界と、人物の視線によるカメラ角の誤判定を修正します。STEP3のカラー自由配置で描画指示が上限を超えた場合は、共通説明を短くし、台本と各コマの演出を保持します。
- **[Drawing & Review]** Bind localized motion blur to the specified contour and treat a visibly absent required breakout as an omission. / 局所モーションブラーを指定部位の輪郭に結び付け、指定した枠越えが描かれていない場合は画像検査で欠落として扱います。
- **[Gemini MCP]** Retain long Gemini prompts and expose `geminiImageSize` for project/page settings. / Geminiの長文作画指示を保持し、MCPの作品・ページ設定へ `geminiImageSize` を追加します。
- **[Image QA]** Use confirmed whole-page evidence for a targeted repair when the named crossover is absent and panel coordinates remain inconclusive. / コマ境界の座標が確定しない場合も、欠落が確認できた枠越えは原稿全体から対象を絞って修正します。

- **[Gemini Image QA]** Gemini image reviews use a larger response limit for complete observations of dense pages. Crossover instructions keep the receiving scene in one frame and keep the crossing silhouette on a separate drawing layer. / Geminiの画像検査では、情報量の多いページの観察結果を最後まで返せるよう、応答上限を拡大しました。枠越えでは、受けコマの場面を一枠に収め、はみ出す輪郭をその手前の描画レイヤーとして扱います。

- **[Artwork and QA]** When a panel specifies local motion blur, the drawing prompt softens that contour in the direction of movement and keeps the other details sharp. A confirmed surplus frame or corroborated absence of the specified crossover can trigger one repair. / 局所モーションブラーを指定した輪郭は動く方向に短くにじませ、指定外の輪郭は鮮明に保つ描画指示にしました。余分な枠が確定した場合や、指定の枠越えが描かれていないと裏付けられた場合は、修正を1回実行できます。

- **[OpenAI Prompt Budget]** OpenAI image requests with attachments count line endings as they appear in the multipart request. Prompt compaction preserves authored dialogue, art direction and camera work. / OpenAIの参照画像つき作画では、送信に使う改行を含めて文字数を計算します。上限に近い場合は重複する描画指示をまとめ、台詞・演出・撮影指定を保持します。

- **[Cast and Motion Review]** The cast check respects characters who are outside the panel or only mentioned. Verifiable extra frames and interrupted cross-panel poses can trigger one targeted correction. A requested motion blur is checked on the moving contour while the faces, letters and other story details stay sharp. / 画面にいない人物や言及だけの人物をキャストの人数から除きます。余分なコマや途切れた枠越えに実画像の根拠がある場合は、対象を絞って一度修正します。モーションブラーを指定した箇所は動く輪郭で確認し、顔・文字・その他の描写を鮮明に保ちます。

### v8.7.3 (2026-12-13)
- **[Fix & UX]** Correct reversed reading order in STEP2 free layouts while preserving the manuscript and panel crossings. / STEP2の自由配置でコマの読順が左右逆になった場合に、台本と枠越えを保持して配置を補正します。

### v8.7.2 (2026-12-12)

- GPT-6.3 Astra (`gpt-6.3-astra`) is an optional entry in the OpenAI model menu. Releases preserve the existing default and automatic model priority. / OpenAIのモデル選択にGPT-6.3 Astra（`gpt-6.3-astra`）を追加しました。既定モデルと従来の自動選択順はそのままです。
- GPT-6.3 Astra Standard rates per million tokens are USD 8 for input, USD 0.40 for cached input and USD 40 for output. For a request above 272,000 input tokens, the entire request uses rates of USD 16, USD 0.80 and USD 60 respectively. / GPT-6.3 Astra の Standard 参考単価は、100万トークンあたり入力 8 米ドル、キャッシュ済み入力 0.40 米ドル、出力 40 米ドルです。入力が 272,000 トークンを超えると、その要求全体に順に 16、0.80、60 米ドルの単価が適用されます。 [Official OpenAI rates / OpenAI公式料金](https://developers.openai.com/api/docs/models/gpt-6.3-astra)
- Published rates were reviewed on December 12, 2026. / 2026年12月12日に公式料金を照合しました。

### v8.7.1 (2026-12-12)

STEP4 shows the layer and recomposition results after saving. Expanding the results does not run another check or call an API. Product names now use their official spelling. / STEP4では保存時に自動で検査します。「分解した層と再合成の検査結果」は必要なときだけ表示でき、開閉による再検査やAPI通信はありません。MiniMax H3、ComfyUI、CLIP STUDIO PAINTの表記も統一しました。

### v8.7.0 (2026-12-11)

STEP4 can separate crossed ink and export editable tone and color layers in SVG, PSD and CLIP. A reconstruction check reports pixel differences. The Gemini restoration step pads the temporary edit canvas and maps the result back to the original page. / STEP4で交差線を扱いやすくし、トーンや色を分けたSVG・PSD・CLIPを保存できます。再合成した絵との差を画素数で表示します。Geminiでフキダシの裏を補うときは編集用の余白を設け、元のページ座標へ戻します。

### v8.6.0 (2026-12-11)

OpenAI saved-page review can make extra billable comparisons for large reference sets. Each comparison keeps the full saved page. The app preserves all findings, including uncertain results. / OpenAIで保存ページと前ページ・設定画のデータが大きい場合、原寸のまま複数回に分けて査読します。追加のAPI料金がかかる場合があります。未確認を含め、各回の指摘を残します。

- Saved-page review follows printed numbering and uses visible evidence for transfers across camera cuts. / 保存画像の査読で誌面の番号を参照し、切り返しの前後で受け渡しの根拠を確認します。
- Saved selections retain their image identity through final review. Both production skills check the delivery version and record decisions on disputed findings. / 採用原稿と査読対象の対応を保持します。単体・連携スキルの両方で納品版と指摘への判断を記録します。

### v8.5.9 (2026-12-11)
- **[Fix & UX]** STEP 3 now recognizes a silent guest by a short role name when the script identifies a single speaker. It preserves age annotations and dialogue. / 無言のコマでゲストの呼び名が短くても、台詞の話者と一意に対応すれば前景の人物として認識します。年齢の注記と台詞を保持します。

### v8.5.8 (2026-12-10)
- **[Fix & UX]** Improved non-grid layouts, natural panel breakouts, artwork review, and large manuscript saves through Manga MCP. / 非格子のコマ割り、自然な枠越え、作画検査、漫画MCPの大きな原稿の保存を改善。

### v8.5.7 (2026-12-10)
- **[Fix & UX]** Send panel layout as drawing instructions and attach separate style samples. Recheck retained pages with OpenAI. / 作画へコマ配置を文章で渡し、使う画風見本を個別に添付。OpenAIも同じ原稿の再検査に対応。

### v8.5.6 (2026-12-09)
- **[Fix & UX]** Gemini now supports Nano Banana 3, four to eight free-layout panels, multipage books and panel editing. A4 output refines the margins and row spacing. Illustrated book covers fill the page. / GeminiにNano Banana 3、自由配置4～8コマ、複数ページ、コマ編集を追加しました。A4の外周と段間を整え、1枚絵の表紙はタチキリで保存します。

### v8.5.5 (2026-12-08)
- **[Fix & UX]** Add PDF guides for the standalone and five-app production skills / 単体と5アプリ連携の制作スキル説明書を追加

### v8.5.4 (2026-12-08)
- **[Fix & UX]** Full Auto can be queued during manual steps 2, 3 and 4. It continues from the finished scenario or drawing prompt and saves the current image once. / 手動のSTEP2・3・4の処理中にもフルオートを予約できます。STEP2は作成した台本を、STEP3は構築した描画指示を引き継ぎます。STEP4は生成中の画像を一度だけ保存します。

### v8.5.3 (2026-12-08)
- **[Fix & UX]** Reuse an existing Python environment that supports CLIP export during first launch on Windows. / Windows版の初回起動で、クリスタ保存に使える既存のPython環境を再利用します。

### v8.5.2 (2026-12-07)
- **[Fix & UX]** CLIP export saves the speech balloon shape and lettering on separate layers. / CLIP書き出しで、フキダシの形とセリフを別々のレイヤーに保存します。

### v8.5.1 (2026-12-07)
- **[Fix & UX]** Panel breakouts preserve the original pose and wrist orientation. Cross-panel contact follows explicit story direction. / 手・足・頭の枠越えで元コマの姿勢と手首の向きを保ち、隣のコマへの接触は原案に指定がある場合だけ扱います。
- **[Windows]** The first launch prepares the CLIP save environment from official packages when needed. / Windows版は初回起動で、CLIP保存に必要な環境を公式配布物から準備します。
- **[Fix & Diagnostics]** STEP1 keeps material descriptions usable when the window width changes. Browser error logs record the error category and where it occurred when the browser provides a location. / STEP1で画面幅を変えても素材説明欄を表示できるようにし、ブラウザーのエラーを種類と取得できた行・列で記録します。

### v8.5.0 (2026-12-06)
- **[Fix & UX]** Add native CLIP export and optional production metadata for PNG, SVG, PSD, and CLIP / クリスタのCLIP保存と、PNG・SVG・PSD・CLIPの制作情報切り替えを追加

### v8.4.9 (2026-12-06)
- **[Fix & UX]** Save PNGs from one STEP4 button. Review the optional image check, automatic repair, and extra API charges before generating. / PNGはSTEP4のボタン1つで保存できます。生成前に画像検査・自動修正の設定と追加のAPI料金を確認できます。

### v8.4.8 (2026-12-06)
- **[Fix & UX]** Added camera examples in STEP2 and a speech-balloon period switch in STEP3. Draw and review one continuous hand across panels, including visible fingertips when requested. / STEP2に構図・カメラの記入例を追加。STEP3で吹き出しの句点を切り替え。枠を越える手のつながりと指先の指定を作画・検査に反映。

### v8.4.7 (2026-12-05)
- **[Fix & UX]** Improve the timing of visual clues and reveals / 手掛かりを見せる順番と見せ場の演出を強化

### v8.4.6 (2026-12-04)
- **[Fix & UX]** Plan scene transitions and silent beats in scripts and restore clean installations / 場所の切り替えと無言の間を台本で設計し、新規インストールを修復
- **[Fix]** Keep readable prop labels in the scene during STEP3 prompt assembly. / STEP3で箱や看板の文字を場面内の印字として保持し、誤って台詞や話者を追加する問題を修正。
- **[Fix]** STEP4 can verify a balloon tail starting just outside its speaker’s head and can verify an unoccupied panel from independently empty head and body observations. / STEP4で、話者の頭のすぐ外から伸びる吹き出しの尾と、頭・身体の両方が映っていない無人コマの検査を修正。

### v8.4.5 (2026-12-04)
- **[Fix & UX]** The standalone and five-app production skills can choose and verify panel-specific drawing styles when they serve the story. / 単体と5アプリ連携の制作スキルに、物語に合わせたコマごとの絵柄指定と点検を追加。

### v8.4.4 (2026-12-04)
- **[Fix & UX]** Guide the eye through off-center composition and preserve motion blur on the moving contour / 主役から手掛かりへ誘導する非対称構図と、動く輪郭だけに入れる局所ブラーを強化

### v8.4.3 (2026-12-04)
- **[Fix & UX]** Check tail-less monologue captions in the intended reading order and retain correctly lettered captions. / 尾のない独白枠の文字と順序を正しく査読し、台本どおりの独白を再修正しない。

### v8.4.2 (2026-12-03)
- **[Fix & UX]** Show the normal save path and provide Chrome, Edge and Codex browser guidance in the initial save check. Document standalone creation and optional integrations. / 初回確認で現在の保存方法を示し、Chrome・Edge・Codex内蔵ブラウザーの手順を案内。単体制作と任意の連携手順を説明

### v8.4.1 (2026-12-03)
- **[Full-auto and exports / 全自動と保存]** Choose the panel count from the story beats, carry on-screen cast into drawing, inspect each work’s production log, and save the page as PNG, layered SVG, or PSD with the same production record. / 展開に合うコマ数を選び、登場人物を描画指示へ引き継ぎます。作品ごとの制作ログを確認し、同じ制作情報付きのPNG・レイヤー付きSVG・PSDで保存できます。

### v8.4.0 (2026-12-03)
- **[Fix & UX]** Preserve panel art styles and verify automatically saved production PNG files on Windows. / コマ別の画風指定と自動選択を整え、Windowsで制作情報付きPNGの自動保存を確認してから完了を表示。

### v8.3.9 (2026-12-02)
- **[Fix & UX]** When an automatically composed page fails validation in STEP2, the app identifies the failed layout check and requests a corrected script. / 全自動のSTEP2でページ構成に誤りがあるとき、該当箇所を示して台本を再生成します。
- **[SVG / PSD]** Save buttons identify the layers and possible background-edit charge. Emergency Stop cancels an export in progress, and the prepared file can be downloaded again without another API request. / 保存ボタンにレイヤーと背景編集の料金を表示します。書き出し中は緊急停止でき、準備済みのファイルはAPIを使わずに再ダウンロードできます。

### v8.3.8 (2026-12-02)

- **[STEP4 export]** Save a PSD with full-resolution raster art, embedded artwork vectors and editable balloon groups. Reuse the reconstructed artwork from a matching SVG export. / 原寸のラスター、埋め込みの絵のベクター、フキダシごとの編集用グループをSTEP4からPSDへ保存します。同一条件ではSVGと補完済みの絵を共用します。

### v8.3.7 (2026-12-02)
- **[Fix & UX]** Fitted curves preserve ink junctions, balloon rims and letter counters in enlarged layered SVG exports. / SVG保存時に絵の線、フキダシの縁、印刷字形を曲線で復元。線の交点と台詞の穴を保持し、拡大時の階段状の縁を低減。

### v8.3.6 (2026-12-02)
- **[Fix & UX]** STEP4 can save full-resolution artwork with the balloons removed, editable vector artwork and vector balloons in one SVG. / STEP4で、フキダシを除いた原寸のラスター、編集できる絵のベクター、フキダシのベクターを1つのSVGに保存できます。

### v8.3.5 (2026-12-01)
- **[Fix & UX]** Keep the STEP4 panel editor and original page on screen throughout AI outline inspection. / STEP4で画像からコマをAI解析したときに編集欄が閉じる不具合を修正。処理中も元の原稿と選択欄を表示します。

### v8.3.4 (2026-12-01)
- **[Fix & UX]** The manga skill now checks wrist orientation, balloon speakers and closing lettering. It also covers action framing and how to verify the complete published work. / 制作スキルに手首・話者・終幕文字の照合を追加。アクションの画角と、公開前後の全ページ確認を改訂。

### v8.3.3 (2026-12-01)
- **[Fix & UX]** Full-auto now starts STEP2 and selects its news categories when you enter a character profile after enabling it or enable it during sheet recognition. Turning continuous loop off cancels the pending next story, and an image review timeout clears the loop state used on restart. / 全自動を先にONにして人物設定を貼り付けたときと、設定画の認識中にONにしたときに、STEP2が題材を自動選択して始まるよう修正しました。連続ループをOFFにした直後の次作予約と、画像検査が時間切れになった後のループ状態も修正しました。

### v8.3.2 (2026-12-01)
- **[Fix & UX]** Recover interrupted panel borders and edit inside selected outlines. Check visible finger counts and shoulder alignment across speech balloons. / 途切れたコマ枠の検出と輪郭を選ぶ部分修正を追加。手指の本数と吹き出しに隠れた腕の付け根の検査を改善。

### v8.3.1 (2026-11-30)
- **[Fix & UX]** Correct cross-panel cast counts and staging for natural limb reach and visible grip contact across horizontal and vertical gutters. / 上下左右の枠越えで手足が引き伸ばされる要因を修正。隣のコマの人物と受け取った物の持ち主を正しく数え、握る指の接触を作画指示と画像検査で扱う。

### v8.3.0 (2026-11-30)
- **[Fix & UX]** Preserve panel framing during edits and scope reference art to the approved subjects. Honor author and publication choices in the production skill. An optional room layout supplies landmark sightlines while preserving camera direction and action. / コマ修正後の片方向の帯と設定画への別人物の混入を改善。汎用制作スキルで作者指定と投稿条件を尊重。室内の見取り図を使うと、撮影位置から背景の目印の重なりを計算します。

### v8.2.9 (2026-11-30)
- **[Fix & UX]** OpenAI book planning assigns the story to pages before selecting one to eight panels per automatic page. Author-specified counts and supplied or approved layouts carry forward. / OpenAIの複数ページ制作は物語のページ配分を決めてから、おまかせの本文を1〜8コマで構成します。作者指定・持ち込み・承認済み台本のコマ割りを引き継ぎます。

### v8.2.8 (2026-11-30)
- **[Fix & UX]** STEP2 recognizes close-ups from a height relative to a scene object and carries the specified viewpoint into STEP3. / STEP2で基準物より上または下からの寄りを正しく読み取り、指定の撮影位置をSTEP3へ渡します。

### v8.2.7 (2026-11-29)
- **[Fix & UX]** Stage an action beat with a large panel, foreshortening and frame crossings. The new full guide shows color and monochrome examples. / 物語の動きに合わせて大ゴマ・強い短縮・枠越えを組み立て、カラーと白黒の作例を全機能動画で紹介。

### v8.2.6 (2026-11-28)
- **[Fix & UX]** Place sound lettering at its source and preserve silent beats. Direct motion blur, material-colored trails and actions crossing diagonal panels in free layouts. / 音源に沿う描き文字と無音の間を両立し、自由配置で紙のブラー、袖や道具の残像、斜め枠を越える動作を指定できます。

### v8.2.5 (2026-11-28)

- If an MCP heartbeat is briefly interrupted, the app checks the existing connection again. / 一時的にMCPの接続確認が途切れたときは、同じ接続で確認をやり直します。
- **[Save]** Single-page generation downloads a PNG with embedded production details. Use **PNGを保存** to save another copy. Browsers that support the file picker let you choose its name and location. Other browsers use their download settings. MCP keeps each work’s pages and JSON together in its project folder. / 通常画面では、1ページ漫画を生成すると制作情報付きPNGをダウンロードします。「PNGを保存」で同じ原稿をもう一枚保存できます。保存画面に対応するブラウザーでは、ファイル名と保存場所を選べます。それ以外ではブラウザーのダウンロード設定が使われます。MCPで制作した作品は、各ページのPNGとJSONを作品フォルダーにまとめます。
- **[Layout]** Added authored diagonal panel borders and distinct insets to OpenAI free page layouts, including character crossings over shared diagonal borders. / OpenAI自由配置で斜め枠と独立した差し込み小コマを指定できます。斜めの共有辺にも人物をまたがせられます。
- **[Fix & UX]** Retry the first OpenAI text model once if the network fails before an HTTP response. / OpenAIの文章処理でHTTP応答前に通信が切れた場合、最初のモデルで1回だけ再試行します。

### v8.2.4 (2026-11-27)
- **[Fix & UX]** Fixed STEP2 incorrectly rejecting rectilinear wide-angle scripts when the camera explicitly excludes fisheye. / STEP2で「魚眼にはしない」などの否定表現を正しく判定し、直線投影の広角台本が誤って停止する問題を修正。

### v8.2.3 (2026-11-27)

- Updated the bundled manga production skill to confirm and assign changed-outfit sheets before drawing, check dialogue eyelines, and compare panel borders and artwork size after localized edits. / 同梱の漫画制作スキルを更新。作画前に着替え後の設定画を採用して割り当て、対話コマで視線の先を確認し、部分修正後は枠とコマ内の絵の大きさを見比べます。

### v8.2.2 (2026-11-26)
- **[Fix & UX]** Improved cast identification in the manga skill, restored manual controls after MCP disconnect, and removed newly introduced blank bands in panel edit candidates / 漫画制作スキルの人物識別を改善し、MCP切断後の操作ロックとコマ修正候補に増えた余白を修正

### v8.2.1 (2026-11-25)

- Updated the bundled MCP manga production skill to plan direction around each scene, including quiet exchanges, tension and reveals across a page turn. / 同梱のMCP漫画制作スキルを更新し、静かな会話、緊張感、ページをめくった先の見せ場など、場面の狙いに合わせて演出を組み立てます。
- A complete recommended script is the default. When a choice matters, the skill provides both complete scripts, their differences and a recommendation. / 基本はおすすめ台本一案です。選択で印象が変わる場合は二案の全文、違いとおすすめの理由を示します。

### v8.2.0 (2026-11-25)
- **[Fix & UX]** Carry explicitly authored eye-level book cameras into drawing and review, and hide borders and gutters behind crossing bodies and clothing / MCP本文のアイレベル指定を作画と査読へ引き継ぎ、枠越えする身体・衣装の後ろで枠線と溝を止める

### v8.1.9 (2026-11-24)
- **[Fix & UX]** STEP2 recognizes upward shots specified from a position close to the floor or ground, avoiding needless regeneration or interruption. / STEP2で床や地面に近い撮影位置から上向きに捉えるカメラ指定をアオリとして扱い、台本の不要な再生成や停止を防ぎます。

### v8.1.8 (2026-11-24)
- **[Fix & UX]** Continuous book rendering after script and character sheet approval, with page and final automated review / 台本・設定画確認後の連続作画、ページ単位と全ページでの自動査読

### v8.1.7 (2026-11-23)
- **[Fix & UX]** Fix shallow low-angle camera validation and add manga skill checks for gaze, action payoff, and balloon order. / 浅いアオリの画角判定を修正し、漫画制作スキルに視線・動作の決着・吹き出し順の確認を追加。

### v8.1.6 (2026-11-22)
- **[Fix & UX]** Color manga pages with no reference images use the written cast and each panel’s original action. / 参照画像0枚のカラー漫画では、STEP1の人物設定と各コマの原文から作画指示を組み立てます。

### v8.1.5 (2026-11-22)
- **[Fix & UX]** Accept valid STEP2 camera origins and retain the source script in JSON after page edits / STEP2の撮影起点の判定を修正し、画像修正後のJSONに元の台本を保存

### v8.1.4 (2026-11-21)
- **[Fix & UX]** Recognized silent foreground guests described by their attire and preserved inherited cast descriptions in the scenario review. / 元コマで着用衣装を示した無言の前景人物を認識し、台本の品質レビューで既存の人物設定を引き継ぐ。

### v8.1.3 (2026-11-21)
- **[Fix & UX]** Fixed foreground recognition for silent characters moving on stairs and added a required field to the scenario review example. / 無言で階段やタラップを上り下りする前景人物の判定を修正し、台本の品質レビューに必須の項目を応答例へ追加。

### v8.1.2 (2026-11-21)
- **[Fix & UX]** Add independent footer watermark text and full-manuscript reading guidance. / 下部ウォーターマークの左右別編集と作品通読の制作手順を追加。

### v8.1.1 (2026-11-20)
- **[Fix & UX]** Default watermarks to off in the public release. Keep role labels out of dialogue and improve source, gaze and redraw guidance. / 公開版のウォーターマークを初期状態でオフに変更。役名札が台詞に混ざる問題を修正し、原典・視線・描き直しの制作手順を更新。

### v8.1.0 (2026-11-20)
- **[Fix & UX]** Separate personal manga preferences from the bundled skill, distinguish inspection from diagnostic errors, and count image edit prompts as transmitted / 配布スキルの個人既定を分離し、診断ログの確認表示と画像編集の文字数判定を改善

### v8.0.9 (2026-11-19)

- Ordinary builds now generate MCP build metadata. The Windows production workspace checks the installation and build before opening. / 通常のビルドでMCPの照合情報も生成します。本番の保存領域を開く前に導入元とビルドの一致を確かめます。
- Image stream refusals are reported as safety refusals, with the provider error code preserved when available. / 画像APIのストリームで届く安全判定の拒否を正しく案内し、提供元のエラーコードがあれば保持します。
- The manga skill checks panel dimensions during lettering edits, the effect of overlapping foregrounds on adjacent panels, rear-view readability, and costume and prop continuity. / 漫画制作スキルに、文字だけを直すときのコマの寸法、隣のコマに重なる前景、後ろ姿の読みやすさ、ページをまたぐ衣装と小道具の確認を追加しました。
- The production checklist includes the final sharing decision. Uploads start with a file-chooser listener and end after the chooser is verified closed. / 完成作品のSNS掲載確認を手順に含め、画像添付はファイル選択の待ち受けから閉じたことの確認まで行います。

### v8.0.8 (2026-11-19)

- When an earlier MCP screen is idle, it can be replaced through an authorized pairing link. The server protects queued, running and unresolved work. / 旧画面が待機中なら、許可を得た接続用URLでMCPの操作先を切り替えられます。待機ジョブ・処理中・結果不明の処理は保護します。
- A registered Windows MCP client launches the latest verified installed app when needed and reuses the existing service. Installation and updates remain separate operations. / 登録済みのWindows MCPクライアントは必要に応じて導入済みの検証済み版を起動し、稼働中のサービスは再利用します。導入・更新は別の操作です。
- Image review reads the actual watermark setting when deciding whether product credits belong on a page. / 画像検査は実際のウォーターマーク指定を読み、左右の製品クレジットが必要なページかを判断します。
- The updated manga skill checks character breakouts, gaze, body continuity, speed lines and selective motion blur. G-pen direction strengthens focal contours in normal panels and uses heavier marks in action and comedy. The skill checks perspective cues and reads balloon sequence and speaker attribution independently. Author credit belongs at the lower right when requested. The workflow supports limiting product watermarks to the final page. / 漫画制作スキルに人物の枠越え、視線、胴と脚のつながり、流線と局所ブラーの確認を追加しました。Gペンは通常画風でも要所の輪郭を強め、アクションとギャグでは太線や黒ベタを効かせます。画角の手掛かりと、吹き出しの順・話者を実画像で確認します。作者名の右下配置と、製品ウォーターマークを最終ページに限る指定に対応しました。
- The Windows app ZIP and the standalone skill ZIP use the same skill source. / WindowsアプリZIPと単体スキルZIPは同じスキル原本から配布します。

### v8.0.7 (2026-11-18)
- **[Skill]** Check decisive panels without lettering, trace hands and tools in perspective, specify what to keep in revisions, and record the intended and observed effects in examples. / キメゴマは台詞と擬音を隠して読み、手と道具を一つの画角で確認します。修正箇所と保つ点を分け、見本では狙いと実画像を記録します。
- **[Skill]** Keep product credits on the final page of a multi-page manga. / 複数ページでは左右の製品クレジットを最終ページにまとめ、作者名と通し番号は個別に扱います。

### v8.0.6 (2026-11-18)
- **[Fix & UX]** The manga skill handles MCP recovery and checks approval for the script, character sheets, each page and social sharing. / 漫画制作スキルがMCP切断時の復旧と、台本・人物設定・各ページ・SNS掲載の確認を進めます。

### v8.0.5 (2026-11-18)
- **[Fix & UX]** Fix panel and ending validation, retain superseded page pairs, sync the manga skill at launch, and add GPT-6.2 models and pricing. / 台本のコマ見出し・結末判定を修正。採用ページの旧版保存、起動時のスキル更新、GPT-6.2と参考単価に対応。

### v8.0.4 (2026-11-17)
- **[Fix & UX]** Design book-page emphasis and foreground crossings from the story, with prior-page structure context / 複数ページの見せ場と前景・枠越えを物語から設計し、前ページの構成を比較

### v8.0.3 (2026-11-17)
- **[Fix & UX]** Improved startup progress and manual links. Updated scenario-writing guidance, cover and per-page settings, stale-plan invalidation, abbreviated cast names and silent-actor counts, and retained model provenance. Added a required pre-release skill review. / 起動進捗とマニュアル配置を改善。シナリオ制作スキル、表紙とページ設定、計画変更時の旧状態失効、日本語の省略名と背景人物の人数判定、使用モデルの保存を修正。スキル見直しを公開前の必須検査に追加。

### v8.0.2 (2026-11-17)
- **[Fix]** While editing page-composition JSON, incomplete syntax no longer stops the whole screen: the input is retained so editing can continue. Invalid composition still blocks generation until corrected; the app does not rewrite the input. / 構図JSONを編集中でも画面全体を停止せず、入力を保持して修正を続けられます。不正な構図は修正まで生成不可のままとし、入力を自動で書き換えません。
- **[Fix & UX]** Support OneDrive Desktop shortcuts and continue app startup when shortcut creation fails; installer path protection remains unchanged. / OneDriveのデスクトップでもショートカットを扱い、作成失敗で本体起動を止めないようにしました。インストール先の保護は維持します。

### v8.0.1 (2026-11-17)
- **[Fix & UX]** Route the app ZIP start_app.bat through the shared launcher and clarify skill ZIP setup. / アプリZIPのstart_app.batを共通ランチャーへ統一し、スキルZIPの導入案内を整理。

### v8.0.0 (2026-11-16)
- **[MCP & Multipage]** Added shared-engine MCP control, an installable production skill, persistent projects and references, explicit 1–8-panel OpenAI book pages, and per-page PNG/JSON saving. / 共通制作エンジンのMCP操作、配布スキル、作品・資料の継承、OpenAIの1～8コマの複数ページ制作、ページごとのPNG／JSON保存を追加。
- **[UI & Distribution]** Added a shared Windows launcher/updater, visible manual-control locking and one stop-to-manual action. Moved utility buttons to the top row, hid the legacy four-strip selector, and updated README and three PDF manuals. / 共通のWindows起動・更新処理、手動操作のロック表示、停止して手動へ戻る操作を追加。補助ボタンを上段へまとめ、旧横長4段スイッチを隠し、READMEとPDF3冊を更新。

### v7.6.2 (2026-11-16)
- **[Fix & UX]** Refined STEP2 scene-based selection to consider suitable watercolor and sketch instead of immediately settling on NORMAL, preserving explicit fixed styles and appropriate continuity / STEP2で場面に合う水彩・スケッチを候補として比較し、NORMALへの即決を抑制。画風固定指定と適切な同一画風の継続は保持

### v7.6.1 (2026-11-15)
- **[Fix & UX]** Added a full-text hand-drawn single-image copy button in STEP4 with matching dimensions and independent copy feedback / STEP4に原文全文をコピーする1枚絵手描き風強化ボタンを追加し、既存ボタンと同寸法・独立した完了表示に統一

### v7.6.0 (2026-11-15)
- **[Fix & UX]** Strengthen pressure-varied hand ink and local dry accents, support monochrome technique references and shared recipes, and stop evidenced non-comic output without repair or saving. Record outgoing prompt length and SHA-256 for diagnostics. / 墨の筆圧・揺らぎ・局所かすれを補強し、白黒の描法見本と共有レシピに対応。根拠付きの非漫画判定で自動修正・保存・連続処理を止め、送信文字数とSHA-256を診断へ記録。

### v7.5.9 (2026-11-15)
- **[Fix & UX]** Restore downstream steps after enhancement without closing it, bring the STEP3 action fully into view, and plan scene-fit composition, depth, lighting and detail before choosing a style / 強化終了後も開いたまま後続STEPを表示し、STEP3ボタン全体への移動を修正。場面に合う構図・奥行き・明暗・描写密度を画風選択より先に検討

### v7.5.8 (2026-11-15)
- **[Fix & UX]** Recognize relative front, rear and diagonal camera origins while distinguishing actor height and negated shots / 相対的な撮影位置の前後方・斜め表現を認識し、人物の高さや否定と区別

### v7.5.7 (2026-11-15)
- **[Fix & UX]** Constrain manual-topic update paths and record change provenance and lengths without storing additional text / 自由入力の更新経路を限定し、本文を追加保存せず変更理由と文字数を記録

### v7.5.6 (2026-11-15)
- **[Fix & UX]** Fix STEP3 identity matching for annotated names, duplicate actor constraints, and prose corruption while renaming characters / STEP3の括弧注記付き人物名による誤停止と同一人物の重複指定、人物名編集時の一般文の誤置換を修正

### v7.5.5 (2026-11-14)
- **[Fix & UX]** Improve step visibility, scrolling, enhancement, history and SNS copy placement; fix camera validation and untitled script handling. / STEPごとの表示範囲・スクロール・強化欄・履歴とSNSコピー位置を改善。カメラ指定の誤検出と題名なし台本のタイトル処理を修正。

### v7.5.4 (2026-11-14)
- **[Fix & UX]** Align guidance with Emergency Stop, use grey disabled idle/stopped styling and a slightly shorter control, retaining active and queued-work cancellation. / 停止案内を実ボタン名「緊急停止」に統一し、待機・停止後をグレーにして高さを少し低くしました。実行中と後続予約の中断は維持します。

### v7.5.3 (2026-11-14)
- **[Fix & UX]** Highlight the emergency stop button with a red background and white text while retaining idle disabling / 緊急停止ボタンを画面右上の赤い背景と白文字で強調し、非通信時の非活性を維持

### v7.5.2 (2026-11-14)
- **[Fix]** Retain sufficient STEP1 character text in API and Web-copy prompts without character images; preserve image identity priority when supplied. Background and style references remain separate, and invalid input is rejected. / 人物画像がない場合も十分なSTEP1人物設定をAPI・Webコピーへ保持します。人物画像がある場合の同一性優先と、背景・描法見本の区別、不十分な入力の拒否を維持します。
- **[Fix]** Preserve separate scripted appearances beside a crossing figure; use the existing normal drawing recipe and matching review criteria when character images are absent. / 枠越え人物とは別の、その場面の登場人物を人数へ残します。人物画像なしの通常画風には既存の描画基準を使い、画像検査の基準も揃えます。
- **[Docs]** Explain separate Story Maker character text and scenario handoff: STEP1 settings, STEP2 scenario, STEP3 prompt, STEP4 image. / Story Makerの人物設定と台本を分け、STEP1設定→STEP2台本→STEP3指示文→STEP4画像の手順を説明します。

### v7.5.1 (2026-11-13)
- **[Fix]** Cast-count review follows grounded body counts, so a conflicting defect label does not turn one required and observed actor into a count failure. Later story appearances remain separate from page foregrounds. / 人物数は根拠のある実人数で照合し、必要人数・観測人数ともに1人の記録を別の欠陥ラベルだけで人数異常にしません。後の場面への再登場とページ前景を区別します。
- **[Fix & UX]** Share adaptive story structure across scenario generation, review and repair; preserve quiet, surreal and factual endings without forced surprise escalation. / 三幕構成を参考に、題材とコマ数に応じた人物の目的・行動・結果・帰結を生成と監査・修正で共有。静かな余韻・シュール・事実保持の境界を維持し、シリアス修正で意外性を強制する指示を解消。

### v7.5.0 (2026-11-13)
- **[Fix & UX]** Fixed STEP3 failures caused by missed speaker-labelled dialogue on action lines / 状況説明と同じ行にある話者付き台詞の取りこぼしによるSTEP3停止を修正

### v7.4.9 (2026-11-12)
- **[Fix]** Separate screen figures from physical cast, require visible harm for composition repair, and losslessly share repeated edit instructions. / 画面内人物の欠員誤検出、構図の微差を重大扱いする判定、長い自動修正指示の上限超過を修正。
- **[Fix & UX]** Use equivalent Japanese compiler rules on monochrome prompt overflow and retain failed candidates in diagnostics. / 白黒の自由コマ割りで、台本とAction全文を保持したまま共通規則を日本語化し、上限超過の失敗候補を診断JSONへ保持。
