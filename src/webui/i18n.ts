import { getStrings, resolveLang, type Lang, type Strings } from '../web/strings.ts';
import type { CategoryKey } from './theme.ts';

export interface PanelStrings extends Strings {
  tabExplore: string;
  tabRankings: string;
  tabIdea: string;
  onlyCompatible: string;
  onlyCompatibleTip: string;
  copyPackageId: string;
  copiedPackageId: (id: string) => string;
  installCheckingTitle: string;
  installBusyTitle: string;
  installBusyDesc: (name: string, version: string) => string;
  installSuccessToast: (name: string) => string;
  downloadFailedToast: string;
  noCompatResults: string;
  showAllSystems: string;
  resetSearch: string;
  sceneHint: string;
  authorViewTitle: (author: string) => string;
  zoomScreenshotTip: string;
  kindLabels: Record<string, string>;

  // Curated categories (zero collision)
  categoryNames: Record<CategoryKey, string>;

  // Official OS semantics (empty = cross-platform by default)
  osAllPlatforms: string;
  osOnlyPrefix: (names: string) => string;
  osExcludePrefix: (names: string) => string;
  osIncompatibleTag: string;

  // Official TAGS.md labels
  officialTagLabels: Record<string, string>;

  // Quick attribute filters
  filterOfficial: string;

  // Executive 4-metric labels
  metricDownloads: string;
  metricTools: string;
  metricContext: string;
  metricPlatform: string;
  contextLight: string;
  contextMedium: string;
  contextHeavy: string;
  toolsCountValue: (n: number) => string;
  communityFeedback: string;
  moreMetaAndReleases: string;
  declaredToolsHeading: (n: number) => string;

  // Compare Tray & Matrix
  addToCompare: string;
  inCompare: string;
  compareMaxToast: string;
  compareNeedTwoToast: string;
  compareTrayTitle: (n: number) => string;
  compareAction: (n: number) => string;
  compareClear: string;
  compareDrawerTitle: string;
  compareRowCategory: string;
  compareRowOs: string;
  compareRowDownloads: string;
  compareRowCommunity: string;
  compareRowContext: string;
  compareRowTags: string;
  compareRowUnique: string;
  compareRowMeta: string;
  compareNoUnique: string;

  // Idea Radar
  ideaPlaceholder: string;
  ideaSubmit: string;
  ideaIntroTitle: string;
  ideaIntroDesc: string;
  ideaExamples: readonly string[];
  ideaScannedMeta: (scanned: number, matched: number) => string;
  ideaToolsPreview: (n: number) => string;
  ideaNoToolsDeclared: string;
  ideaClearField: string;
  ideaMatchedTerms: string;

  // Curated scenes
  sceneLabels: Record<string, string>;

  // Sort (replaces opaque market score)
  sortByDaily: string;
  shuffleBrowse: string;
  sortByDownloads: string;
  sortByVotes: string;
  sortByUpdated: string;
  sortByName: string;
  sortByRelevance: string;
}

const EXTRA: Record<Lang, Omit<PanelStrings, keyof Strings>> = {
  zh: {
    tabExplore: '探索',
    tabRankings: '榜单',
    tabIdea: '查重',
    onlyCompatible: '仅兼容',
    onlyCompatibleTip: '隐藏明确排除了所选系统的扩展；未声明系统限制的扩展按官方规则默认全平台可用',
    copyPackageId: '点击复制包名',
    copiedPackageId: (id) => `已复制 ${id}`,
    installCheckingTitle: '正在校验扩展',
    installBusyTitle: '正在安装扩展',
    installBusyDesc: (name, version) => `${name}@${version}`,
    installSuccessToast: (name) => `已安装 ${name}，重启后生效`,
    downloadFailedToast: '下载失败，请尝试从 npm 源直接下载',
    noCompatResults: '当前筛选条件下暂无匹配扩展。',
    showAllSystems: '放开系统筛选',
    resetSearch: '重置全部筛选',
    sceneHint: '常见场景',
    authorViewTitle: (author) => `${author} 的扩展`,
    zoomScreenshotTip: '点击查看大图',
    kindLabels: { world: 'World', provider: 'Provider', bot: 'Bot' },

    categoryNames: {
      all: '全览',
      fresh: '上新',
      chat: '聊天',
      media: '视听',
      daily: '陪伴',
      game: '游戏',
      creative: '创作',
      work: '效率',
      infra: '系统',
      memory: '记忆',
    },

    osAllPlatforms: '未限制平台',
    osOnlyPrefix: (names) => `仅 ${names}`,
    osExcludePrefix: (names) => `不含 ${names}`,
    osIncompatibleTag: '不兼容当前系统',

    officialTagLabels: {
      local: '本地运行',
      'requires-key': '需密钥',
      'external-setup': '需外部服务',
      'requires-extension': '需前置扩展',
      'high-cost': '高 Token',
      'sensitive-data': '读隐私数据',
      'unofficial-api': '非官方协议',
      unsafe: '高权限',
      'injection-risk': '外部文本风险',
      experimental: '实验中',
    },

    filterOfficial: '官方 / 认证',

    metricDownloads: '近月下载',
    metricTools: '公开工具',
    metricContext: '上下文体量',
    metricPlatform: '平台支持',
    contextLight: '极轻',
    contextMedium: '适中',
    contextHeavy: '较重',
    toolsCountValue: (n) => `${n} 个`,
    communityFeedback: '社区反馈',
    moreMetaAndReleases: '包元信息与历史版本',
    declaredToolsHeading: (n) => `公开工具清单（${n}）`,

    addToCompare: '加入对比',
    inCompare: '已选对比',
    compareMaxToast: '一次最多并排对比 4 个扩展',
    compareNeedTwoToast: '至少选择 2 个扩展即可并排对比',
    compareTrayTitle: (n) => `已选 ${n} / 4`,
    compareAction: (n) => `并排对比 (${n})`,
    compareClear: '清空',
    compareDrawerTitle: '横向并排对比',
    compareRowCategory: '分类定位',
    compareRowOs: '平台支持',
    compareRowDownloads: '近月下载',
    compareRowCommunity: '社区反馈',
    compareRowContext: '上下文与工具',
    compareRowTags: '官方标签与接入',
    compareRowUnique: '相对差异亮点',
    compareRowMeta: '作者与更新',
    compareNoUnique: '暂无明显差异线索',

    ideaPlaceholder: '描述你想做的扩展构想（如「自动总结 QQ 群聊」「本地天气提醒」「Steam 游戏陪伴」）…',
    ideaSubmit: '扫描重合',
    ideaIntroTitle: '开发前先扫一眼生态覆盖',
    ideaIntroDesc: '输入你的功能想法，直接比对当前市场已公开的相似扩展与其工具声明，快速找到差异化空白。',
    ideaExamples: ['提醒喝水与课表日程', '一起听网易云并看歌词', 'QQ 群消息整理摘要', '查天气与出行建议'],
    ideaScannedMeta: (scanned, matched) => `已扫描 ${scanned} 个索引扩展 · 命中 ${matched} 个相关项`,
    ideaToolsPreview: (n) => `已公开 ${n} 个工具`,
    ideaNoToolsDeclared: '未公开工具声明',
    ideaClearField: '当前市场未检出直接重合方案，存在较高差异化空间。',
    ideaMatchedTerms: '命中词',

    sceneLabels: {
      'qq-chat': 'QQ 群聊接入',
      'qq-history': '找回与整理群消息',
      wechat: '微信对话',
      'listen-together': '一起听歌',
      lyrics: '听歌看歌词',
      tts: '语音合成朗读',
      'diary-memory': '记忆与日记',
      tarot: '塔罗占卜',
      'travel-pet': '桌宠生活陪伴',
      rpg: '跑团与桌游',
      'game-buddy': '游戏陪玩助手',
      'image-gen': '图像与内容创作',
      'todo-remind': '日程与定时提醒',
      'web-search': '联网搜索浏览',
      office: '文档与办公处理',
      weather: '实时天气预报',
      'provider-model': '接入更多模型源',
      diagnose: '运行诊断与监控',
    },

    sortByDaily: '每日轮换',
    shuffleBrowse: '随机看看',
    sortByDownloads: '近 30 天下载',
    sortByVotes: '社区净好评',
    sortByUpdated: '最近更新',
    sortByName: '按包名',
    sortByRelevance: '相关度优先',
  },
  'zh-Hant': {
    tabExplore: '探索',
    tabRankings: '榜單',
    tabIdea: '查重',
    onlyCompatible: '僅相容',
    onlyCompatibleTip: '隱藏明確排除了所選系統的擴展；未宣告系統限制者依官方規則預設全平台可用',
    copyPackageId: '點擊複製套件名',
    copiedPackageId: (id) => `已複製 ${id}`,
    installCheckingTitle: '正在校驗擴展',
    installBusyTitle: '正在安裝擴展',
    installBusyDesc: (name, version) => `${name}@${version}`,
    installSuccessToast: (name) => `已安裝 ${name}，重啟後生效`,
    downloadFailedToast: '下載失敗，請嘗試從 npm 直接下載',
    noCompatResults: '目前篩選條件下暫無相符擴展。',
    showAllSystems: '顯示全部系統',
    resetSearch: '重設全部篩選',
    sceneHint: '常見場景',
    authorViewTitle: (author) => `${author} 的擴展`,
    zoomScreenshotTip: '點擊檢視大圖',
    kindLabels: { world: 'World', provider: 'Provider', bot: 'Bot' },

    categoryNames: {
      all: '全覽',
      fresh: '上新',
      chat: '聊天',
      media: '視聽',
      daily: '陪伴',
      game: '遊戲',
      creative: '創作',
      work: '效率',
      infra: '系統',
      memory: '記憶',
    },

    osAllPlatforms: '未限制平台',
    osOnlyPrefix: (names) => `僅 ${names}`,
    osExcludePrefix: (names) => `不含 ${names}`,
    osIncompatibleTag: '不相容目前系統',

    officialTagLabels: {
      local: '本機執行',
      'requires-key': '需金鑰',
      'external-setup': '需外部服務',
      'requires-extension': '需前置擴展',
      'high-cost': '高 Token',
      'sensitive-data': '讀隱私資料',
      'unofficial-api': '非官方協定',
      unsafe: '高權限',
      'injection-risk': '外部文字風險',
      experimental: '實驗中',
    },

    filterOfficial: '官方 / 認證',

    metricDownloads: '近月下載',
    metricTools: '公開工具',
    metricContext: '上下文體量',
    metricPlatform: '平台支援',
    contextLight: '極輕',
    contextMedium: '適中',
    contextHeavy: '較重',
    toolsCountValue: (n) => `${n} 個`,
    communityFeedback: '社群回饋',
    moreMetaAndReleases: '套件資訊與歷史版本',
    declaredToolsHeading: (n) => `公開工具清單（${n}）`,

    addToCompare: '加入對比',
    inCompare: '已選對比',
    compareMaxToast: '一次最多並排對比 4 個擴展',
    compareNeedTwoToast: '至少選擇 2 個擴展即可並排對比',
    compareTrayTitle: (n) => `已選 ${n} / 4`,
    compareAction: (n) => `並排對比 (${n})`,
    compareClear: '清空',
    compareDrawerTitle: '橫向並排對比',
    compareRowCategory: '分類定位',
    compareRowOs: '平台支援',
    compareRowDownloads: '近月下載',
    compareRowCommunity: '社群回饋',
    compareRowContext: '上下文與工具',
    compareRowTags: '官方標籤與接入',
    compareRowUnique: '相對差異亮點',
    compareRowMeta: '作者與更新',
    compareNoUnique: '暫無明顯差異線索',

    ideaPlaceholder: '描述你想開發的擴展構想（如「群聊摘要」「本機天氣提醒」「遊戲陪玩」）…',
    ideaSubmit: '掃描重合',
    ideaIntroTitle: '開發前先掃一眼生態覆蓋',
    ideaIntroDesc: '輸入功能想法，比對市場現有相似擴展與已公開的工具宣告，快速找出差異化切入點。',
    ideaExamples: ['提醒喝水與課表日程', '一起聽歌並看歌詞', 'QQ 群訊息整理摘要', '查天氣與出行建議'],
    ideaScannedMeta: (scanned, matched) => `已掃描 ${scanned} 個索引擴展 · 命中 ${matched} 個相關項`,
    ideaToolsPreview: (n) => `已公開 ${n} 個工具`,
    ideaNoToolsDeclared: '未公開工具宣告',
    ideaClearField: '目前市場未檢出直接重合方案，具較高差異化空間。',
    ideaMatchedTerms: '命中詞',

    sceneLabels: {
      'qq-chat': 'QQ 群聊接入',
      'qq-history': '找回與整理群訊息',
      wechat: '微信對話',
      'listen-together': '一起聽歌',
      lyrics: '聽歌看歌詞',
      tts: '語音合成朗讀',
      'diary-memory': '記憶與日記',
      tarot: '塔羅占卜',
      'travel-pet': '桌寵生活陪伴',
      rpg: '跑團與桌遊',
      'game-buddy': '遊戲陪玩助手',
      'image-gen': '圖像與內容創作',
      'todo-remind': '日程與定時提醒',
      'web-search': '聯網搜尋瀏覽',
      office: '文件與辦公處理',
      weather: '即時天氣預報',
      'provider-model': '接入更多模型源',
      diagnose: '執行診斷與監控',
    },

    sortByDaily: '每日輪換',
    shuffleBrowse: '隨機看看',
    sortByDownloads: '近 30 天下載',
    sortByVotes: '社群淨好評',
    sortByUpdated: '最近更新',
    sortByName: '按套件名',
    sortByRelevance: '相關度優先',
  },
  en: {
    tabExplore: 'Explore',
    tabRankings: 'Rankings',
    tabIdea: 'Idea Radar',
    onlyCompatible: 'Compatible',
    onlyCompatibleTip: 'Hide packages that exclude the selected OS; undeclared OS defaults to all platforms per Cortico rules',
    copyPackageId: 'Copy package name',
    copiedPackageId: (id) => `Copied ${id}`,
    installCheckingTitle: 'Verifying extension',
    installBusyTitle: 'Installing extension',
    installBusyDesc: (name, version) => `${name}@${version}`,
    installSuccessToast: (name) => `Installed ${name}. Restart to apply.`,
    downloadFailedToast: 'Download failed. Try opening npm directly.',
    noCompatResults: 'No extensions match the current filters.',
    showAllSystems: 'Show all platforms',
    resetSearch: 'Reset all filters',
    sceneHint: 'Quick scenes',
    authorViewTitle: (author) => `Extensions by ${author}`,
    zoomScreenshotTip: 'Click to zoom',
    kindLabels: { world: 'World', provider: 'Provider', bot: 'Bot' },

    categoryNames: {
      all: 'All',
      fresh: 'New',
      chat: 'Chat',
      media: 'Media',
      daily: 'Companion',
      game: 'Games',
      creative: 'Creative',
      work: 'Productivity',
      infra: 'System',
      memory: 'Memory',
    },

    osAllPlatforms: 'No OS restriction listed',
    osOnlyPrefix: (names) => `${names} only`,
    osExcludePrefix: (names) => `Excludes ${names}`,
    osIncompatibleTag: 'Incompatible',

    officialTagLabels: {
      local: 'Local',
      'requires-key': 'API Key',
      'external-setup': 'External Setup',
      'requires-extension': 'Needs Extension',
      'high-cost': 'High Token',
      'sensitive-data': 'Sensitive Data',
      'unofficial-api': 'Unofficial API',
      unsafe: 'High Privilege',
      'injection-risk': 'External Input Risk',
      experimental: 'Experimental',
    },

    filterOfficial: 'Official / Certified',

    metricDownloads: 'Monthly Downloads',
    metricTools: 'Declared Tools',
    metricContext: 'Context Footprint',
    metricPlatform: 'Platforms',
    contextLight: 'Light',
    contextMedium: 'Medium',
    contextHeavy: 'Heavy',
    toolsCountValue: (n) => String(n),
    communityFeedback: 'Community',
    moreMetaAndReleases: 'Package metadata & release history',
    declaredToolsHeading: (n) => `Declared tools (${n})`,

    addToCompare: 'Compare',
    inCompare: 'Selected',
    compareMaxToast: 'You can compare up to 4 extensions side-by-side',
    compareNeedTwoToast: 'Select at least 2 extensions to compare',
    compareTrayTitle: (n) => `${n} / 4 selected`,
    compareAction: (n) => `Compare (${n})`,
    compareClear: 'Clear',
    compareDrawerTitle: 'Side-by-Side Comparison',
    compareRowCategory: 'Category',
    compareRowOs: 'Platforms',
    compareRowDownloads: 'Monthly Downloads',
    compareRowCommunity: 'Community',
    compareRowContext: 'Context & Tools',
    compareRowTags: 'Official Tags',
    compareRowUnique: 'Distinct Claims',
    compareRowMeta: 'Author & Updated',
    compareNoUnique: 'No distinct claims extracted',

    ideaPlaceholder: 'Describe your extension idea (e.g. "weather umbrella alert", "QQ group digest", "music buddy")…',
    ideaSubmit: 'Check overlap',
    ideaIntroTitle: 'Scan existing ecosystem coverage before building',
    ideaIntroDesc: 'Enter an extension idea to inspect similar marketplace entries and their declared tools.',
    ideaExamples: ['calendar & timetable reminders', 'listen to music with lyrics', 'QQ group message digest', 'daily weather forecast'],
    ideaScannedMeta: (scanned, matched) => `Scanned ${scanned} indexed packages · ${matched} related`,
    ideaToolsPreview: (n) => `${n} declared tools`,
    ideaNoToolsDeclared: 'No declared tools',
    ideaClearField: 'No direct overlap detected in the current snapshot — open space for differentiation.',
    ideaMatchedTerms: 'Matched',

    sceneLabels: {
      'qq-chat': 'QQ Group Bridge',
      'qq-history': 'Group History & Digest',
      wechat: 'WeChat Bridge',
      'listen-together': 'Listen Together',
      lyrics: 'Lyrics Companion',
      tts: 'Text-to-Speech',
      'diary-memory': 'Memory & Diary',
      tarot: 'Tarot Reading',
      'travel-pet': 'Companion Life',
      rpg: 'Tabletop & RPG',
      'game-buddy': 'Game Co-pilot',
      'image-gen': 'Image & Creation',
      'todo-remind': 'Calendar & Reminders',
      'web-search': 'Web Search & Browser',
      office: 'Docs & Office',
      weather: 'Weather Forecast',
      'provider-model': 'Model Providers',
      diagnose: 'Diagnostics & Monitoring',
    },

    sortByDaily: 'Daily Shuffle',
    shuffleBrowse: 'Shuffle',
    sortByDownloads: '30-day Downloads',
    sortByVotes: 'Net Upvotes',
    sortByUpdated: 'Recently Updated',
    sortByName: 'Package Name',
    sortByRelevance: 'Relevance',
  },
  ja: {
    tabExplore: '探索',
    tabRankings: 'ランキング',
    tabIdea: '重複チェック',
    onlyCompatible: '互換のみ',
    onlyCompatibleTip: '選択した OS を明示的に除外する拡張を非表示にします（未指定は全 OS 対応）',
    copyPackageId: 'パッケージ名をコピー',
    copiedPackageId: (id) => `${id} をコピーしました`,
    installCheckingTitle: '拡張を確認中',
    installBusyTitle: '拡張をインストール中',
    installBusyDesc: (name, version) => `${name}@${version}`,
    installSuccessToast: (name) => `${name} をインストールしました。再起動後に反映されます`,
    downloadFailedToast: 'ダウンロードに失敗しました。npm から直接取得してください',
    noCompatResults: '現在の条件に一致する拡張はありません。',
    showAllSystems: '全 OS を表示',
    resetSearch: '条件をリセット',
    sceneHint: '定番シーン',
    authorViewTitle: (author) => `${author} の拡張`,
    zoomScreenshotTip: 'クリックで拡大',
    kindLabels: { world: 'World', provider: 'Provider', bot: 'Bot' },

    categoryNames: {
      all: 'すべて',
      fresh: '新着',
      chat: 'チャット',
      media: '音楽・音声',
      daily: '日常・相棒',
      game: 'ゲーム',
      creative: '創作',
      work: '仕事・効率',
      infra: 'システム',
      memory: '記憶',
    },

    osAllPlatforms: 'OS 制限の記載なし',
    osOnlyPrefix: (names) => `${names} 限定`,
    osExcludePrefix: (names) => `${names} 非対応`,
    osIncompatibleTag: '非対応 OS',

    officialTagLabels: {
      local: 'ローカル実行',
      'requires-key': 'API キー必要',
      'external-setup': '外部連携必要',
      'requires-extension': '前提拡張あり',
      'high-cost': '高トークン',
      'sensitive-data': '機密データ読取',
      'unofficial-api': '非公式 API',
      unsafe: '高権限操作',
      'injection-risk': '外部入力リスク',
      experimental: '実験的',
    },

    filterOfficial: '公式 / 認証',

    metricDownloads: '月間 DL',
    metricTools: '公開ツール',
    metricContext: '負荷目安',
    metricPlatform: '対応 OS',
    contextLight: '軽量',
    contextMedium: '標準',
    contextHeavy: '重め',
    toolsCountValue: (n) => `${n} 個`,
    communityFeedback: 'コミュニティ',
    moreMetaAndReleases: 'パッケージ詳細・リリース履歴',
    declaredToolsHeading: (n) => `公開ツール一覧（${n}）`,

    addToCompare: '比較に追加',
    inCompare: '比較中',
    compareMaxToast: '同時に比較できるのは最大 4 件です',
    compareNeedTwoToast: '比較するには 2 件以上選択してください',
    compareTrayTitle: (n) => `${n} / 4 件選択`,
    compareAction: (n) => `並べて比較 (${n})`,
    compareClear: 'クリア',
    compareDrawerTitle: '拡張の横並び比較',
    compareRowCategory: 'カテゴリ',
    compareRowOs: '対応 OS',
    compareRowDownloads: '月間 DL',
    compareRowCommunity: 'コミュニティ',
    compareRowContext: '負荷とツール数',
    compareRowTags: '公式タグ・要件',
    compareRowUnique: '固有の特徴',
    compareRowMeta: '作者・更新日',
    compareNoUnique: '目立った差分なし',

    ideaPlaceholder: '作りたい拡張のアイデアを入力（例:「天気通知」「音楽を一緒に聴く」「チャット要約」）…',
    ideaSubmit: '重複を調査',
    ideaIntroTitle: '開発前に既存エコシステムをスキャン',
    ideaIntroDesc: 'アイデアを入力すると、市場の類似拡張と公開ツール宣言を一覧で確認できます。',
    ideaExamples: ['予定とリマインダー', '歌詞付きで一緒に音楽を聴く', 'グループチャット要約', '毎日の天気予報'],
    ideaScannedMeta: (scanned, matched) => `${scanned} 件を走査 · ${matched} 件の関連候補`,
    ideaToolsPreview: (n) => `公開ツール ${n} 件`,
    ideaNoToolsDeclared: 'ツール宣言なし',
    ideaClearField: '直接重複する候補は見つかりませんでした。差別化の余地があります。',
    ideaMatchedTerms: '一致語',

    sceneLabels: {
      'qq-chat': 'QQ グループ連携',
      'qq-history': '履歴検索・要約',
      wechat: 'WeChat 連携',
      'listen-together': '一緒に聴く',
      lyrics: '歌詞表示',
      tts: '音声合成 (TTS)',
      'diary-memory': '記憶・日記',
      tarot: 'タロット占い',
      'travel-pet': '日常パートナー',
      rpg: 'TRPG・ボードゲーム',
      'game-buddy': 'ゲーム伴走',
      'image-gen': '画像・創作',
      'todo-remind': '予定・リマインダー',
      'web-search': 'Web 検索・ブラウザ',
      office: 'ドキュメント処理',
      weather: '天気予報',
      'provider-model': 'モデル追加',
      diagnose: '診断・監視',
    },

    sortByDaily: '日替わり',
    shuffleBrowse: 'シャッフル',
    sortByDownloads: '過去30日間のDL',
    sortByVotes: '賛成票 − 反対票',
    sortByUpdated: '更新が新しい順',
    sortByName: '名前順',
    sortByRelevance: '関連度順',
  },
};

export function getPanelStrings(language: string | undefined): PanelStrings {
  const lang = resolveLang(language);
  const base = getStrings(lang);
  return {
    ...base,
    ...EXTRA[lang],
    searchPlaceholder: {
      zh: '说说你想做什么，也可以搜扩展名、包名或作者',
      'zh-Hant': '說說你想做什麼，也可以搜擴充名稱、套件名稱或作者',
      en: 'Describe a task or enter an extension, package ID or author…',
      ja: 'やりたいことや拡張名・パッケージ名・作者で検索…',
    }[lang],
  };
}

export function formatOsLabel(
  compat: { restricted: boolean; included: readonly ('darwin' | 'win32' | 'linux' | 'unknown')[] | null; excluded: readonly ('darwin' | 'win32' | 'linux' | 'unknown')[] },
  s: PanelStrings,
): string {
  if (!compat.restricted || !compat.included) return s.osAllPlatforms;
  if (compat.excluded.length === 1 && compat.included.length === 2) {
    return s.osExcludePrefix(s.platforms[compat.excluded[0]]);
  }
  const names = compat.included.map((os) => s.platforms[os]).join(' · ');
  return compat.included.length === 1 ? s.osOnlyPrefix(names) : names;
}
