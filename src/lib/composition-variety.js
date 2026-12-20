const EXPLICIT_AZIMUTH_RE = /(?:左(?:側|斜め|前|後ろ)?|右(?:側|斜め|前|後ろ)?|斜め(?:前|後ろ)|肩越し|背後|背越し|後方|横顔|側面|正面|over[ -]the[ -]shoulder|\bOTS\b|three-quarter|3\/4|front-left|front-right|front[ -]on|frontal|rear(?:ward)?|side(?:ways)?|profile)/i;

export const SCENARIO_CAMERA_SEQUENCE_RULES = `【カメラのページ設計】
- 自動設計する各コマはアイレベルを禁止し、顔の高さから明確に離れた俯瞰またはアオリを選ぶ。撮影高度・仰俯角と、顔・身体・小道具・背景に見える上面または下面をCameraへ書く。会話・静かな間・文字の可読性を理由に水平な顔の並びへ戻さない。ユーザーが明示したアイレベルや固定・反復構図だけはその指定を守り、生成AIが書いたCameraをユーザー指定とみなさない。角度の強さは場面と明示指定に合わせ、全コマを極端な歪みに揃えない。
- 4コマ全体を比較してからCameraを確定する。各コマの役割（発見・疑念・関係の変化・帰結など）に最も効く撮影位置・水平方位・距離・レンズ感・被写体配置・奥行きの作り方を選び、Cameraへ役割と見える投影を書く。名前だけ違う同じ視点を、離れたコマも含めて重複させない。アオリを反復して見せ場の落差を消さず、動作・受け手・小道具・環境から内容に合う奥行き源を選ぶ。明示された同型ショットや意味のある静かな反復は保持する。
- 上下左右前後の撮影位置、高低と仰俯角、寄り引き／ズーム、広角の前後差・望遠の圧縮、ダッチアングルのロールを別々に選ぶ。肩越しだけでは高さ、ダッチだけではアオリを意味しない。自動設計では魚眼・フィッシュアイを使わない。広角・超広角は使えるが、通常の直線投影を保ち、円形のレンズ枠や樽型の歪みを追加しない。全種類を使う順番表にせず、人物の位置・視線・受け渡しと読順が自然につながる範囲で、各コマの目的に合う見た目の変化を作る。
- 寄り・中景・引きの役割も比較する。原則少なくとも1コマは、身体演技と周囲の空間・人物間距離が読める引きを内容に合わせて設計する。Cameraに身体が入る範囲（腰・膝・全身など）と前景／奥の人物の大小差を書く。全員を一律に小さくしたり、占有率を固定しない。手前の人物が大きい広角の引きも使える。身体の重心・姿勢・相手への働きかけを見せるコマには高さを割き、全コマ同じ高さへ収めるために顔だけへ寄らない。重要な細部は別の寄りへ配分し、既存の台詞・出来事・明示指定は削らない。コマ番号や全員の足先は必須にしない。明示された画角・占有率・寄りだけの構成・意図のある反復は保持する。
- 新規のアオリは「低い位置」だけで終えず、立位・着座・デフォルメ後の人物に対する撮影高度と仰角を決め、顔・身体・背景が同じ投影になる見え方を書く。大胆な引きとアオリを組み合わせる見せ場では、腰や膝を含む身体軸、下から見える顎・小道具や環境の下面、上へ収束する縦線と前後の大小差を使う。天井だけ、傾いた背景だけで代用しない。緩い見上げ・水平・俯瞰の明示指定は強いアオリへ変えない。
- 物の題名・数値などは初めて読むコマで判読できる大きさを確保する。同じ情報を再掲するコマでは、物の同一性と人物の反応が分かればよく、全文を毎回読める大きさへ戻す指示を追加しない。ユーザーが明示した再掲可読指定や、そのコマで必要な新情報は保持する。`;

export const SCENARIO_COMPOSITION_VARIETY_RULES = `
             - **【物語に合わせた水平方位・ポーズの設計】**:
               * カメラの高低差・傾き・強い遠近感と画角の大胆な変化を積極的に使う。会話場面でも机周りの中景や肩越しに固定しない。
               * 各[Camera:]タグには、ショット種類・高さ・傾きだけでなく、被写体に対する水平方位（左前斜め／右前斜め／背後寄り3/4／肩越し等）を物理的に明記せよ。
               * カメラ名の変更だけを変化として数えない。肩越し・三分割・ボケは高さを指定しない。アオリ／俯瞰、上下左右の撮影位置、寄り引き、レンズの遠近感を別々に設計し、会話や静かな場面をアイレベルへ一律に揃えない。ズームインは被写体が占める範囲、ズームアウトは人物の小ささと周囲の広がり、望遠効果は遠い撮影位置と長い焦点距離による背景の相対的な大きさ・距離の圧縮で示す。ボケだけを望遠効果としない。
${SCENARIO_CAMERA_SEQUENCE_RULES}
               * 画角を目に見える構図へ翻訳する。俯瞰なら頭頂と机の天面と床の奥行き、床近くの煽りなら物語上の見せ場に合う手・顔・重要な小道具・環境の奥行きから上へ伸びる身体、傾きなら斜めに走る床・机・身体の軸を具体的にCameraへ書く。足だけを手前へ大きく突き出す構図を既定にしない。走る・踏み込む・蹴るなど脚の動き自体が見せ場のときだけ、支持脚と重心が読める足の短縮遠近法を使う。強度語だけで済ませない。
               * IMPACTやHyper Perspectiveを、正面顔・中央配置・レンズへ突き出す手へ固定変換しない。手のひらをレンズへ向けるのは、人物が物語内のカメラ／観客へ明示的に働きかけるActionだけ。物・人物・支持面への接触では、手指と手のひらを実際の接触対象へ向け、体軸・重心移動・受け手の反応・小道具または環境の前後差で迫力を作る。
               * 新規構成では文字を読むコマと身体演技を見せるコマの役割を考え、毎コマで画面の全文・全員の顔・全身を同時に見せる必要を作らない。アオリは対象の顔より低い撮影位置と見える下面、望遠は異なる距離の既存の人物・環境の比較を確保する。ちびキャラや低い姿勢でも投影をアイレベルへ戻さない。既存台本では台詞・出来事・明示された可読文字や動作を削除せず、その条件で成立する見せ方を選ぶ。
               * 物に印字された文字と吹き出し・字幕を区別する。印字は物の面と同じ透視投影に従い、吹き出し・字幕の可読性はカメラの高さや向きを拘束しない。文字を読むコマでも正面・アイレベルを既定にせず、指定文言と物の使用方向を保てる斜め・俯瞰などの位置を選ぶ。
               * 水平方位やショットの種類数にノルマを設けず、見せ場と静かな間に合う位置を選ぶ。未指定部分には左右・前後・高低・寄り引きの変化を使い、ユーザーが明示した正面・アイレベル・反復構図は保持する。正面という水平方位だけではアイレベルを許可しない。
               * 主役の肩・腰・顔の向きは視線と動作に合わせる。動きの見せ場には自然なひねりと前後差を使い、静止や左右対称が指定された場面へ角度やひねりを追加しない。
               * アクション以外の通常の結末でも、ニュースへの反応や作業の転機など、話に合う見せ場には大胆な全身の動きを使ってよい。踏み込み、重心移動、胴体の反り・ひねり、手足の伸縮、反動を、その場面の動作として読める一瞬にまとめる。毎回・毎コマの義務や確率・枚数のノルマにはせず、静かな間と対比し、合わない題材では無理に挿入しない。記事の事実・人物像・指定台詞を変えず、無関係な戦闘や事故を足さない。アクション選択時はこの任意演出に留めず、専用の身体演技と動作連続性の条件を満たす。
               * 両手を使う動作では、Actionの内容と手の本数を保ったまま、左右の手に前後差・高さ差・役割差をつける。両手を同じ高さでレンズ側へ広げる左右対称ポーズを既定値にするな。
               * 明示されたユーザー構図や物語上必須の視線・Actionは上書きしない。構図多様化は同じ出来事を別の物理カメラ位置と身体軸で見せるために使う。`;

// STEP2の発想と演出編集に共通。確定済みActionを画像組立時に改変する規則ではない。
export const SCENARIO_PROP_CAUSALITY_RULES = `【題材と小道具の因果】
- 小道具は登場人物がその場で何をするために必要なのかで選び、形・機能・材質・所有者を保つ。元資料の事実とユーザーが明示した小道具・形状・反復演出を最優先で保持する。
- 数値や増減を説明するだけの紙・図表を既定の主役にしない。出来事固有の設備、実物、操作と、それを受ける人物の行動を視覚証拠にする。必要な数値や文言は改変せず、原文にない出来事を事実として描かない。
- 「増える・足りない・広がる」を、同じ物の長さや枚数を増やすだけの展開へ機械的に変換しない。巻物・蛇腹・連続用紙を汎用の解決装置にせず、題材・実際の素材・明示指定が必要とする場合に使う。紙を一律に禁止したり、同じ代用品へ一律に置換したりしない。
- 既存シナリオの強化では既存の事件・展開を置き換えない。新たな小道具や伸長・継ぎ足しの仕掛けを、演技・背景・効果の強化だけを理由に追加しない。明示された操作や形状は保持し、選択カテゴリ内の見せ方を改善する。
- 小道具の単調さを避けるために絵をおとなしくしない。指定された大胆なカメラ、強い遠近感、全身演技、人物同士の働きかけと反応、見せ場と静かな間の落差を保つ。`;

export const SCENARIO_BALLOON_LAYOUT_RULES = `【吹き出し配置の共通形式・座標】
各コマに1行の BalloonLayout: JSON配列を置く。台詞順に {"speaker":"台詞と同じ話者名","x":0.7,"anchor":"話者の位置と見える頭の輪郭","route":"尾を通す余白"} を1発話1件、無言なら[]。speaker・x・anchor・routeは必須で、台詞本文は重複させない。yだけは任意で指定でき、その他のキーを追加しない。
xと任意のyは必ずそのコマ内の正規化した吹き出し中心座標（xは左0・右1、yは上0・下1、0<x<1、指定時は0<y<1）。PageCompositionのページ全体座標とは別であり、コマのページ上のx/y/w/h範囲へ直接比較しない。コマ幅がページの半分でもコマ内x=0.8はそのコマの内側である。値は各コマのCamera・演技・文字量に合わせ、例の数値を固定使用しない。
吹き出しは台詞順に右→左（xは厳密に減少）。単独なら話者側の余白に置く。複数なら身体の左右と発話順を別々に決めてから矛盾を埋めるのではなく、Camera・状況の話者位置、吹き出し中心x、anchor、routeを同時に設計する。反対側の話者へ同じ上部通路を使う交差した尾を作らない。人物の画面左右だけで直ちに矛盾と決めず、実際に非交差の余白経路が成立するかを確認する。明示された人物配置・カメラ・台詞順は保存し、未指定の余白・高さ・前後配置から解決する。`;

export const SCENARIO_READING_RHYTHM_RULES = `【視線誘導と密度の緩急】
${SCENARIO_BALLOON_LAYOUT_RULES}
- 【最優先：プロの視線誘導】各コマを「入口→主な注視対象→相手の反応または重要な小道具→次の吹き出し／次コマへの出口」の順で読めるよう、Cameraと状況へ具体化する。人物の視線、顔・胴体の向き、手の動き、斜線、光、明暗差、余白を同じ流れへ揃える。話の面白さ、オチの間、表情と身体演技を弱めて整えるのは禁止。台詞順、明示Camera/Action、人物同一性、解剖、小道具の物理を守った範囲で、読者の目が迷う同格の主張や行き止まりを避ける。
- 4コマ全体を読んで、物語上の見せ場と、それを引き立てる静かな間を選ぶ。何コマ目を最大にするか固定せず、全コマを最大音量にも同じ密度にも揃えない。明示された静けさ・反復構図・演出は優先する。
- 各コマの注視対象を、既存の表情・手の動き・重要な小道具などから1つ定め、「状況」に具体化する。在場と画面内の主張を分け、必要な脇役は小さく／低コントラスト／背面など、指定動作・視線・人物の同一性を保てる見せ方にする。全員を同じ大きさの顔で並べない。見せ場は小さな発見や沈黙でもよい。
- 描き込むコマ・選択的に省くコマ・背景を大胆に省略する抽象コマを、物語に合わせてCamera／状況へ明記する。抽象コマでは既に伝えた場所の描き直しより感情と動作を優先し、白地や平坦な面を使ってよい。物語に必要な小道具・接触・位置関係は残す。デフォルメは許可された画風とコマだけで顔・身体のシルエットを大胆に変え、参照画風固定や明示された通常頭身を守る。
- 注視対象には人物同士の働きかけと受け止めも含む。相手の視線・顔・手の反応が必要なら、脇役という理由で小さくぼかさない。人物ごとに視線の対象、重心、左右の手、反応の段階を描き分け、明示された一斉動作は保つ。カメラの高低差だけでなく引きと寄り、身体軸と前後差を大胆に使う。
- 台詞・話者・尾を一組として、人物配置と吹き出しを同時に設計する。状況に話者・受け手の画面上の左右／前後、働きかけと反応を書く。各コマに1行の BalloonLayout: JSON配列を出力する。台詞順に {"speaker":"台詞と同じ話者名","x":0.7,"anchor":"話者の画面位置・奥行き・見える頭の輪郭","route":"どの余白からその話者へ尾を通すか"} を1発話1件、無言なら[]。xはコマ内の吹き出し中心（左0・右1）、0<x<1で発話順に厳密に減少。値はそのコマのCamera・演技・文字量から設計し、例の数値を固定使用しない。尾は同じ話者の見える口元か頭の輪郭へ結び、背面の口を見せるために振り向かせない。人物や非話者を尾が横切る案を避け、手・表情・小道具を隠さない余白を状況と一致させる。台詞・話者・順とカメラを保ち、全員を横一列や同じ距離へ固定せず、奥行きと高さの差で演技を保つ。
- 隣接コマの人物の大きさ、余白、背景の描き込み、光と効果の密度に意味のある落差を作る。静かなコマでも場所と奥行き、環境の形・明暗のまとまりを保つ。被写界深度に応じて焦点から離れた背景はぼかしてよい。主役・手元・重要な小道具は明瞭にし、同じ距離の物には整合するピントを与える。背景の白抜きを既定にせず、残す空間と省く細部、ピントの位置をCamera・状況へ具体化する。妄想や小物で全ての隙間を埋めず、密度調整のために台詞を削らない。
- 強弱の理由は既存のCameraや状況へ反映し、画像に設計ラベルや説明文を追加しない。内容に応じた高さの4コマ枠、人物、出来事、指定Camera/Action、画風の指定を守る。`;

// 4コマ専用。API/Web双方で同じ短い契約を保持し、圧縮による欠落を防ぐ。
export const MANGA_READING_RHYTHM_LOCK = 'PAGE READING RHYTHM (direction only; never print): PROFESSIONAL VISUAL FLOW PRIORITY: plan each panel as panel entry -> primary focal -> reaction/prop -> next bubble or next panel exit. Start the page at top-right and preserve Japanese right-to-left reading. Use gaze, head/torso angle, hands, diagonals, light, contrast, and negative space as directional cues. Story beat and joke clarity outrank decorative detail; visual flow must strengthen timing and acting, never flatten them or override explicit Camera, Action, dialogue order, identity, anatomy, or prop geometry. Avoid dead ends and equally dominant competing focal points. Choose one primary focal target per panel from the scripted face/action/prop. Build a story-motivated peak and a contrasting quiet beat; no fixed peak panel, no uniform density. Vary subject scale, negative space and background/VFX density; silence can be the peak. ABSTRACT BEAT: explicitly scripted background omission may use blank or graphic fields between detailed setting shots; keep story props/contacts/spatial relationships. Deform only as allowed by panel style and script; never override reference-style or normal-proportion locks. INTERACTION: focal action includes its receiver; keep reaction gaze/face/hands readable, keep required reactors sharp. INDIVIDUAL ACTING: distinguish gaze targets, weight, hands and response phase; preserve scripted synchronized actions and bold camera/body axes. DEPTH OF FIELD: in physical-setting shots retain setting/depth and recognizable environmental shapes/light masses. Distant backgrounds may blur according to focal distance; focal faces/hands/story props stay sharp, equal-depth objects share focus. Quiet beats reduce background contrast/detail, not spatial context; no default blank backdrop unless explicitly scripted. Keep required cast once; supporting cast: lower visual emphasis, never miniature bodies; scale follows depth, occlusion and ground plane; preserve scripted size differences and chibi. Preserve required gaze, gestures, contacts and identifiable features. Do not fill every gap with invented props or fantasies. MULTIPLE BUBBLES: B1 rightmost regardless of speaker; later bubbles strictly left. BALLOON OWNERSHIP: move balloon bodies near their mapped speaker while preserving reading order; plan bodies and clear tail corridors together within fixed Camera/Action geometry. Rightmost means relative to other bubbles, not the panel border. Never terminate at a non-speaker, including a person inside a screen or picture. Reflow bodies and text within the same order when a route is blocked; never swap speakers, mirror actors or move the camera. SINGLE BUBBLE: speaker-side space; shortest tail. TAIL GEOMETRY: root on the lower half near lower-center, on its speaker-facing side; take the shortest unobstructed route; never cross, overlap, or pass over any head, face, hair, or dialogue text; the tip touches the mapped mouth/head. Never let tail convenience, character order, or vertical staggering reverse x order; never swap text, tails, speakers, or characters. Size to text and keep faces/hands/props clear using separate clear tail routes. Preserve all dialogue, cast, actions, explicit camera/quiet/repeated framing, style and content-driven four-panel heights. Rhythm never overrides explicit direction.';
export const MANGA_READING_RHYTHM_LOCK_COMPACT = 'PAGE READING RHYTHM: one primary focal target/panel; PROFESSIONAL VISUAL FLOW PRIORITY: panel entry -> primary focal -> reaction/prop -> next bubble -> next panel; top-right, right-to-left. Guide gaze/head/torso/hands/diagonals/light/contrast/negative space. Story beat/joke clarity; Camera/Action/dialogue/identity/anatomy/prop fixed; peak/quiet beat, negative space/density. ABSTRACT BEAT: scripted BG omission; props stay. INTERACTION: reaction readable; supporting cast: lower visual emphasis, never miniature bodies; scale follows depth, occlusion and ground plane; preserve scripted size differences and chibi. ACTING: gaze/weight/hands vary. DEPTH OF FIELD: real shots retain setting/depth; far blur; no default blank backdrop. MULTIPLE BUBBLES: B1 rightmost regardless of speaker; later bubbles strictly left. BALLOON OWNERSHIP: move balloon bodies near their mapped speakers preserving reading order and Camera/Action; reserve clear tail corridors; never terminate at a non-speaker, including screen/picture figures. Reflow bubbles, never swap speakers or mirror actors. SINGLE BUBBLE: speaker-side space; shortest tail. TAIL GEOMETRY: lower root, speaker-facing; shortest unobstructed; never cross head/face/hair/text; tip touches mapped mouth/head.';

export const SCENARIO_GESTURE_VARIETY_RULES = `
             - **【物語に合わせた身体演技・ジェスチャー】**:
               * キャラクター参照画像に写るポーズは顔・髪・衣装・体格の同一性資料であり、性格を示す定番動作ではない。参照ポーズを各コマのActionや決めポーズとして反復するな。
               * **ACTING IDENTITY**: キャラクター情報に明示された前傾・姿勢の保ち方・身振りの振幅や頻度・視線の使い方・物を確認する癖などの演技傾向は、各人物を見分ける一貫した偏りとして反映する。ただし同じポーズを全コマで反復しない。物語のAction、動作段階、相手、接触対象に応じて同じ傾向を別の動きとして表す。参照画像のポーズだけから演技傾向を推測しない。
               * 身体演技の種類数にノルマを設けない。物を扱う、移動・重心移動、相手との受け渡し、環境へ働きかける、抑制した反応、動作後の余韻などを、物語の因果に合わせて選ぶ。
               * 指し示し、突き出し、支持面への打撃を一つの系統として回数制限しない。ただし見せ場の既定ポーズにもしない。対象・目的・身体の軸・動作の大きさを変え、全身の誇張や強い短縮遠近法は、実際の接触対象・受け手・小道具・環境の奥行きに沿って使う。
               * 手のひらをレンズへ向けるのは、物語内のカメラや観客がActionの明示的な相手である場合だけ。人物・小道具・支持面へ働きかける手は実際の接触対象へ向け、正面顔とレンズ向きの手を感情表現の定型として追加しない。
               * 静かな間と大きなリアクション、寄りと引き、通常絵と指定された劇画・ちびキャラ・集中線の落差でコマの緩急を作る。明示された無反応や静けさは保ち、全コマを大騒ぎにも静止画にも揃えない。
               * 各Actionでは動作の直前・最中・直後のどの瞬間か、支持脚または着座面、重心、左右の手の役割、接触対象を具体化する。顔、重要な手、小道具が重ならない読みやすいシルエットを作る。
               * 1人に同時表示する手の役割は、左手1つ・右手1つの最大2つに限定する。各役割の左右を明記し、両手が埋まっている人物へ眼鏡調整・指差し・拭く・持つ等の第三の手動作を追加しない。前の動作から次へ移る場合は、最終瞬間に見える左右2役だけを書き、完了済みの手動作を同時に残さない。
               * 全コマの寄りが明示されていない限り、動きの頂点では少なくとも1コマ、主役の頭から足先までが入る画角を確保し、腰のひねり・膝・支持脚・踏み出しやのけぞりで演じる。机や吹き出しで毎回下半身を隠さない。別のコマの寄りや静かな間と画面内の人物の大きさ・重心の動きをはっきり変える。
               * ユーザーが明示した動作は必ず保持する。人物の同一性、台詞、小道具の所有・向きと手足の接続・本数を保ち、同じ出来事を大胆に演じる。`;

export const MANGA_COMPOSITION_VARIETY_LOCK = `MANGA CAMERA / POSE VARIETY LOCK:
- Preserve scripted Camera/Action, props, limbs and eye-lines, including quiet and repeated shots, frontal views and symmetry. There is no numeric variety quota.
- Eye-line is gaze, not camera height. Execute elevation, azimuth, crop and lens depth separately; chibi, large foreground, OTS or bokeh alone do not establish a different camera angle.
- Never flatten scripted high/low elevation: faces, bodies and setting share its projection; quiet acting, readable text and chibi never lift or lower the camera to eye-level. Preserve explicitly requested pitch strength.
- CAMERA SIGNATURE: where direction is unspecified, vary the story-motivated combination of elevation, azimuth, framing, lens depth, subject blocking and focal-depth source; a renamed shot with the same geometry is not variety. Preserve explicit repeated framing and quiet visual refrains.
- When strong perspective serves a beat, choose one story-relevant focal form (hand, face, key prop, receiver reaction, or environmental depth); do not default to a foot thrust, centered frontal face or lens-facing hand. Use a foreshortened limb only when its scripted action/contact makes that limb the focal form.
- COMPOSITION STAGING fills an unspecified azimuth only. Turn the torso and stagger hands in depth/height when the Action permits; preserve exact hand roles, support and contacts.
- VFX follows the chosen camera and never forces a different pose or framing.`;

export const MANGA_COMPOSITION_VARIETY_LOCK_COMPACT = 'MANGA CAMERA / POSE VARIETY LOCK: Eye-line is gaze, not camera height. Honor scripted front/back/left/right camera side, crop and lens; vary unspecified shots only when story-motivated and keep explicit frontal or repeated shots. Never flatten scripted high/low elevation: faces, bodies and setting share its projection; retain requested pitch strength even for quiet acting, text or chibi. Show overhead through head tops and upper planes, low angles through undersides and upward convergence, rear/side views through visible body planes. Telephoto compresses near/far scale; wide angle expands it; fisheye adds curved edge distortion only when requested. Project actors and setting from the same viewpoint; camera labels, blur or VFX alone do not create an angle. Use a story-relevant focal form, never default to a foot thrust; preserve hand contact; stagger body axes and hands only when Action permits.';

// 4コマの追加演出だけを従属させ、台本・人物・媒体の制約は短縮時も保持する。
export const MANGA_PROMPT_PRIORITY = 'PROMPT PRIORITY: cast/count/identity/glasses/wardrobe, exact script/Camera/panel medium/layout. 人数のため顔出し/横並び/画風・投影変更不可。 CAMERA FIRST: project actors/props from fixed Camera; Action contact takes precedence over conflicting actor depth, so move that actor\'s sole body within reach of the prop; never relocate for legibility or chibi. No screen-left/right mirroring. Simplify only unspecified background texture and decorative VFX. Never print.';

export const MANGA_GESTURE_VARIETY_LOCK = `BODY ACTING / GESTURE VARIETY LOCK:
- A reference-sheet pose is identity evidence, not a recurring action or personality signature. Reproduce identity and clothing, but derive acting from the current story beat.
- ACTING IDENTITY LOCK: Preserve explicit cast-profile acting tendencies as character-specific biases in lean, posture, gesture amplitude/frequency, gaze behavior and prop-check habits. Express each bias through the scripted action and action phase; never freeze it into the same repeated pose, infer it from a reference-sheet pose, or override camera, anatomy, contact or story action.
- Across the four panels, use story-motivated acting contrast: full-body exaggeration, recoil, leaps, reaching and impact may alternate with a deliberate quiet beat. Do not impose a numeric cap on pointing, thrusting or surface impact; vary purpose, body axis and amplitude.
- Preserve every explicitly scripted pointing, reaching, presenting, or surface impact action. Enrich its silhouette and amplitude without changing the event, contact target or prop ownership. Do not default every scene to folded arms, chin-resting or seated explanations.
- LENS-FACING HAND: use an open palm or thrust toward the lens only when Action explicitly addresses an in-story camera or audience. Otherwise aim the hand and palm plane at the actual person, prop or surface; a foreground hand may be large when contact geometry requires it, but never replace that contact with a reader-facing stop pose. Do not square face, shoulders and hips to the lens merely because the beat is IMPACT or Hyper Perspective.
- Preserve exact hand pose/contact/gaze from Action; no stock-pose substitution. Style, camera aids and default conversational eye-lines never override the scripted performance.
- For each lead action, resolve the action phase, weight-bearing support, center of gravity, left/right hand roles, and contact target. Keep visible acting and story cues readable within the scripted view.
- Prefer story-specific alternatives when compatible with Action: handling or exchanging a prop, stepping or turning with weight shift, changing distance to a scene partner, interacting with the environment, a restrained reaction, or the follow-through after an action.`;

export const MANGA_GESTURE_VARIETY_LOCK_COMPACT = 'BODY ACTING / GESTURE VARIETY LOCK: reference-sheet pose is identity evidence, not a recurring action. LENS-FACING HAND: explicit camera/audience only; else actual person, prop or surface. Full-body exaggeration; preserve explicitly scripted pointing/surface impact; exact hand pose/contact/gaze; no stock-pose substitution; action phase/support/contact.';

export const SCENARIO_SHOT_DESIGN_RULES = `【画角と身体動作の一体設計】
- 各コマのCameraとActionを一組として設計する。既存の出来事・セリフ・小道具の持ち主は固定し、同じ瞬間の見せ方と動作の振幅を具体化する。
- 動きの頂点では、主役の頭から足先まで入る引き、体軸と重心移動、実際の接触対象、小道具、受け手の反応、環境線の収束から内容に合う奥行き源を選ぶ。手足をレンズへ迫らせることを既定にせず、大きな口だけでも激しさを代用しない。全身動作が机や吹き出しに隠れる配置を避ける。
- IMPACTやHyper Perspectiveでも正面・中央・急接近を定型にしない。撮影位置・水平方位・距離・レンズ感・被写体配置・奥行き源の組を隣接コマと変え、明示された反復は保持する。手のひらは物語内のカメラ／観客がActionの相手のときだけレンズへ向け、それ以外は実際の接触対象へ向ける。
- 主役の全身・足先まで見せるのは、明示された全身指定や足運び自体が物語に必要な場合。常に足先まで引かず、働きかけと受け手が最もよく読める距離を選ぶ。全身が必要なときは頭・腰・両膝・両足先と支持面を収め、重要な動作を家具で隠さない。他の人物は反応と小道具の役割を保って前後に配置する。
- 対照となるコマには寄りまたは静かな引きを置き、隣接コマで人物の大きさ、カメラの高さ、身体の傾き、光と効果の密度を変える。全コマを同じ中景・机越し・大騒ぎにしない。
- 明示された静かな間、無反応、着座、接触対象は保持する。背景の同僚は自然に配置できるが、主役の増殖は不可。
- Cameraには撮影位置と画面に見える証拠を書く。俯瞰なら頭頂・机天面、床からの煽りなら大きな前景と上へ伸びる身体、傾きなら斜めの環境線、全身なら頭から足先と明記する。`;

const FULL_BODY_SHOT_RE = /full[ -]body|graceful full shot|head.to.(?:toe|feet)|全身|頭から(?:両)?(?:足先|つま先|靴)|足元から上半身/i;
const CLOSE_SHOT_RE = /close[ -]?up|deep emotion close|zoom[ -]?in|ズームイン|アップ|(?<!側面|正面|背面|横顔|後ろ姿|床|地面|方|側|左|右|前|後|上|下|奥|横)寄り(?:の(?!位置|地点|視点|カメラ|撮影位置)|(?=で|[。．.!！?？、,;；\s]|$))|寄る|接写/i;
const FLOOR_CAMERA_RE = /(?:floor|ground)[ -]level|(?:床|地面)(?:すれすれ|近く|付近|寄り|から(?!\s*[\d０-９一二三四五六七八九十百]))/i;
// Require a camera origin or explicit camera placement, not "behind the head"
// in an occlusion, a panel border or an in-scene character position.
const REAR_CAMERA_RE = /(?:^|[、。;；\s]|の(?:左|右)?|(?:左|右))(?:後方|後ろ|背中側|背後)(?:[左右]?[上下](?:方)?|[左右])?(?=\s*(?:から|より|へ(?:引[くい]|カメラを移|視点を移)|の(?:[高低]い|[高低]めの?)?(?:撮影)?(?:位置|視点)|(?:に|で)(?:カメラ|視点|撮|構え|見上げ|見下ろ)|[、,]|$))|rear[ -]view|from (?:the )?(?:(?:left|right)[ -])?rear/i;
const HIGH_CAMERA_RE = /overhead|high[ -]angle|ハイアングル|innocent high|bird['’]?s?[ -]eye|top[ -]down|バード(?:ズ)?アイ|(?:天井|天頂)(?:近く|付近)?から(?:真下|鉛直下向き)|俯瞰|真上|斜め上(?:から|より|の(?:視点|位置|カメラ))|上から|高(?:い|めの?)(?:撮影)?位置(?:から|より|で(?=[、,]?\s*(?:カメラ|撮|捉|構え|水平)))|高め(?:から|より|に(?:撮|捉え))|高く(?:撮|捉え|構え)|(?:カメラ|撮影位置|視点)[はをが:：\s]*(?:やや|少し)?高(?:い|め|く)|高所から|上方から|見下ろ[すし]/i;
const LOW_CAMERA_RE = /low[ -]angle|dominant low|worm['’]?s?[ -]eye|ローアングル|ワームズアイ|アオリ|煽[りる]|下から|見上げ|低(?:い|めの?)(?:撮影)?位置(?:から|より|で(?=[、,]?\s*(?:カメラ|撮|捉|構え|水平))|[、。]|$)|低(?:い|めの?)斜め|低め(?:から|より|に(?:撮|捉え))|低く(?:撮|捉え|構え)|(?:カメラ|撮影位置|視点)[はをが:：\s]*(?:やや|少し)?低(?:い|め|く)|低所(?:から|の|に|より)?|(?:[^\s、。]+上|[^\s、。]+面)すれすれ(?:から|より|[、。]|$)/i;
const CAMERA_AZIMUTH = '(?:斜め)?(?:(?:左|右)(?:前(?:方)?|後(?:ろ|方)?|側面)?|前(?:方)?|後(?:ろ|方)?|側面)(?:斜め)?';
const CAMERA_AZIMUTH_ORIGIN = `${CAMERA_AZIMUTH}(?:から|より)`;
// Tie the verb to the camera origin. 仰ぐ by itself can describe a character's gaze.
const NEAR_FLOOR_UPWARD_RE = new RegExp(`(?:床|地面)に近い(?:撮影)?(?:位置|視点)(?:から|より)\\s*(?:${CAMERA_AZIMUTH}(?:へ|に)\\s*)?仰(?:ぐ|ぎ|いで)(?=[、,。．.!！?？\\s]|$)`);
const RELATIVE_HEIGHT_DEGREE = '(?:ほんの少し|少し(?:だけ)?|やや|わずかに)?';
const RELATIVE_CAMERA_ORIGIN = `より(?:も)?${RELATIVE_HEIGHT_DEGREE}(高|低)い${CAMERA_AZIMUTH_ORIGIN}`;
const RELATIVE_CAMERA_ORIGIN_RE = new RegExp(RELATIVE_CAMERA_ORIGIN);
const RELATIVE_CAMERA_ORIGINS_RE = new RegExp(RELATIVE_CAMERA_ORIGIN, 'g');
const RELATIVE_CAMERA_CLOSE_CROP = '寄り(?!の(?:位置|地点|視点|カメラ|撮影位置))';

// Strip only named camera terms under a prohibition, including Japanese lists;
// keep affirmative directions in the same sentence for every camera consumer.
const CAMERA_TERM = '(?:(?:魚眼|フィッシュアイ)(?:レンズ)?(?:状?の?(?:歪み|ひずみ))?|(?:樽型(?:の)?(?:歪み|ひずみ)|バレル(?:ディストーション|歪み)|超広角|広角|望遠|長焦点|長い焦点距離|アイレベル|目線(?:の)?高さ|目の高さ|俯瞰|バード(?:ズ)?アイ|アオリ|煽り|ローアングル|ハイアングル|ダッチ(?:アングル)?|ズームイン|ズームアウト|アップ|接写|全身|全景|遠景|ワイドショット)(?:レンズ)?(?:の歪み)?)';
const CAMERA_PROHIBITION = '(?:なし|無し|使わない|使わず|使用しない|使用せず|用いない|用いず|追加しない|追加せず|加えない|加えず|描かない|描かず|描写しない|描写せず|禁止|避ける|避け|不可)';
const CAMERA_NEGATION = `(?:(?:は|を|も)?${CAMERA_PROHIBITION}|に(?:は|も)?(?:しない|しません|せず)|ではなく|ではない|でなく|でない)`;
const NEGATED_RELATIVE_CAMERA_ORIGIN_RE = new RegExp(`${RELATIVE_CAMERA_ORIGIN}(?:の(?:広角|望遠|中景|全景|引き|視点|位置|${RELATIVE_CAMERA_CLOSE_CROP}))?\\s*(?:(?:は|を)?(?:撮らない|撮らず|撮影しない|撮影せず)|${CAMERA_NEGATION})`, 'g');
const NEGATED_CAMERA_TERMS_RE = new RegExp([
  `非${CAMERA_TERM}`,
  `${CAMERA_TERM}(?:\\s*(?:[・／/]|と|や|および|及び)\\s*${CAMERA_TERM})+\\s*${CAMERA_NEGATION}`,
  // A comma also separates affirmative clauses. Treat it as a shared list only
  // with a shared particle, starting at a word boundary, not inside a noun phrase.
  `(?<![\\p{L}\\p{N}])${CAMERA_TERM}(?:\\s*(?:[・、,／/]|と|や|および|及び)\\s*${CAMERA_TERM})+\\s*(?:は|を|も)${CAMERA_PROHIBITION}`,
  `${CAMERA_TERM}\\s*${CAMERA_NEGATION}`,
].join('|'), 'gu');
const ENGLISH_CAMERA_TERM = '(?:fish[ -]?eye|barrel[ -]distortion|eye[ -]?level|high[ -]angle|low[ -]angle|overhead|top[ -]down|bird[\'’]?s?[ -]eye|worm[\'’]?s?[ -]eye|telephoto|long[ -](?:lens|focal length)|wide[ -]angle|dutch(?:[ -](?:angle|tilt))?|camera[ -]tilt|tilt|cinematic slant|zoom[ -]in|zoom[ -]out|close[ -]?up|full[ -]body|wide[ -]shot|long[ -]shot)(?: lens)?';
const NEGATED_ENGLISH_CAMERA_TERMS_RE = new RegExp([
  `\\b(?:no|not|without|avoid|instead\\s+of|rather\\s+than)\\s+(?:(?:using|use|any|a|an)\\s+)*${ENGLISH_CAMERA_TERM}(?:\\s*,\\s*${ENGLISH_CAMERA_TERM})*\\s*,?\\s+(?:or|and)\\s+${ENGLISH_CAMERA_TERM}`,
  `\\b(?:no|not|without|avoid|instead\\s+of|rather\\s+than)\\s+(?:(?:using|use|any|a|an)\\s+)*${ENGLISH_CAMERA_TERM}(?:\\s*(?:/|\\bor\\b|\\band\\b)\\s*${ENGLISH_CAMERA_TERM})*`,
  `\\bnon[ -]?${ENGLISH_CAMERA_TERM}`,
].join('|'), 'gi');
const CONTRASTED_CAMERA_CLAUSE_RE = /(^|[。;；\n、,])([^。;；\n、,]+?)(?:ではなく|でなく)(?=\s*[、,])/g;
const CAMERA_CLAUSE_END_RE = /(?:俯瞰(?:する)?|アオリ|見下ろす|見上げる|撮る|撮影する)(?:\s*(?:Dominant Low|Innocent High|Epic Wide|Over The Shoulder|Hyper Perspective|Aesthetic Thirds|Cinematic Slant))?(?:\s*の)?\s*$/i;
const CAMERA_FOCAL_NOUN = '[\\p{Script=Han}\\p{Script=Katakana}A-Za-z\\p{N}]+';
const CAMERA_CAPTURE_OBJECT = `(?:(?:${CAMERA_FOCAL_NOUN}の)*${CAMERA_FOCAL_NOUN}を)?`;
const CAMERA_ORIGIN_SUFFIX = `(?:の(?:${CAMERA_TERM}|${ENGLISH_CAMERA_TERM}|${RELATIVE_CAMERA_CLOSE_CROP}|中景|引き|撮影|カメラ|視点|位置|構図|画角|ショット|映像|画面)|${CAMERA_TERM}|${ENGLISH_CAMERA_TERM}|${CAMERA_CAPTURE_OBJECT}(?:撮|写|捉|収め)|カメラ|視点)`;
const CAMERA_ORIGIN_SUFFIX_RE = new RegExp(`^(?:${CAMERA_ORIGIN_SUFFIX}|[、,。．.!！?？;；]|$)`, 'iu');
const COMMA_SEPARATED_CAMERA_ORIGIN_RE = new RegExp(`より(?:も)?${RELATIVE_HEIGHT_DEGREE}([上下])(?:の位置)?[、,]\\s*(${CAMERA_AZIMUTH_ORIGIN})(?=\\s*${CAMERA_ORIGIN_SUFFIX})`, 'giu');
// Discarding an origin must not turn a benchmark such as 目の高さより into eye-level.
const retainCameraOrigin = (origin, _height, index, text) =>
  CAMERA_ORIGIN_SUFFIX_RE.test(text.slice(index + origin.length).trimStart()) ? origin : 'より';
const REFERENCED_JA_SHOT='(?:前|直前|先ほど|先行|次|後続|別|他)(?:の)?(?:コマ|カット|ショット|場面|ページ|頁)';
const REFERENCED_EN_SHOT='(?:(?:the\\s+)?(?:previous|preceding|prior|earlier|next|following|other)\\s+(?:[a-z-]+\\s+){0,3}?(?:panel|frame|shot|cut|view|camera)\\b)';
const currentShotText=camera=>String(camera)
  // Explicit inheritance is a current instruction, whereas the camera of a
  // contrasted prior/next shot is not. Retain any current relative height.
  .replace(new RegExp(`${REFERENCED_JA_SHOT}(?:の)?([^。;；\\n、,]*?)(?:と同じ|を(?:維持|踏襲|継続|保つ))`,'g'),'$1')
  .replace(new RegExp(`${REFERENCED_JA_SHOT}[^。;；\\n、,]*?(?=と(?:は)?(?:対比|異な|対照|視点を切り替)|に対して|より(?:も)?${RELATIVE_HEIGHT_DEGREE}(?:高|低)|から(?:切り替|転じ)|を避け|ではなく|[。;；\\n、,]|$)`,'g'),'')
  .replace(new RegExp(`${REFERENCED_EN_SHOT}(?:'s)?\\s+([^.;,\\n]+?)\\s+(?:is\\s+)?(?:repeated|retained|maintained|continued)(?:\\s+here)?`,'gi'),'$1')
  .replace(new RegExp(`${REFERENCED_EN_SHOT}[^.;,\\n]*?(?=\\b(?:whereas|while|but|now|this\\s+(?:shot|panel))\\b|[.;,\\n]|$)`,'gi'),'');
const affirmativeCameraText = (camera) => currentShotText(camera)
  .replace(new RegExp(`${CAMERA_TERM}(?:と(?:は)?(?:違い|違って|異なり|対照的な)|に(?:対して|対比して))`,'g'),'')
  .replace(new RegExp(`\\b(?:unlike|in\\s+contrast\\s+to|as\\s+opposed\\s+to|compared\\s+(?:with|to))\\s+(?:(?:a|an|the)\\s+)?${ENGLISH_CAMERA_TERM}(?:\\s+(?:view|shot|camera))?`,'gi'),'')
  .replace(/見上げ(?:ない|ず)|見下ろさ(?:ない|ず)/g,'')
  .replace(/(?:俯角|仰角)\s*[:：]?\s*(?:約)?\s*[\d０-９.]+\s*(?:度|°)\s*(?:ではなく|ではない|にしない|を使わない)/g,'')
  .replace(NEGATED_RELATIVE_CAMERA_ORIGIN_RE, 'より')
  // A contrast can reject a whole placement, even when it ends in a shot name.
  // Only strip a camera clause, leaving contrasts about actors and props intact.
  .replace(CONTRASTED_CAMERA_CLAUSE_RE, (match, boundary, rejected) =>
    CAMERA_CLAUSE_END_RE.test(rejected) && (HIGH_CAMERA_RE.test(rejected) || LOW_CAMERA_RE.test(rejected)) ? boundary : match)
  // A comma alone starts a new direction; a comma list needs a final and/or.
  .replace(NEGATED_ENGLISH_CAMERA_TERMS_RE, '')
  .replace(NEGATED_CAMERA_TERMS_RE, '');

export const isFisheyeCamera = (camera = '') => /fish[ -]?eye|魚眼|フィッシュアイ/i.test(affirmativeCameraText(camera));

// Classify camera placement, not a tall actor, raised head or low prop. An explicit
// eye-level viewpoint can be physically near the floor for a seated/chibi subject.
export const classifyCameraElevation = (camera = '') => {
  // The shot or lens after the direction identifies a camera origin even
  // when the relative height ends at a comma. An actor gesture cannot do so.
  const positioned = String(camera).replace(COMMA_SEPARATED_CAMERA_ORIGIN_RE,
    (_, height, direction) => `より${height === '上' ? '高' : '低'}い${direction}`);
  const text = affirmativeCameraText(positioned).normalize('NFKC')
    .replace(/(?:高(?:い|めの?)|低(?:い|めの?))(?:撮影)?位置(?:ではなく|でなく|ではない|でない)/g, '')
    // A body crop's range start (膝上から…まで) is framing, not an
    // above/below camera origin. Keep separate placement and pitch cues intact.
    .replace(/(膝|ひざ|腰|胸|肩|首)[上下](?=から[^。;；\n]*?まで)/g, '$1')
    // In 「画面を見下ろす人物の顔」 the relative clause describes the
    // subject of the shot. A standalone 「画面を見下ろす」 still sets camera pitch.
    .replace(/([^、。,.;；\n]{1,36}を)見(?:下ろ(?:す|した|している)|上げ(?:る|た|ている))(?=(?:人物|登場人物|少年|少女|男性|女性|子ども|子供|作業員)(?:の|を|が|は)|(?!カメラ|レンズ|撮影者|視点|ショット|位置|高さ|角度|アングル|構図|方向|場所|向き)[\p{L}\p{N}・]{1,12}?の(?:顔|横顔|表情|目元|目線|視線|後頭部|頭|首|姿|上半身|全身))/gu,
      (phrase, object) => /(?:カメラ|レンズ|撮影者|視点)[^、。]{0,10}[がは]|[上下](?:方)?から/u.test(object)
        ? phrase : object)
    .replace(/(?:^|[。;；\n、])([^。;；\n、]*?)(?:が|は)([^。;；\n、]*)/g, (clause, subject, description) => {
      if (/カメラ|撮影(?:者|位置)|視点|\bcamera\b/i.test(subject)) return clause;
      // Mask the subject's described height, retaining a camera origin written
      // before that subject: 「低い位置から人物が…」 is still a low shot.
      return (clause.slice(0, clause.length - description.length)
        + description.replace(/(?:高(?:い|めの?)|低(?:い|めの?))(?:撮影)?位置/g, ''))
        .replace(/見上げ|見下ろ[すし]|仰(?:ぐ|ぎ|いで)/g, '');
    })
    // Confirm a relative origin before generic high/low expressions inspect
    // its adjective. A person can peek from that position without the camera moving.
    .replace(RELATIVE_CAMERA_ORIGINS_RE, retainCameraOrigin);
  const eyeLevelText = text.replace(/(?:above|below)\s+(?:the\s+)?eye[ -]?level/gi, '');
  // A comparison can include an adverb or a distance before the direction.
  // The benchmark itself says nothing about an equal-height camera.
  if (/(?:アイレベル|eye[ -]?level|目線高さ|(?:目(?:線)?|視線)(?:の高さ|と同じ高さ))(?!\s*より)/i.test(eyeLevelText)) return 'eye';
  const placement = text.match(/\bcamera\s+(?:(?:is\s+)?(?:positioned|placed|set)\s+)?(?:is\s+)?(?:slightly\s+)?(above|below)\b/i)?.[1]?.toLowerCase();
  const pitches = new Set([...text.matchAll(/(俯角|仰角)\s*[:：]?\s*(?:約|およそ|おおよそ)?\s*\+?(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)\s*(?:度|°)/g)].map(match=>match[1]));
  const lateralHeight = text.match(RELATIVE_CAMERA_ORIGIN_RE)?.[1];
  // Camera descriptions can end the placement clause as a noun, then name the
  // azimuth/lens after a comma. Do not infer elevation from an actor/prop's
  // height (が/は/を), an isolated height noun or a negated placement.
  const nounPlacement = text.match(/(?:^|[。;；\n])[^。;；\n、,がはを]*?(高(?:い|めの?))(?:撮影)?位置(?=[、,]\s*(?:正面|左|右|前方|後方|斜め|広角|超広角|望遠|引き|中景|接写|全景|全身))/)?.[1];
  const high=placement === 'above' || pitches.has('俯角') || lateralHeight === '高' || nounPlacement || HIGH_CAMERA_RE.test(text);
  const nearFloorUpward = NEAR_FLOOR_UPWARD_RE.test(text);
  const low=placement === 'below' || pitches.has('仰角') || lateralHeight === '低' || FLOOR_CAMERA_RE.test(text) || LOW_CAMERA_RE.test(text) || nearFloorUpward;
  if(high&&low){
    // Origin height is not optical pitch: a floor camera can look down at a
    // small object. Only conflicting affirmative pitch directions are ambiguous.
    const down=pitches.has('俯角')||/overhead|high[ -]angle|ハイアングル|innocent high|bird['’]?s?[ -]eye|top[ -]down|バード(?:ズ)?アイ|俯瞰|見下ろ[すし]/i.test(text);
    const up=nearFloorUpward||pitches.has('仰角')||/low[ -]angle|dominant low|worm['’]?s?[ -]eye|ローアングル|ワームズアイ|アオリ|煽[りる]|見上げ/i.test(text);
    if(down!==up)return down?'high':'low';
    return 'unspecified';
  }
  if(high)return 'high';
  if(low)return 'low';
  return 'unspecified';
};

// A wide lens does not set framing; explicit close crops still win.
export const isPullbackShot = (camera = '') => {
  const text = affirmativeCameraText(camera);
  return /zoom[ -]?out|ズームアウト|引き|引いた|引いて|全景|遠景|epic wide|wide shot|long shot|ワイドショット/i.test(text)
    && (FULL_BODY_SHOT_RE.test(text) || !CLOSE_SHOT_RE.test(text));
};

export const PANEL_SHOT_EXECUTION_ORDER = '人物/注視先を配置→指定の体/首/顔向き・首傾げ・表情保持、注視先明示かつ顔向き未指定なら対象に応じた自然な頭向きを補う（明示の横目/目だけの移動/顔上げ/背面を優先、顔/対象の遮蔽保持）、可視瞳を指定先へ（対象未指定/閉眼/明示の読者目線保持）→独立Cameraで立体投影→画風';
const PANEL_VISIBILITY = '投影後に見えない眉・目・口は描き足さない。感情は見える後頭部/肩/重心で表し、吹き出しは話者の頭側へ向けて口を露出させない。表情集・媒体の顔指示より、この可視範囲を優先';
const HIGH_SHOT_PROJECTION = 'look down from the scripted higher viewpoint, not eye-level: head/shoulder tops, shortened torsos, upper prop faces, floor/table planes as visible';

// Share only these exact compiler-owned clauses at generated shot boundaries.
// Scope every shared clause to the panels it came from; authored fields stay put.
export const sharePanelShotExecution = (prompt) => {
  const shotBoundary = /^((?:## Panel (\d+)\nCamera:[^\n]*|\[PAGE FRAME P(\d+) [^\n]*\nrect=[^\n]*\n(?:Inside this frame — )?Camera:[^\n]*)\n)(SHOT EXECUTION: [^\n]*)$/gm;
  const shots = [...prompt.matchAll(shotBoundary)];
  const shared = [PANEL_SHOT_EXECUTION_ORDER, HIGH_SHOT_PROJECTION, PANEL_VISIBILITY].flatMap(cue => {
    const panels = shots.filter(match => match[4].includes(`${cue}; `)).map(match => Number(match[2] || match[3]));
    const line = `SHOT P${panels.join('/P')} ONLY: ${cue}.\n`;
    return panels.length > 1 && line.length < (cue.length + 2) * panels.length ? [{ cue, panels, line }] : [];
  });
  if (!shared.length) return prompt;
  const compacted = prompt.replace(shotBoundary, (_match, prefix, normal, native, shot) =>
    prefix + shared.filter(rule => rule.panels.includes(Number(normal || native)))
      .reduce((value, rule) => value.replace(`${rule.cue}; `, ''), shot));
  // Preserve whole leading contracts, including multi-line cast/page headers.
  // Replacements start inside this first panel, so its original index is stable.
  const firstPanel = shots[0].index;
  return compacted.slice(0, firstPanel) + shared.map(rule => rule.line).join('') + compacted.slice(firstPanel);
};

export const hasSurfaceOnlyCrop = text => /(?:卓面|天板の上面|床面|作業面|手元)(?:だけ|のみ)(?:で構成|を(?:写す|映す|描く|収める))/u.test(text);

// Turn a shot label into observable framing cues; never replace explicit crop/angle.
export const getPanelShotExecution = (camera = '', { compact = false, breakout = null, foreground = null, contactDetail = false, action = '' } = {}) => {
  const text = affirmativeCameraText(camera);
  const cues = [];
  const full = FULL_BODY_SHOT_RE.test(text);
  // 「全身寄り」等の距離表現で、明示された全身の画角を接写へ変えない。
  const close = !full && CLOSE_SHOT_RE.test(text);
  const floor = FLOOR_CAMERA_RE.test(text) || NEAR_FLOOR_UPWARD_RE.test(text);
  const elevation = classifyCameraElevation(text);
  const fisheye = isFisheyeCamera(text);
  const telephoto = /telephoto|long[ -]lens|望遠|長焦点|長い焦点距離/i.test(text);
  // Camera aim is distinct from a level panel border, table edge or held prop.
  const horizontal = /水平に(?:撮|構え|向け|捉え)|水平(?:の|な)?(?:視点|カメラ|撮影|視線)|(?:カメラ|視点|撮影方向|光軸)(?:は|を|が)?水平|(?:^|[、。;；\s])水平(?=[、。;；]|$)|\bhorizontal(?:ly)?(?:\s+(?:aim|camera|view|shot|looking|pointing|filming)|(?=\s*[,;.]|$))|level aim/i.test(text);
  if (contactDetail) {
    if (elevation === 'high') cues.push('指定の俯角から接触面の上面と背景の奥行きを見る');
    if (elevation === 'low') cues.push(horizontal ? '低い視点から水平に接触面を狙う' : '指定の仰角から接点と道具の下面を見る');
    if (telephoto) cues.push('長焦点で接点と背景の奥行きを圧縮');
    if (fisheye) cues.push('魚眼の周辺湾曲を保持');
    if (close) cues.push('届いた先端と対象へ寄る');
    cues.push('受け側の撮影位置・向き・ロールを物と周囲に投影。越境部は送り側からの輪郭を保つ');
    return `SHOT EXECUTION: ${cues.join('。')}。`;
  }
  if (elevation === 'high' || (elevation === 'low' && !horizontal)) cues.push(PANEL_SHOT_EXECUTION_ORDER);
  // The shared facial contract already limits acting to visible features. Reinforce
  // it at shots that explicitly hide faces, without repeating it in every frame.
  if (REAR_CAMERA_RE.test(text) || /後頭部|背面|顔[^。;；\n]*(?:画角外|画面外|映さない|写さない|隠れ)/.test(text)) cues.push(PANEL_VISIBILITY);
  if (close) cues.push(compact ? '主対象を寄りで切取' : 'tight crop on focal subject');
  else if (full) {
    const mixedCrop = /(?:腰|胸|膝|ひざ|肩)(?:から上|まで)|(?:waist|chest|knee)[ -]up|close[ -]up|bust|portrait|アップ|接写/i.test(text);
    cues.push(foreground
      ? `全身は頭から両靴まで一続きのPAGE DOMINANT FIGUREとしてページ内に大きく保持。元の矩形へ縮小せず、小コマを身体の周囲と背後へ配置。${mixedCrop ? '他の指定クロップは保持。' : ''}Camera・自然な遮蔽を保ち、隠れた四肢を露出しない`
      : breakout
      ? `全身は頭から両靴まで同じ身体としてページ内に保持。${breakout.part}は隣接P${breakout.into}へ一続きで越境し、元コマ内への全身縮小はしない。枠線と溝は身体の背後に隠す。${mixedCrop ? '他の指定クロップは保持。' : ''}Camera・自然な遮蔽を保ち、隠れた四肢を露出しない`
      : compact
      ? `${mixedCrop ? '全身指定の被写体のみ: ' : ''}頭から両靴とその先の床/頭上余白を枠内に。${mixedCrop ? '他の切取り保持。' : ''}自然な遮蔽/Camera/人物を保持、隠れた四肢は露出しない`
      : `${mixedCrop ? '全身指定の被写体のみ: ' : ''}head-to-feet inside panel with headroom and floor beyond BOTH shoes; ${mixedCrop ? '他の指定クロップは保持; ' : ''}natural occlusion allowed; keep Camera/cast, never expose hidden limbs`);
  }
  if (isPullbackShot(text)) cues.push(telephoto
    ? '望遠の引き: 撮影距離を離して指定範囲を収め、手前の手足だけを巨大化しない。人物間の距離は床上位置と重なりで示し、奥の人物を豆粒化しない。指定体格/切取りを保持'
    : compact ? '引き: 身体範囲/場の連続で距離を示す。前景大/遠景小は可。バスト化/一律縮小禁止、指定尺度/切取り優先' : 'wide framing: body extent and continuous setting reveal actor distances; foreground may stay large, receding actors smaller; not a bust portrait. Explicit scale/crop wins; no uniform shrinking to a fixed ratio');
  const crossesPanelEdge = Boolean(foreground || breakout);
  const cropEvidence = `${camera}\n${action}`;
  const explicitHeadCrop = hasSurfaceOnlyCrop(cropEvidence) || /(?:頭部|頭)(?:は|が|を)\s*(?:(?:画角|画面|フレーム|コマ)外(?!(?:では)?(?:ない|なく))|入れない|入れず|映さない|写さない)/u.test(cropEvidence);
  const highShotFraming = explicitHeadCrop
    ? `指定で画角外の頭を入れず、見える範囲を保持。${crossesPanelEdge ? '指定の越境も保持し、枠は身体の後ろに隠す。' : ''}`
    : close ? '' : crossesPanelEdge ? '指定の越境を保ち、重なる枠は身体の後ろに隠す。' : '頭上余白、枠は髪の後ろ、頭の切断禁止。';
  const highShotFramingEnglish = explicitHeadCrop
    ? `preserve the scripted visible parts and leave excluded heads outside the frame; ${crossesPanelEdge ? 'preserve the planned crossing and hide the border behind the continuous body; ' : ''}`
    : close ? '' : crossesPanelEdge ? 'preserve the planned crossing and hide the border behind the continuous body; ' : 'headroom/breakout; border behind hair; intact; ';
  if (elevation === 'high') cues.push(compact
    ? `俯瞰: 指定高から頭/肩の上面・胴の短縮・道具上面/床/卓面を可視範囲で投影。人物/場は同じ俯角、背景省略時も維持。${highShotFraming}指定角を弱めず強めない`
    : `${HIGH_SHOT_PROJECTION}; actors and setting share downward projection; ${highShotFramingEnglish}keep projection even with omitted BG; 指定角を弱めず強めない`);
  else if (elevation === 'low') cues.push(compact
    ? `${floor ? '床付近' : '低所'}: 座位/ちびの顔より下。${horizontal ? '水平を保ち低い地平線' : '見上げて顎/道具下面、後退する額、顔より低い地平線と上方収束。顔/体/場を同じ仰角にし、背景だけ傾けない'}。指定高/角度/体格を保持`
    : `${floor ? 'floor-level' : 'low'} camera below faces including crouched/chibi; ${horizontal ? 'keep horizontal aim and a low horizon' : 'look up: chin/jaw undersides, prop undersides from below; forehead recedes, horizon below faces, upward convergence; facial planes, body and setting share projection, not frontal faces on a tilted background'}; preserve scripted height/pitch/proportions`);
  if (elevation === 'low' && close && !horizontal) {
    cues.push(compact
      ? '仰角の接写: レンズは主動作より下。見上げた手・道具の下面を焦点にし、接触や切取りは維持'
      : 'upward close-up: lens below the focal action, looking up at the underside of the focal hand or object as visible; preserve the authored contact and crop');
  }
  if (elevation === 'high' && /真俯瞰|真下(?:に|を)(?:見る|見下ろ|捉え|撮)|真上から(?:真下へ|垂直に)|真上(?:90|９０)[度°]|directly overhead|straight down|nadir/i.test(text)) {
    cues.push(compact
      ? '真俯瞰: 光軸を鉛直下向きに固定。焦点の上面と床/卓面。水平面に実在する平行辺は画面でも平行。地平線・奥へすぼまる卓・斜めの肩越しに置換しない。指定の切取り保持'
      : 'straight-down view: vertical optical axis over the focal action; show its top planes and surrounding floor/table planes. Parallel edges of the level surface stay parallel in the image; no taper toward a distant edge, horizon or oblique shoulder view. Keep the authored crop');
    if (close && /手元|両手|手の甲|\bhands?\b/i.test(text)
      && /(?:顔|胴体|上半身)[^。.;；]{0,26}(?:画角外|画面外|映さない|写さない)|(?:face|head|torso)[^.;]{0,35}(?:out of (?:the )?frame|outside (?:the )?frame)/i.test(text)) {
      cues.push(compact
        ? '手元のみの指定範囲では手と前腕で人物の登場を満たす。人数確認のために画角外の顔・胴体や追加の腕を描かない'
        : 'Authored hand-detail crop: the visible hands and forearms satisfy cast presence; do not reveal any excluded face or torso, and do not draw an extra arm to show a whole actor');
    }
  }
  if (/(?:膝|腰|胸|肩|[^\s、。]+台|机|卓)(?:の高さ|高)から/i.test(text)) cues.push(compact ? '指定高の基準/角度保持。顔/文字のためにカメラを上げない' : 'keep scripted height landmark; pitch strength follows script; faces/text never lift camera');
  if (/(?:斜め(?:に(?:見上げ|見下ろ)|から|上|下|前|後ろ)|(?:左|右)(?:(?:前|後)?斜め|(?:前|後)方)|diagonal (?:view|camera)|oblique|three-quarter|3\/4)/i.test(text) && !/(?:正面|真正面|front[ -]on|frontal)/i.test(text)) cues.push(compact ? '斜め: 指定側、体の近遠面/場の縁/床の奥行を保持。平坦な正面整列は禁止' : 'oblique view: near/far body planes, receding setting edges/floor planes; staggered depth, not a flat frontal lineup; keep named camera side');
  if (/(?:左|右)?側面から|side[ -]view|profile (?:view|shot)/i.test(text)) cues.push(compact ? '側面: 指定側に沿う体の近遠面/四肢の重なり。正面化禁止' : 'side view: near/far body planes/limb overlap follow named side; no forced front-facing cast');
  // A rear camera position can be anchored to a room or prop, not the actors.
  // Preserve that relationship without assigning a new body turn or gaze.
  if (REAR_CAMERA_RE.test(text)) {
    const rearCue = '後方は基準対象に対して保持。人物の指定向きを保持し、見える正面/側面/背面はCamera/Actionの位置関係から投影。場所/道具の向きで全員を回さない。距離/切取り保持、肩越し接写を強制しない';
    cues.push(compact ? rearCue : `rear view: ${rearCue}`);
  }
  if (telephoto) {
    cues.push(compact ? '望遠: 遠い撮影位置+長焦点で奥行圧縮。背景は相対的に大きく近く、近遠面は似た尺度で重なり、奥行線の収束は弱い。ぼかしだけは不可' : 'distant camera + long focal length: compressed depth, background relatively larger/closer; overlapping depth planes at similar scale, weak convergence of receding edges; not blur alone');
    if (elevation === 'high') cues.push('望遠でも指定の俯角を保持。頭頂・肩上面・床を上から同じ角度で見る。圧縮するのは奥行きで、高さを水平へ戻さない。低い姿勢にCameraを下げない');
  }
  else if (fisheye || /wide[ -]angle|広角|hyper perspective/i.test(text)) cues.push(compact ? '近遠の尺度差、主対象保持' : 'near/far scale contrast; keep focal subject');
  if (fisheye) cues.push(compact ? '魚眼: 外縁湾曲/放射状歪み' : 'fisheye: curved outer edges, radial warp');
  const rollText = text
    .replace(/\b(?:head|face|chin|neck|body|shoulder)s?(?:\s+(?:is|are|slightly|gently|slowly))*[ -]+tilt(?:s|ed|ing)?\b|\btilt(?:s|ed|ing)?\s+(?:(?:the|her|his|their|a|an)\s+)?(?:head|face|chin|neck|body|shoulder)s?\b/gi, '')
    .replace(/(?:頭|顔|首|体|身体|肩)(?:の|が|は|を)(?:(?:少し|わずかに|軽く|大きく))*傾(?:き|斜|け|げ|く|い)/g, '');
  if (/dutch|\btilt(?:ed|ing)?\b|cinematic slant|ダッチ|傾き|傾斜|(?:画面|場面|鉛直|水平|カメラ|光軸|地平線)[^。;；\n]*傾(?:け|い|く)|(?:俯瞰|アオリ|煽り)から\s*[左右](?:へ|に)(?:少し|大きく)?傾け/i.test(rollText)) cues.push('ロール: 場面の鉛直/水平を光軸回りに投影。机の遠近線だけで代用せず透視収束保持。指定角を弱めず強めない');
  return cues.length ? `SHOT EXECUTION: ${cues.join('; ')}.` : '';
};

export const getPanelCompositionAssist = (panelText, _panelNumber, { compact = false } = {}) => {
  const camera = String(panelText || '').match(/\[Camera:\s*([^\]]+)\]/i)?.[1] || '';
  if (EXPLICIT_AZIMUTH_RE.test(camera)) {
    return compact
      ? 'PRESERVE EXPLICIT AZIMUTH; keep scripted body orientation and symmetry.'
      : 'PRESERVE EXPLICIT AZIMUTH: keep the scenario\'s named horizontal direction, body orientation and symmetry; do not add a conflicting turn.';
  }

  // コマ番号による固定ローテーションは、同じ演技に不要な振り向きや視点を足す。
  return compact
    ? 'SCENE-DRIVEN AZIMUTH: Action/contact/gaze; scripted head turn/symmetry/quiet/repeats; no numbered rotation.'
    : 'SCENE-DRIVEN AZIMUTH: unspecified side follows Action/contact/gaze and spatial continuity; show near/far body/setting planes. Keep scripted head turn/body orientation/symmetry/quiet/repeated framing; no panel-number rotation or forced face exposure.';
};
