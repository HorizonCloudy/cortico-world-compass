import type { Lang } from '../web/strings.ts';

export function showcaseCopy(lang: Lang) {
  const t = (zh: string, hant: string, en: string, ja: string) =>
    lang === 'zh' ? zh : lang === 'zh-Hant' ? hant : lang === 'ja' ? ja : en;
  return {
    title: t('发现', '發現', 'Discover', '発見'),
    submit: t('作者投稿', '作者投稿', 'Submit a story', '作者投稿'),
    search: t('在发现页搜扩展、作者或展示内容', '在發現頁搜尋擴充、作者或展示內容', 'Search Discover by name, creator or story', '作品・作者・紹介を検索'),
    count: (n: number) => t(n + ' 个扩展可预览', n + ' 個擴充可預覽', n + ' visual listings', '画像・動画付きの拡張 ' + n + ' 件'),
    market: t('市场截图', '市場截圖', 'Marketplace', 'マーケット画像'),
    creator: t('作者自荐', '作者自薦', 'By the creator', '作者による紹介'),
    open: t('查看扩展', '查看擴充', 'View extension', '拡張を見る'),
    all: t('全部作品', '所有作品', 'All stories', 'すべて'),
    more: t('更多作品', '更多作品', 'More to explore', 'ほかの作品'),
    load: t('加载更多', '載入更多', 'Show more', 'もっと見る'),
    allTypes: t('全部分类', '所有分類', 'All categories', '全カテゴリー'),
    videos: t('有视频', '有影片', 'With video', '動画あり'),
    video: t('演示视频', '示範影片', 'Video demo', 'デモ動画'),
    view: t('查看大图', '查看大圖', 'View gallery', '拡大する'),
    photo: (n: number) => t(n + ' 张图', n + ' 張圖', n === 1 ? '1 image' : n + ' images', '画像 ' + n + ' 枚'),
    unavailable: t('图片暂不可用', '圖片暫時無法使用', 'Image unavailable', '画像を読み込めません'),
    previous: t('上一个作品', '上一個作品', 'Previous story', '前の作品'),
    next: t('下一个作品', '下一個作品', 'Next story', '次の作品'),
    prevImage: t('上一张', '上一張', 'Previous image', '前の画像'),
    nextImage: t('下一张', '下一張', 'Next image', '次の画像'),
    close: t('关闭', '關閉', 'Close', '閉じる'),
    play: t('播放视频', '播放影片', 'Play video', '動画を再生'),
    external: t('在新页面观看', '在新頁面觀看', 'Watch in a new tab', '新しいタブで再生'),
    videoError: t('此处无法播放，可打开原视频。', '此處無法播放，可開啟原影片。', 'Playback unavailable. Open the video directly.', '元動画を開いてください。'),
    noContent: t('没有符合条件的作品，试试其他关键词或调整上方筛选。', '沒有符合條件的作品，請調整搜尋或篩選。', 'No matching stories. Try another search or filter.', '条件に合う作品がありません。検索や絞り込みを変更してください。'),
    source: t('市场截图自动收录，作者投稿经指南针审核后展示。展示顺序与下载榜无关。', '市場截圖自動收錄，作者投稿經審核後展示。展示順序與下載榜無關。', 'Marketplace screenshots are automatic. Creator stories are reviewed separately from download charts.', 'マーケット画像は自動掲載。作者投稿は審査制で、ダウンロード順位には影響しません。'),
    offline: t('暂未同步，沿用可用清单', '暫未同步，沿用可用清單', 'Offline · using the last available edition', '前回の一覧を表示中'),
    preview: t('预览投稿', '預覽投稿', 'Preview submission', '投稿をプレビュー'),
    fieldPackage: t('选择你的扩展', '選擇你的擴充', 'Choose your extension', '自分の拡張を選択'),
    hintPackage: t('输入名称或包名筛选', '輸入名稱或套件名稱', 'Filter by name or package ID', '名前またはパッケージ名で検索'),
    headline: t('一句话标题', '一句話標題', 'Headline', '見出し'),
    summary: t('介绍一个真实使用场景', '介紹一個實際使用情境', 'Describe a real use case', '実際の使い方'),
    images: t('补充图片 · 每行一条，最多 5 张', '補充圖片 · 每行一條，最多 5 張', 'Extra images · up to 5, one link per line', '追加画像 · 1 行に 1 件、最大 5 枚'),
    url: t('演示视频 · 可选', '示範影片 · 選填', 'Video · optional', 'デモ動画 · 任意'),
    media: t('已有市场截图会自动沿用。图片和 MP4 / WebM 请在 GitHub 文件页按 Y 后复制地址。也支持哔哩哔哩和 YouTube 的视频页。', '市場截圖會沿用。在 GitHub 檔案頁按 Y 並複製圖片或影片網址。也接受嗶哩嗶哩和 YouTube。', 'Existing screenshots are included. For images and MP4 / WebM, press Y on the GitHub file page and copy its permalink. Bilibili and YouTube links also work.', '既存の画像を利用できます。GitHub でファイルを開き Y を押して画像・動画の URL をコピー。Bilibili と YouTube も対応。'),
    review: t('请只提交有权展示的素材，遮住密钥、聊天记录等隐私。预览不会发布。复制投稿后，到 GitHub 公开议题粘贴，等待维护者审核。', '請確認素材授權並遮住個資。預覽不會發布。複製後貼到 GitHub 公開議題，等待審核。', 'Use media you can share and remove private data. Preview stays local. Copy your draft to a public GitHub issue for review.', '公開できる素材だけを使用し、個人情報を隠してください。プレビュー後に GitHub の公開 Issue に貼り付けて審査を依頼できます。'),
    copy: t('复制投稿', '複製投稿', 'Copy submission', '投稿をコピー'),
    issue: t('去 GitHub 投稿', '前往 GitHub 投稿', 'Open GitHub issue', 'GitHub に投稿'),
    draft: t('仅本地预览', '僅本機預覽', 'Local draft', 'ローカルプレビュー'),
  };
}
export type ShowcaseCopy = ReturnType<typeof showcaseCopy>;
