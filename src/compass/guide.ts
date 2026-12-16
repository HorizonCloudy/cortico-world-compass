import { classifyPackage, type CuratedSection } from './classify.ts';
import { qqRole, withoutSupportContacts } from './evidence.ts';
import { compatibility } from './search.ts';
import type { Section } from './topics.ts';
import type { Catalog, Package, Platform } from './types.ts';

type Purpose = {
  id: string;
  name: string;
  example: string;
  pattern: RegExp;
  excludePattern?: RegExp;
  conditions: string[];
  qqRole?: 'bridge' | 'specialist';
  /** Unified top-level categories allowed for this purpose entry. */
  sections?: readonly CuratedSection[];
  /** Official Cortico function tags that admit cross-category candidates into this scene. */
  officialTags?: readonly string[];
  /** Top-level categories excluded even when an official tag matches (e.g. games mentioning TTS). */
  excludeSections?: readonly CuratedSection[];
};

export const guide: { id: string; title: string; section: Section; curatedSection: CuratedSection; purposes: Purpose[] }[] = [
  { id: 'qq', title: '💬 聊天', section: 'chat', curatedSection: 'chat', purposes: [
    { id: 'join', name: '在 QQ 群里一起聊天', example: '让 Coopanion 在群里看消息、回消息。', pattern: /QQ|OneBot|NapCat|SnowLuma/i,
      conditions: ['QQ 官方机器人接口', 'OneBot 桥接', '发送前确认'], qqRole: 'bridge' },
    { id: 'organize', name: '帮我找回群里的消息', example: '找历史消息，或把一长串转发翻开看。', pattern: /群消息摘要|群消息整理|合并转发|forward_by_id|qqd_add|(?:read|grep)_history|聊天历史|历史查找/i,
      conditions: ['聊天历史', '群消息整理', '合并转发'], qqRole: 'specialist' },
    { id: 'voice', name: '把群语音变成文字', example: '收到语音时，也能知道对方说了什么。', pattern: /语音转写|语音识别|qq_audio_transcribe|voice_studio_transcribe|transcribe QQ/i,
      conditions: ['语音转写', '本地运行'], qqRole: 'specialist' },
    { id: 'wechat', name: '在微信里一起聊', example: '想把日常对话接到微信。', pattern: /微信|WeChat|Weixin/i,
      conditions: ['发送前确认', '接入要求', '系统声明'], sections: ['chat'], officialTags: ['im'] },
  ] },
  { id: 'music', title: '🎵 视听', section: 'media', curatedSection: 'media', purposes: [
    { id: 'together', name: '找个一起听歌的搭子', example: '放歌时聊聊这首歌，或一起跟着听。', pattern: /一起听|同步播放|听搭子|音乐搭子|陪听|music_listen|music_now|listen together/i,
      conditions: ['同步听歌', '音乐队列', '系统声明'], sections: ['media'] },
    { id: 'lyrics', name: '听歌时想看歌词', example: '看看现在唱到哪句，也能聊聊歌词。', pattern: /歌词|(?:^|_)lyrics\b/i,
      conditions: ['歌词', '同步听歌', '音乐队列'], sections: ['media'] },
    { id: 'request-song', name: '说个歌名，它帮我放', example: '说出想听的歌，适合想少动鼠标的人。', pattern: /帮.{0,8}点歌|说歌名就(?:搜|直接放歌)|查歌、点歌|音乐队列|点歌队列|music_queue|netease_play/i,
      conditions: ['音乐队列', '系统声明', '接入要求'], sections: ['media'] },
    {
      id: 'read-aloud',
      name: '把文字念出来',
      example: '用更喜欢的声音听它说话。',
      pattern: /语音合成|文字转语音|文本转语音|\bTTS\b|gpt-?sovits|cosyvoice|edge-?tts|气泡朗读|流式语音播报|(?:语音|音色).{0,24}(?:本机合成|本地合成|合成|朗读|说出|播报)|本机合成|(?:sovits|voice_studio|tts)_speak|say a line aloud/i,
      conditions: ['语音合成', '本地运行', '接入要求'],
      sections: ['media'],
      officialTags: ['voice'],
      excludeSections: ['game', 'memory', 'infra'],
    },
  ] },
  { id: 'schedule', title: '🌿 陪伴', section: 'daily', curatedSection: 'daily', purposes: [
    { id: 'record', name: '帮我记个待办', example: '比如记下明天要交的东西。', pattern: /记录(?:待办|日程)|待办事项|日程(?:与便签|管理)|管理日程|日历(?:提醒|同步)|calendar_(?:create|add)|todo_(?:add|create)/i,
      conditions: ['日历同步', '接入要求', '系统声明'], sections: ['work', 'daily'] },
    { id: 'remind', name: '到点提醒我', example: '比如上课前、喝水时提醒一句。', pattern: /日程提醒|定时提醒|周期提醒|循环提醒|重复提醒|提醒事项|日历提醒|课表导入|导入课表|课程表|timetable_import|reminder_(?:add|create)|\bcalendar\b|\breminder\b/i,
      conditions: ['周期提醒', '课表导入', '日历同步'], sections: ['work', 'daily'] },
    { id: 'automate', name: '到点帮我切换设置', example: '比如晚上自动换个模型、关掉插件。', pattern: /按时刻自动切换模型|定时切换模型|切换模型[与和]上下文|启停应用|定时.{0,10}(?:开启|关闭)(?:插件|应用)/i,
      conditions: ['系统声明', '接入要求', '上下文开销'], sections: ['infra', 'work', 'daily'] },
    { id: 'weather', name: '看看今天要不要带伞', example: '看看当地天气，出门前心里有数。', pattern: /天气预报|查询天气|实时天气|weather_forecast|weather_now|\bweather\b/i,
      conditions: ['接入要求', '系统声明'], sections: ['work', 'daily'] },
    { id: 'tarot', name: '一起抽张牌', example: '试试每日一抽，或用牌阵整理思路。', pattern: /塔罗|每日一抽|tarot_draw|\btarot\b/i,
      conditions: ['接入要求', '上下文开销'], sections: ['daily'] },
  ] },
  { id: 'game', title: '🎮 游戏', section: 'game', curatedSection: 'game', purposes: [
    { id: 'rpg', name: '一起玩故事或跑团', example: '一起探索故事，掷骰决定接下来发生什么。', pattern: /跑团|桌游|掷骰|骰子|\b(?:RPG|TRPG|DnD|CoC)\b|文字冒险|剧本杀|角色扮演|地下城/i,
      conditions: ['接入要求', '系统声明'], sections: ['game'], officialTags: ['game'] },
    { id: 'game-buddy', name: '玩游戏时让它陪我', example: '聊聊正在玩的游戏，或请它帮忙看看局势。', pattern: /陪玩|游戏助手|一起玩|对局|游戏陪伴|副驾|联机|minecraft|我的世界|telemetry|战绩/i,
      conditions: ['系统声明', '上下文开销'], sections: ['game'], officialTags: ['game'] },
  ] },
  { id: 'work', title: '🛠️ 效率', section: 'web_work', curatedSection: 'work', purposes: [
    { id: 'web-search', name: '帮我上网找资料', example: '遇到问题时，帮我搜网页或找来源。', pattern: /网页搜索|上网搜索|搜索引擎|联网搜索|联网问答|web_search|websearch/i,
      conditions: ['接入要求', '上下文开销'], sections: ['work'], officialTags: ['internet', 'browser'], excludeSections: ['game', 'media', 'chat'] },
    { id: 'office', name: '帮我处理文档', example: '读文件、整理表格或生成办公文档。', pattern: /办公文档|电子表格|文档处理|本地文档|文档|表格|笔记|知识库|\b(?:excel|docx|xlsx|pptx|pdf|markdown|notion|obsidian|office)\b/i,
      conditions: ['系统声明', '接入要求'], sections: ['work'], officialTags: ['apps', 'computer-use'], excludeSections: ['game', 'chat', 'media'] },
  ] },
  { id: 'infra', title: '⚙️ 系统', section: 'infra', curatedSection: 'infra', purposes: [
    { id: 'model', name: '试试别的 AI 模型', example: '连接另一家模型服务，或试试电脑上的模型。', pattern: /模型|供应商|\b(?:model|provider)\b|OpenRouter|Ollama/i,
      conditions: ['本地运行', '接入要求', '系统声明'], sections: ['infra'] },
    { id: 'diagnose', name: '看看哪里出了问题', example: '遇到异常时查看日志、检查运行状态。', pattern: /诊断|监控|体检|运行状态|用量|余额|计费|token计数|diagnostic/i,
      conditions: ['系统声明', '上下文开销'], sections: ['infra'], officialTags: ['diagnostics'] },
  ] },
];

function isNonTtsMedia(item: Package, curated: CuratedSection): boolean {
  const titleAndKw = [item.id, item.name, ...(item.metadata?.keywords ?? [])].join(' ');
  const hasExplicitTtsIdentity = /\b(?:tts|gpt-?sovits|cosyvoice|edge-?tts)\b|语音合成|文字转语音|文本转语音|气泡朗读|语音播报|语音全能|语音助手|小嗓子|艾莲语音/i.test(titleAndKw)
    || (item.tools ?? []).some(t => /(?:^|_)(?:speak|tts|say_aloud)\b/i.test(t.name));
  // Cross-category chat/IM bridges (e.g. QQ ProMAX, AstrBot, Phone) must have explicit TTS identity, not just voice-message support
  if (curated === 'chat' && !hasExplicitTtsIdentity) return true;
  if (/\b(?:asr|stt|speech-recognition)\b|语音识别|转写/i.test(titleAndKw) && !hasExplicitTtsIdentity) return true;
  if (/\b(?:rvc|voice-conversion|diffsinger|singing|netease|spotify|danmaku|live-comments)\b|唱歌|变声|陪听|听歌|弹幕|直播互动/i.test(titleAndKw) && !hasExplicitTtsIdentity) return true;
  return false;
}

type Options = { platform: Platform; compatibleOnly: boolean };
export function findByPurpose(catalog: Catalog, categoryId: string, purposeId: string, options: Options) {
  const category = guide.find(entry => entry.id === categoryId);
  const purpose = category?.purposes.find(entry => entry.id === purposeId);
  if (!category || !purpose) return null;
  const allowedSections = purpose.sections ?? [category.curatedSection];
  const entries = catalog.packages.flatMap(item => {
    if (options.compatibleOnly && !compatibility(item, options.platform).allowed) return [];
    const curated = classifyPackage(item);
    const role = qqRole(item);
    const description = withoutSupportContacts(item.description);
    const keywords = (item.metadata?.keywords ?? []).join(' ');
    const toolText = (item.tools ?? []).map(tool => `${tool.name} ${tool.description}`).join(' ');
    const declared = [item.name, item.id, keywords, description, toolText].join(' ');

    if (purpose.qqRole) {
      if (!role || (purpose.qqRole === 'bridge' && role === 'QQ 专项能力')) return [];
    } else {
      if (purpose.excludeSections?.includes(curated)) return [];
      const inSection = allowedSections.includes(curated)
        || Boolean(purpose.officialTags?.some(tag => item.tags.includes(tag)));
      if (!inSection) return [];
    }

    if (purpose.excludePattern?.test(declared)) return [];
    if (purposeId === 'read-aloud' && isNonTtsMedia(item, curated)) return [];

    const match = (categoryId === 'infra' && purposeId === 'model' && item.kind === 'provider')
      ? 'provider'
      : declared.match(purpose.pattern)?.[0];
    if (!match) return [];
    return [{ item, match }];
  }).sort((a, b) => a.item.id.localeCompare(b.item.id));
  return { purpose, entries };
}

export function findByName(catalog: Catalog, query: string, options: Options) {
  const needle = query.normalize('NFKC').trim().toLowerCase();
  if (!needle) return [];
  return catalog.packages.flatMap(item => {
    if (options.compatibleOnly && !compatibility(item, options.platform).allowed) return [];
    const matches = [item.name, item.id, item.id.split('/').at(-1) ?? ''].map(value => value.normalize('NFKC').toLowerCase())
      .map(value => value === needle ? 3 : value.startsWith(needle) ? 2 : value.includes(needle) ? 1 : 0);
    const rank = Math.max(...matches);
    return rank ? [{ item, rank }] : [];
  }).sort((a, b) => b.rank - a.rank || a.item.id.localeCompare(b.item.id)).map(entry => entry.item);
}
