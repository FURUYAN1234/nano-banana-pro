# Third-party notices / 第三者ソフトウェア通知

This project uses third-party software. Their licenses apply to their
respective components. The following application runtime dependencies are
recorded from [package-lock.json](package-lock.json), checked on 2026-11-16:

| Component | Version | License |
| --- | ---: | --- |
| @tailwindcss/postcss | 4.1.18 | MIT |
| budoux | 0.10.3 | Apache-2.0 |
| clsx | 2.1.1 | MIT |
| framer-motion | 12.27.5 | MIT |
| lucide-react | 0.562.0 | ISC |
| react | 19.2.3 | MIT |
| react-dom | 19.2.3 | MIT |
| tailwind-merge | 3.4.0 | MIT |
| three | 0.184.0 | MIT |

The layered PSD exporter uses these packages from the same lockfile. Their bundled license texts are in [public/licenses/psd](public/licenses/psd) and published with the browser distribution. / PSD書き出しは同じロックファイルの以下のパッケージを使います。ライセンス本文は左記のフォルダーとブラウザー配布物に同梱しています。

| PSD component / PSD書き出しの依存関係 | Version / 版 | License / ライセンス |
| --- | ---: | --- |
| @xmldom/xmldom | 0.9.12 | MIT |
| ag-psd | 34.2.3 | MIT |
| base64-js | 1.5.1 | MIT |
| fast-png | 6.4.0 | MIT |
| iobuffer | 5.4.0 | MIT |
| @types/pako (type declarations) | 2.0.4 | MIT |
| pako | 2.1.0 | MIT and zlib |
| svgpath | 2.6.0 | MIT |

The local MCP package has a separate [dependency lock](mcp/package-lock.json).
Its production dependencies include the MCP server, core, Node HTTP adapter,
client and `zod`. The client package connects the included stdio adapter to the
shared local HTTP service and is also used by the protocol tests.

| MCP component | Version | License |
| --- | ---: | --- |
| @modelcontextprotocol/server | 2.4.0 | Apache-2.0 |
| @modelcontextprotocol/core | 2.4.0 | Apache-2.0 |
| @modelcontextprotocol/node | 2.1.2 | Apache-2.0 |
| @modelcontextprotocol/client | 2.4.0 | Apache-2.0 |
| zod | 4.6.7 | MIT |

The complete dependency graph and license texts are available from the
corresponding package distributions. This notice does not grant rights in
third-party software, user uploads, or material that is not explicitly covered
by this repository's license documents.

本プロジェクトには第三者ソフトウェアが含まれ、それぞれのコンポーネントには各ライセンスが適用されます。上表は2026年11月16日にロックファイルで確認したアプリの実行時依存関係と、ローカルMCPで使う主要コンポーネントです。MCPクライアントのパッケージは、同梱のstdioアダプターから共通のローカルHTTPサービスへの接続、および検査に使います。完全な依存関係は上記ロックファイル、ライセンス本文は各パッケージ配布物で確認してください。本書は、第三者ソフトウェア、ユーザーアップロード、または本リポジトリのライセンス文書で明示されていない素材に関する権利を許諾するものではありません。

### CLIP STUDIO pen layers

The CLIP export uses the MIT-licensed stroke extraction from AI Tracer Nazori-kun (commit 283da33) and the MIT-licensed clipvec runtime and template. See the licenses and upstream provenance under mcp/clip/.
