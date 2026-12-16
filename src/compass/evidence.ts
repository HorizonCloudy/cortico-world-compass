import type { Package } from './types.ts';

export const qqTopic = 'QQ 群与 OneBot';
export function withoutSupportContacts(text: string): string {
  return text.replace(/https?:\/\/(?:qm\.qq\.com|qun\.qq\.com|jq\.qq\.com)\/[^\s)）>]+/gi, '')
    .replace(/(?:反馈|联系|交流群|交流|讨论|支持)[：:\s]*(?:QQ\s*群|群)[：:\s]*\d{5,}/gi, '')
    .replace(/(?:QQ\s*(?:交流|反馈|讨论)?群|交流群)[：:\s]*[「“`]?\d{5,}[」”`]?/gi, '');
}

type Rule = [string, RegExp];
// The existing capability audit pairs a user's request with the declaration required
// to claim support. This is separate from catalog indexing and name resolution.
const discoveryRules: [string, RegExp, RegExp?][] = [
  ['微信群聊', /(?<!企业)微信(?:私聊和|单聊和|私聊与|私聊、)?群聊|接入微信群|wechat (?:group|group chat)s?/i, /(?<!企业)微信.{0,4}群|群聊.{0,5}(?<!企业)微信|wechat groups?/i],
  ['微信聊天接入', /(?<!企业)微信(?:私聊|群聊|(?:里|上)[^。、]{0,12}(?:聊天|私聊|收发)|.{0,8}接到桌宠)|(?:wechat|clawbridge|clawbot)_send\b|wechat.{0,32}read chats/i, /(?<!企业)微信|wechat|weixin/i],
  ['一起听歌', /music_(?:listen|now|watch)|一起听歌|同步听歌|听歌搭子|陪你听歌/i, /听(?:个|首|一首|一下|点)?歌|一起听|陪听|听搭子|陪我听|同步听/i],
  ['音乐点播', /说歌名就(?:搜|直接放歌)|查歌、点歌|点歌队列|music_queue|netease_play/i, /点歌|播歌|放歌|放音乐|播放音乐/i],
  ['待办记录', /\b(?:qqd_add|todo_(?:add|create))\b|记录待办|待办(?:清单|记录)|classify QQ group messages.{0,60}(?:into todo|to todo)/i],
  ['导出到飞书', /(?:导出|写入|同步|发送).{0,10}(?:飞书|lark)|\b(?:lark|feishu)_(?:export|sync)\b/i],
  ['跑团与桌游', /跑团|桌游|掷骰|\b(?:dnd|roll_dice)\b/i, /跑(?:个|一场)?团|掷骰|桌游/i],
  ['游戏陪伴与助手', /游戏陪伴|游戏助手|游戏陪玩|陪(?:你|我)玩游戏|game assistant/i],
  ['记忆管理', /记忆管理|记忆检索|memory_(?:search|save|read)/i],
  ['天气查询', /天气预报|查询天气|实时天气|weather_(?:forecast|now)/i, /天气|带伞|气温|会下雨|下雨吗|天气预报|\bweather\b/i],
  ['塔罗占卜', /塔罗占卜|韦特塔罗|tarot_draw/i, /塔罗|\btarot\b|(?:每日|每天|今天).{0,8}抽.{0,4}(?:一张)?牌/i],
  ['文档与表格', /文档处理|办公文档|电子表格|(?:excel|office)_(?:read|write)/i],
  ['上下文管理', /上下文压缩|上下文优化|context_(?:compact|compress)/i],
  ['运行诊断', /运行诊断|诊断工具|运行状态检查|\bdiagnostic/i],
  ['语音合成', /语音合成|文字转语音|text.to.speech|\btts\b/i, /语音合成|(?:把)?文字.{0,5}(?:念|读)出来|文字转语音|\btts\b/i],
  ['图像生成', /图像生成|生成(?:一张)?(?:图片|图像)|文生图|\b(?:image_generate|draw_image|imggen_draw)\b|text.to.image/i, /(?:画|生成|做)(?:一)?(?:张|幅|个)?(?:图|图片)|生图|绘图|图像生成/i],
  ['视频陪看', /陪看|陪(?:我|你|着)?看片|陪(?:我|你|着)?看(?:B\s*站)?视频|共同观影|bvp_watch_now/i, /陪看|陪(?:我|你|着)?看/i],
  ['网页搜索', /\b(?:web_search|browser_search|ego_search|search_web)\b|网页搜索|联网搜索|搜索引擎|web search/i, /网页搜索|搜网页|上网查|联网搜索|搜索网页|web search/i],
  ['浏览网页', /\b(?:browser_(?:open|navigate|fetch|read)|ego_(?:open|navigate|read)|web_(?:open|fetch))\b|打开网页|网页浏览|读取网页|浏览任意网页|浏览网页/i, /浏览器|浏览网页|打开网页|\bbrowser\b/i],
  ['QQ 群消息整理', /群消息整理|群消息摘要|classify QQ group messages|\bqqd_(?:add|list)\b/i, /\bqq\b.*(?:整理|分类|摘要|总结).{0,5}(?:群)?消息|\bqq\b.*(?:群)?消息.{0,5}(?:整理|分类|摘要|总结)/i],
  ['QQ 聊天历史', /\bqq_history\b|聊天历史|查找(?:旧|历史)消息|\b(?:qq\w*|onebot)_(?:read|grep)_history\b/i, /\bqq\b.*(?:聊天历史|历史消息|旧消息|旧信息|聊天记录)/i],
  ['QQ 合并转发', /合并转发|\bqq\w*_forward_by_id\b|\bqq_forward_by_id\b/i, /\bqq\b.*(?:转发消息|合并转发)/i],
  ['QQ 群聊接入', /(?:接入|连接|接任意|通过)\s*(?:QQ\s*群|QQ\s*官方机器人|OneBot\s*v?11)|连接\s*(?:NapCat|SnowLuma)|QQ\s*群(?:聊)?[^。\n]{0,20}(?:收发|接收|发送)消息|QQ group and private chats through|\b(?:qqbot|qqofficial)_send_message\b|\bonebot_call\b/i, /\bqq\b|onebot|napcat/i],
  ['语音转写', /语音转写|语音识别|(?:语音|音频|录音)(?:转换为|转换成|转成|转为|变成|转)(?:文字|文本)|把(?:群)?语音变成文字|speech[ -]to[ -]text|(?:audio|voice|speech)[_a-z]*_transcribe|transcribe[_ ](?:qq|audio)/i, /识别语音|语音[\s-]*(?:转写|识别)|(?:语音条?|音频|录音).{0,16}(?:转|变成|变为|变)[\s]*(?:成|为)?[\s]*(?:文字|文本)|(?:语音条?|录音|音频).{0,10}(?:出|生成|加)(?:个)?字幕|听写|speech[ -]to[ -]text|\basr\b/i],
  ['日程管理', /记录(?:待办|日程)|管理日程|日程(?:管理|与便签)|待办事项|calendar_(?:create|add)|todo_(?:add|create)|日历(?:提醒|同步)/i, /管理日程|记录日程|日程管理|待办事项/i],
  ['日程提醒', /日程提醒|定时提醒|周期提醒|循环提醒|重复提醒|课表导入|导入课表|timetable_import|reminder_(?:add|create)/i, /日程提醒|定时提醒|周期提醒|重复提醒|闹钟|提醒我/i],
];
export function requestedEvidence(query: string) {
  return discoveryRules.flatMap(([label, , request]) => request?.test(query) ? [label] : []);
}

export function discoveryEvidence(item: Pick<Package, 'description' | 'tools'>) {
  const description = withoutSupportContacts(item.description);
  const tools = item.tools ?? [];
  return discoveryRules.flatMap(([label, pattern]) => {
    const tool = label === '微信聊天接入'
      ? tools.find(tool => /^(?:wechat|clawbridge|clawbot)_send$/.test(tool.name))
      : label === 'QQ 群聊接入'
      ? tools.find(tool => /^(?:onebot_call|snowluma_call|(?:qqbot|qqofficial)_send_message)$/.test(tool.name))
        ?? tools.find(tool => /^(?:qq_send|qqbot_send)$/.test(tool.name)
          && tools.some(other => /^(?:qq_inbox|qq_access|qqbot_group)$/.test(other.name)))
      : tools.find(tool => pattern.test(tool.name) || pattern.test(tool.description));
    if (tool) return [{ label, excerpt: tool.name, source: '工具声明' }];
    const excerpt = description.split(/[。；;，,\n]/).filter(line =>
      !(label === 'QQ 群聊接入' && /需.{0,12}(?:安装|配合|依赖)|依赖.{0,12}(?:插件|扩展)|配合.{0,12}(?:插件|扩展)|对接.{0,12}(?:插件|扩展)/i.test(line)) &&
      !/不支持|尚未支持|(?:不能|不会|无法|仅计划)(?:接入|连接|转写|识别)|does not support|not supported/i.test(line))
      .map(line => line.match(pattern)?.[0]).find(Boolean);
    return excerpt ? [{ label, excerpt, source: '作者简介' }] : [];
  });
}

const qqPurposes = [
  { id: 'bridge', title: '群聊接入', titleEn: 'Group chat integration' },
  { id: 'voice', title: '语音转写与语音工具', titleEn: 'Transcription and voice tools' },
  { id: 'messages', title: '整理消息、查历史与读转发', titleEn: 'Message organization, history and forwards' },
  { id: 'extras', title: '表情、空间与其他 QQ 能力', titleEn: 'Stickers, Qzone and other QQ tools' },
  { id: 'unverified', title: 'QQ 相关，用途待核实', titleEn: 'QQ-related, purpose unverified' },
] as const;

export function qqPurposeGroups(packages: readonly Package[]) {
  const classified = packages.map(item => {
    const evidence = discoveryEvidence(item).map(feature => feature.label);
    const identity = item.id + ' ' + item.name;
    const tools = (item.tools ?? []).map(tool => tool.name).join(' ');
    const description = withoutSupportContacts(item.description);
    const qq = evidence.some(label => label.startsWith('QQ ')) || item.tags.includes('qq')
      || /(?:^|[-_\s])qq(?:[-_\s]|bot|$)|onebot|napcat|qzone/i.test(identity)
      || /(?:^|\s)(?:qq(?:bot|official|d)?_|onebot_|qzone_)/i.test(tools)
      || /(?:接入|对接|兼容|发送到|读写)\s*(?:QQ(?:\s*群)?|OneBot|NapCat)|(?:QQ\s*群|OneBot).{0,10}(?:收发|桥接|消息|联动)/i.test(description);
    if (!qq) return { item, groups: [] };
    const groups = [
      evidence.includes('QQ 群聊接入') ? 'bridge' : '',
      evidence.includes('语音转写') || /qq[_-]audio|语音通话|QQ.{0,5}语音|sovits_speak/i.test(tools + ' ' + description) ? 'voice' : '',
      evidence.some(label => ['QQ 群消息整理', 'QQ 聊天历史', 'QQ 合并转发'].includes(label)) ? 'messages' : '',
      /表情包|QQ\s*空间|qzone|stickers?_|qq_initiative|social_pending/i.test(tools + ' ' + description) ? 'extras' : '',
    ];
    return { item, groups: [groups.find(Boolean) ?? 'unverified'] };
  });
  return qqPurposes.map(purpose => ({ ...purpose, packages: classified.filter(row => row.groups.includes(purpose.id)).map(row => row.item) }));
}

const featureRules: Rule[] = [
  ['QQ 官方机器人接口', /QQ\s*官方机器人|QQ\s*官方(?:开放平台|机器人接口)|official QQ bot/i],
  ['OneBot 桥接', /OneBot(?:\s*v?11)?|NapCat|SnowLuma/i],
  ['扫码绑定', /扫码(?:新建并)?绑定|扫码新建/i],
  ['发送前确认', /draft.and.confirm|发送前确认|先出草稿|\b(?:qq\w*|onebot)_confirm(?:_send)?\b/i],
  ['聊天历史', /(?:read|grep)_history|历史查找|聊天历史/i],
  ['群聊四档', /群聊四档/i],
  ['指定目录读取本地资源', /本地资源限于指定目录/i],
  ['按功能首次授权', /每个功能第一次使用前都要单独征求/i],
  ['插件式功能扩展', /插件宿主 API|供功能包.{0,16}按需挂载/i],
  ['按配置禁用动作', /按配置禁用 action/i],
  ['拆解嵌套合并转发', /(?:嵌套|一层层拆).{0,18}(?:转发|展开|到底)/i],
  ['流式回复', /流式回复|(?:qqbot|qqofficial)_stream_message/i],
  ['发送后额度回执', /每次发送的回执写明还剩多少/i],
  ['群聊模式', /群聊四档|群聊模式/i],
  ['媒体发送', /send_media|发送图片、语音|语音发送/i],
  ['合并转发', /合并转发|forward_by_id/i],
  ['QQ 空间', /QQ\s*空间|\bqzone\w*/i],
  ['语音转写', /语音转写|audio_transcribe/i],
  ['语音通话', /语音通话|phone_answer/i],
  ['表情包', /表情包|sticker_(?:pick|curate|send)/i],
  ['群消息整理', /classify QQ group messages|群消息整理|\bqqd_add\b/i],
  ['群聊风格统计', /说话方式|style_scan/i],
  ['主动发起对话', /主动向好友|qq_initiative_send/i],
  ['好友申请与群邀请', /好友申请、群邀请|social_pending/i],
  ['同步听歌', /一起听歌|同步播放|共同收听|listen together/i],
  ['歌词', /歌词|(?:^|_)lyrics/i],
  ['音乐队列', /播放队列|点歌队列|music_queue|queue_song/i],
  ['本地音源', /本地音源|本地音乐|本地音频文件/i],
  ['日历同步', /日历同步|CalDAV|Google Calendar|Outlook Calendar/i],
  ['周期提醒', /周期提醒|循环提醒|重复提醒|recurring reminder/i],
  ['课表导入', /课表导入|导入课表|timetable_import/i],
  ['语音合成', /GPT.SoVITS|语音合成|text.to.speech/i],
  ['通用动作调度', /通用 (?:action|dispatcher)|\bonebot_call\b|\bsnowluma_call\b/i],
];

export function comparisonEvidence(item: Package) {
  const tools = item.tools?.map(tool => tool.name) ?? null;
  const description = withoutSupportContacts(item.description);
  const text = [description, ...(tools ?? [])].join(' ');
  const features = featureRules.flatMap(([label, regex]) => {
    const excerpt = text.match(regex)?.[0];
    return excerpt ? [{ label, excerpt }] : [];
  });
  return { features, tools };
}

export function qqRole(item: Pick<Package, 'id' | 'description' | 'tools'>): string | null {
  const identity = item.id.split('/').at(-1) ?? item.id;
  const description = withoutSupportContacts(item.description);
  const tools = item.tools?.map(tool => tool.name).join(' ') ?? '';
  const qqRelated = /\bqq|onebot|napcat|snowluma|qzone/i.test(identity + ' ' + description);
  if (!qqRelated) return null;
  if (/QQ\s*官方机器人|QQ\s*官方(?:开放平台|机器人接口)|official QQ bot/i.test(description) ||
    /qq-official|qqbot-feibi/.test(identity)) return 'QQ 官方接口';
  if (/\b(?:qqbot|qqofficial)_send_(?:message|media)\b/i.test(tools) && /扫码|绑定|gateway/i.test(description)) return 'QQ 机器人接入';
  if (/^cortico-world-(?:qq(?:2|-final(?:-beta)?|-lite|-better(?:-alont1)?|-promax(?:-kpect)?|-all)?|onebot(?:-bridge)?|snowluma)$/.test(identity) ||
    /\b(?:onebot|snowluma)_call\b/i.test(tools)) return 'OneBot／QQ 桥接';
  if (/\b(?:qq_(?:audio|forward_read|initiative|sticker)|qqd_|qzone_|phone_answer|social_pending)/i.test(tools) ||
    /qzone|qq-digest|sticker-album|qq-persona|style-miner/.test(identity) ||
    /(?:需|配合|借)(?:要先装|使用)?\s*(?:Coo\w*\s*)?(?:官方\s*)?QQ\s*(?:群聊)?插件/i.test(description)) return 'QQ 专项能力';
  return null;
}

type Comparable = { id: string; name: string; evidence: ReturnType<typeof comparisonEvidence> };

export function compareEvidence<T extends Comparable>(entries: T[]) {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const feature of entry.evidence.features) {
      counts.set(feature.label, (counts.get(feature.label) ?? 0) + 1);
    }
  }
  const covered = entries.filter(entry => entry.evidence.features.length > 0).length;
  return entries.map(entry => ({
    ...entry,
    relative: {
      cohortSize: entries.length,
      covered,
      peers: entries.map(peer => ({ id: peer.id, name: peer.name })),

      features: entry.evidence.features.map(feature => ({
        ...feature, declaredBy: counts.get(feature.label)!,
        claims: entries.flatMap(peer => {
          const claim = peer.evidence.features.find(candidate => candidate.label === feature.label);
          return claim ? [{ id: peer.id, name: peer.name, excerpt: claim.excerpt }] : [];
        }),
      })).sort((a, b) => a.declaredBy - b.declaredBy)
        .filter((feature, index, features) => covered >= 2 && feature.declaredBy < covered &&
          features.findIndex(other => other.excerpt === feature.excerpt) === index),
    },
  }));
}
