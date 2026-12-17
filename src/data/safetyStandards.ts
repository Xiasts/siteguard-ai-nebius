import { BoundingBox, RetrievedStandard, SafetyStandardChunk } from '../types';

export const SAFETY_STANDARDS_CORPUS: SafetyStandardChunk[] = [
  {
    id: 'std-1',
    code: 'JGJ 59-2011 3.13.3',
    standardName: '《建筑施工安全检查标准》JGJ 59-2011',
    clause: '第 3.13.3 条第 1 款（安全帽）',
    category: 'ppe',
    title: '进入施工现场必须正确佩戴安全帽',
    content:
      '进入施工现场的人员必须按规定正确佩戴安全帽，且现场使用的安全帽必须是符合国家相应标准的合格产品；系紧下颌带，不得佩戴破损或无衬垫的安全帽，严禁赤头作业。',
    rectificationGuide:
      '立即责令未戴安全帽人员暂停作业并离开危险区，现场配发合格安全帽并系紧帽带，对涉事班组进行班前安全警示教育。',
    keywords: ['安全帽', '头盔', '未戴安全帽', '下颌带', '头部防护', 'ppe', '个人防护'],
  },
  {
    id: 'std-2',
    code: '现场 PPE 管理规范',
    standardName: '《建筑施工人员个人劳动保护用品使用管理规定》及企业现场制度',
    clause: '高可视警示服饰与交叉作业穿戴要求',
    category: 'ppe',
    title: '交叉作业及机械通道区域穿戴高可视反光背心',
    content:
      '在施工现场起重吊装、钢筋运输、车辆通道及夜间作业区域，作业人员与安全巡查员应穿戴高可视荧光警示服或反光背心，确保在复杂背景与低照度环境下清晰可辨。',
    rectificationGuide:
      '为未穿反光背心人员补发荧光橙/荧光绿反光安全背心，加强进场通道查验。',
    keywords: ['反光背心', '反光衣', '荧光', '警示服', '服装', '穿戴'],
  },
  {
    id: 'std-3',
    code: 'JGJ 80-2016 3.0.5',
    standardName: '《建筑施工高处作业安全技术规范》JGJ 80-2016',
    clause: '第 3.0.5 条（安全带与防护用品使用）',
    category: 'ppe',
    title: '临边、悬空及高处作业必须正确佩戴并使用安全带',
    content:
      '高处作业人员应根据作业的实际情况，按规定正确佩戴和使用相应的安全防护用品、用具；坠落高度基准面 2m 及以上临边或悬空作业时，必须佩戴并高挂低用五点式安全带，系挂点应牢固可靠。',
    rectificationGuide:
      '立即撤离未系安全带的临边作业人员，设置独立水平生命绳或可靠锚固点，经安全员确认安全带高挂低用后方可恢复作业。',
    keywords: ['安全带', '高处作业', '高空', '悬空', '高挂低用', '坠落'],
  },
  {
    id: 'std-4',
    code: 'JGJ 80-2016 4.1.1 / 4.3.1',
    standardName: '《建筑施工高处作业安全技术规范》JGJ 80-2016',
    clause: '第 4.1.1 条（强条）与第 4.3.1 条（防护栏杆构造）',
    category: 'edge',
    title: '临边作业防护栏杆高度 1.2m 与构造标准',
    content:
      '第 4.1.1 条规定坠落高度基准面 2m 及以上进行临边作业时应在临空一侧设置防护栏杆并封闭；第 4.3.1 条规定防护栏杆由横杆、立杆及挡脚板组成，应为两道横杆，上杆距地面高度应为 1.2m，下杆应在上杆和挡脚板中间设置，立杆间距不应大于 2.0m。',
    rectificationGuide:
      '在临边缺口处立即封闭并拉设警戒线，按 1.2m 上杆、中设下杆、立杆间距 ≤ 2.0m 标准补装定型化防护栏杆。',
    keywords: ['临边', '护栏', '栏杆', '缺失', '高度', '1.2m', '防护栏杆', '楼板边缘', '间距'],
  },
  {
    id: 'std-5',
    code: 'JGJ 80-2016 4.3.1 / 4.1.1',
    standardName: '《建筑施工高处作业安全技术规范》JGJ 80-2016',
    clause: '第 4.3.1 条（挡脚板）与第 4.1.1 条（密目安全立网）',
    category: 'edge',
    title: '临边防护必须设置不低于 180mm 挡脚板与密目安全立网',
    content:
      '依据第 4.3.1 条，防护栏杆底部必须设置不低于 180mm 高的挡脚板（常涂刷黑黄警示漆）；依据第 4.1.1 条，临边防护栏杆还应采用密目式安全立网或工具式栏板封闭，防止人员脚滑及物料坠落伤人。',
    rectificationGuide:
      '沿临边栏杆底部加装不低于 180mm 高的黑黄警示挡脚板并挂满密目式安全立网，清理边缘散落工具。',
    keywords: ['挡脚板', '180mm', '安全网', '密目网', '坠物', '临边', '栏杆'],
  },
  {
    id: 'std-6',
    code: 'JGJ 80-2016 4.2.1',
    standardName: '《建筑施工高处作业安全技术规范》JGJ 80-2016',
    clause: '第 4.2.1 条（洞口防护）',
    category: 'edge',
    title: '楼板预留洞口与竖向洞口防护要求',
    content:
      '当非竖向洞口短边边长为 25mm~500mm 时应采用盖板覆盖并固定防止挪动；边长为 500mm~1500mm 时应采用承载力满足要求的盖板或钢筋网盖；边长大于 1500mm 的洞口四周必须设防护栏杆并在洞口下方张设安全平网。',
    rectificationGuide:
      '核查楼面预留洞口尺寸，补充固定式木/钢盖板或 1.2m 四周防护栏杆，张挂水平安全网并悬挂“当心坠落”警示牌。',
    keywords: ['洞口', '井口', '盖板', '安全平网', '预留洞'],
  },
  {
    id: 'std-7',
    code: 'JGJ/T 46-2024 6.2.3（原 JGJ 46-2005 7.2.3）',
    standardName: '《建筑与市政工程施工现场临时用电安全技术标准》JGJ/T 46-2024',
    clause: '第 6.2.3 条（替代原 JGJ 46-2005 强条 7.2.3，电缆敷设）',
    category: 'electric',
    title: '临时电缆应埋地或架空敷设，严禁直接沿地面明设拖地',
    content:
      '现行《JGJ/T 46-2024》（自 2025-01-01 实施，替代 JGJ 46-2005）延续严禁无保护沿地面明设原则：电缆线路应采用埋地或架空敷设，避免机械损伤和介质腐蚀；穿越通道须加设防护套管，严禁直接挂设在金属脚手架或裸露钢筋上。',
    rectificationGuide:
      '立即切断临时电源后整理拖地电缆，排查外皮有无破损漏电，采用绝缘挂钩架空敷设或穿钢管保护埋地敷设。',
    keywords: ['电缆', '电线', '拖地', '临时用电', '架空', '漏电', '缠绕', '插座', '明设'],
  },
  {
    id: 'std-8',
    code: 'JGJ/T 46-2024（原 JGJ 46-2005 8.1.1 / 8.1.3）',
    standardName: '《建筑与市政工程施工现场临时用电安全技术标准》JGJ/T 46-2024',
    clause: '三级配电、TN-S 接零保护与两级漏电保护基本原则',
    category: 'electric',
    title: '临时用电实行“三级配电、两级漏电保护”与“一机一闸一漏”',
    content:
      '施工现场配电系统必须采用 TN-S 接零保护系统，实行总配电箱、分配电箱、开关箱三级配电及两级漏电保护；每台用电设备必须有各自专用的开关箱，严格落实“一机一闸一漏一箱”。',
    rectificationGuide:
      '拆除违规串联接线，落实“一机一闸一漏一箱”，检查箱门接地跨接线及漏电保护器动作参数（额定漏电动作电流 ≤30mA，动作时间 ≤0.1s）。',
    keywords: ['配电箱', '一机一闸', '漏电保护', '三级配电', '接地', 'tn-s', '开关箱', '用电'],
  },
  {
    id: 'std-9',
    code: 'JGJ/T 46-2024（原 JGJ 46-2005 10.2.2）',
    standardName: '《建筑与市政工程施工现场临时用电安全技术标准》JGJ/T 46-2024',
    clause: '地下室、隧道及潮湿通道安全特低电压照明要求',
    category: 'electric',
    title: '地下室、隧道及潮湿场所必须使用安全特低电压照明',
    content:
      '隧道、人防工程、高温、有导电灰尘、比较潮湿或灯具离地面高度低于 2.5m 等场所的照明，电源电压不应大于 36V；潮湿和易触及带电体场所的照明电源电压不得大于 24V，现场通道照度应满足安全通行与检查需求。',
    rectificationGuide:
      '在暗光地下室及通道增设 36V/24V 安全电压移动泛光灯或固定防水灯带，确保作业面无死黑盲区，消除视觉巡检盲点。',
    keywords: ['照明', '暗光', '夜间', '地下室', '通道', '照度', '36v', '补光', '模糊'],
  },
  {
    id: 'std-10',
    code: 'JGJ 59-2011 3.2.3',
    standardName: '《建筑施工安全检查标准》JGJ 59-2011',
    clause: '第 3.2.3 条（文明施工与材料堆放）',
    category: 'scaffold',
    title: '建筑材料与构配件分类码放稳固且不得占用安全通道',
    content:
      '建筑材料、木方模板、构配件应按施工总平面图指定位置分类分规格码放整齐并采取防滑脱稳固措施；作业面散落物料应及时清理，严禁在临边 1.5m 范围内超高堆放材料或占用消防疏散通道。',
    rectificationGuide:
      '将通道及临边附近散乱木方、钢管集中清运至专用堆料区分类码放稳固，保持施工消防通道畅通无阻。',
    keywords: ['材料', '堆放', '木方', '通道', '文明施工', '杂物', '清理'],
  },
  {
    id: 'std-11',
    code: 'JGJ 130-2011 6.2 / 6.3',
    standardName: '《建筑施工扣件式钢管脚手架安全技术规范》JGJ 130-2011',
    clause: '第 6.2 / 6.3 条（脚手架立杆基础与扫地杆）',
    category: 'scaffold',
    title: '脚手架立杆基础平整夯实并设置纵横向扫地杆',
    content:
      '脚手架立杆垫板应采用长度不少于 2 跨、厚度不小于 50mm 的木垫板，不得悬空或垫砖石；脚手架必须设置纵、横向扫地杆，纵向扫地杆应采用直角扣件固定在距底座上皮不大于 200mm 处的立杆上。',
    rectificationGuide:
      '排查架体底部垫板与底座稳固性，补齐缺失的纵横向扫地杆与连墙件，作业层满铺脚手板并设置踢脚板。',
    keywords: ['脚手架', '扫地杆', '垫板', '脚手板', '连墙件', '立杆'],
  },
  {
    id: 'std-12',
    code: 'GB 50720-2011 6.3.1',
    standardName: '《建设工程施工现场消防安全技术规范》GB 50720-2011',
    clause: '第 6.3.1 / 6.3.2 条（动火作业管理）',
    category: 'fire',
    title: '焊接切割等动火作业必须审批持证并落实接火防火措施',
    content:
      '施工现场动火作业必须办理动火许可证，电焊工等特种作业人员必须持证上岗；动火点周围 10m 内不得有易燃易爆物品，高处焊割下方必须设置接火斗或防火毯并配备有效灭火器材与专人监护。',
    rectificationGuide:
      '核查动火证与焊工特种作业操作证，清理周边 10m 可燃保温材料与木模板，配置两具以上 ABC 干粉灭火器并指派看火员。',
    keywords: ['动火', '焊接', '电焊', '明火', '灭火器', '消防', '易燃', '火花', '气瓶', '手续'],
  },
  {
    id: 'std-13',
    code: 'AI-GATE-01',
    standardName: '《本平台图像质量门控与工程审慎原则》',
    clause: '质量门控规则（防 AI 幻觉）',
    category: 'ppe',
    title: '为什么暗光、强逆光或运动模糊照片应主动拒判“无法判定”',
    content:
      '在建筑工地真实视觉巡检中，夜间欠曝、逆光炫光或运动模糊会导致人员头部与防护细节丢失。若强行让视觉模型给出“安全”结论会产生致命漏报（False Negative）。本平台引入拉普拉斯清晰度方差与像素亮度统计作为前置质量门控，当清晰度不足或死黑面积过高时，强制降级输出“证据不足 · 无法判定”，提示补光重拍。',
    rectificationGuide:
      '开启现场移动照明灯具，调整拍摄角度避开正面强光，保持镜头稳定近距离复拍后再次上传巡检。',
    keywords: ['模糊', '暗光', '夜间', '无法判定', '证据不足', '清晰度', '拉普拉斯', '门控', '拒判'],
  },
  {
    id: 'std-14',
    code: 'JGJ 59-2011 隐患闭环管理',
    standardName: '《建筑施工安全检查标准》与项目班组管理制度',
    clause: '隐患闭环管理流程（定人/定时/定措施）',
    category: 'ppe',
    title: '未佩戴安全帽等违章行为的现场处置、处罚与整改闭环',
    content:
      '发现未佩戴安全帽、未系安全带、临边护栏缺失等典型违章，安全员应坚持“停工整改—教育警示—复查销项”闭环：一般个人违章现场立即纠正并对班组开展安全再交底及制度处罚；重大临边或临时用电隐患下达书面《安全隐患整改通知单》，明确整改责任人、整改时限与验收拍照销项要求。',
    rectificationGuide:
      '签发书面整改单，要求责任班组在规定期限内整改并上传复查对比照片，安全员复核合格后方准许销项复工。',
    keywords: ['处罚', '罚款', '整改', '复查', '销项', '通知单', '闭环', '处置'],
  },
  {
    id: 'std-15',
    code: 'JGJ 59-2011 3.2.3',
    standardName: '《建筑施工安全检查标准》JGJ 59-2011',
    clause: '第 3.2.3 条（文明施工与建筑垃圾清理）',
    category: 'material',
    title: '作业通道地面严禁散落建筑垃圾、废木方及尖锐杂物',
    content:
      '施工现场实行工完场清，作业面与通行通道地面散落的混凝土碎块、废旧木方、露钉模板及钢筋边角料必须及时集中清运至指定垃圾池，严禁随地堆弃造成人员绊倒、刺伤或堵塞安全逃生通道。',
    rectificationGuide:
      '立即组织班组开展“工完场清”，将通道地面散落碎石、废木方（拔除朝天钉）与钢筋头清运归堆，恢复通行面平整畅通。',
    keywords: ['建筑垃圾', '散落', '碎石', '废木方', '杂物', '绊倒', '清理', '工完场清'],
  },
  {
    id: 'std-16',
    code: 'JGJ 80-2016 5.1.1 / 5.2.1',
    standardName: '《建筑施工高处作业安全技术规范》JGJ 80-2016',
    clause: '第 5.1.1 / 5.2.1 条（攀登与悬空作业）',
    category: 'edge',
    title: '攀登梯具稳固防滑及悬空作业可靠立足与防坠措施',
    content:
      '使用直梯或人字梯攀登作业时，梯脚底部应坚实垫平且有防滑措施，直梯与地面夹角宜为 60°~70°，人字梯应设有限制开度拉撑；悬空作业人员必须站立在稳固操作平台并正确系挂安全带。',
    rectificationGuide:
      '停止使用不稳或缺少防滑限位装置的梯具，改搭稳固移动操作平台，高处悬空作业必须配备独立防坠安全绳。',
    keywords: ['攀登', '梯子', '人字梯', '直梯', '悬空作业', '操作平台'],
  },
  {
    id: 'std-17',
    code: 'JGJ 59-2011 3.1.3',
    standardName: '《建筑施工安全检查标准》JGJ 59-2011',
    clause: '第 3.1.3 条（安全警示标志与隔离警戒）',
    category: 'scaffold',
    title: '危险作业区与临边洞口必须设置醒目安全警示标志',
    content:
      '施工现场入口处、临边洞口、起重吊装区、临时用电配电房及有毒有害场所必须按规范悬挂“当心坠落”“当心触电”“必须戴安全帽”等国标安全警示标志，并视危险程度设置物理隔离警戒线。',
    rectificationGuide:
      '在隐患点及危险作业区入口补挂对应国家标准安全警示标识牌，并拉设红白警戒带隔离非作业人员。',
    keywords: ['警示标志', '警示牌', '警戒线', '隔离', '当心坠落', '当心触电'],
  },
];

const SYNONYM_GROUPS: string[][] = [
  ['安全帽', '头盔', '赤头', '未戴', '头部防护'],
  ['反光背心', '反光衣', '荧光服', '警示服'],
  ['临边', '护栏', '栏杆', '防护栏杆', '缺口'],
  ['电缆', '电线', '临时用电', '拖地', '明设', '漏电'],
  ['暗光', '夜间', '模糊', '无法判定', '证据不足', '照明', '拒判'],
  ['高处作业', '高空', '安全带', '悬空', '坠落'],
  ['动火', '焊接', '电焊', '明火', '消防'],
  ['处罚', '罚款', '整改', '通知单', '闭环', '处置'],
  ['建筑垃圾', '散落', '废木方', '碎石', '杂物', '清理', '绊倒', '文明施工'],
];

const STOPWORDS = new Set([
  '什么',
  '怎么',
  '如何',
  '为什么',
  '为何',
  '多少',
  '哪条',
  '哪些',
  '是否',
  '需要',
  '违反',
  '标准',
  '规范',
  '规定',
  '施工',
  '现场',
  '工地',
  '安全',
  '进行',
  '应该',
  '办理',
]);

function tokenizeChinese(text: string): string[] {
  const normalized = text.toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, ' ');
  const tokens = new Set<string>();

  for (const part of normalized.split(/\s+/).filter(Boolean)) {
    if (!STOPWORDS.has(part)) tokens.add(part);
    if (/[\u4e00-\u9fa5]/.test(part) && part.length >= 2) {
      for (let i = 0; i < part.length - 1; i++) {
        const bg = part.slice(i, i + 2);
        if (!STOPWORDS.has(bg)) tokens.add(bg);
      }
      if (part.length >= 3) {
        for (let i = 0; i < part.length - 2; i++) {
          const tg = part.slice(i, i + 3);
          if (!STOPWORDS.has(tg)) tokens.add(tg);
        }
      }
    }
  }

  for (const group of SYNONYM_GROUPS) {
    if (group.some((term) => text.includes(term))) {
      group.forEach((term) => tokens.add(term.toLowerCase()));
    }
  }

  return Array.from(tokens);
}

/**
 * Client-side bidirectional-synonym lexical + bigram RAG retriever
 * across curated construction safety regulations.
 */
export function retrieveRelevantStandards(query: string, topK = 3): RetrievedStandard[] {
  const qTokens = tokenizeChinese(query);
  if (qTokens.length === 0) {
    return SAFETY_STANDARDS_CORPUS.slice(0, topK).map((chunk) => ({
      chunk,
      score: 0.4,
      matchedTerms: [],
    }));
  }

  const queryLower = query.toLowerCase();

  const scored = SAFETY_STANDARDS_CORPUS.map((chunk) => {
    const titleLower = chunk.title.toLowerCase();
    const contentLower = chunk.content.toLowerCase();
    const codeLower = `${chunk.code} ${chunk.clause}`.toLowerCase();
    const kwLower = chunk.keywords.map((k) => k.toLowerCase());

    let rawScore = 0;
    const matchedTerms = new Set<string>();

    for (const kw of kwLower) {
      if (queryLower.includes(kw)) {
        rawScore += 5.0;
        matchedTerms.add(kw);
      }
    }

    for (const token of qTokens) {
      if (token.length < 2 || STOPWORDS.has(token)) continue;

      if (codeLower.includes(token)) {
        rawScore += 3.2;
        matchedTerms.add(token);
      }
      if (titleLower.includes(token)) {
        rawScore += 2.4;
        matchedTerms.add(token);
      }
      // Only match keyword directly or when token covers an expanded domain keyword
      if (kwLower.some((k) => k === token || token.includes(k))) {
        rawScore += 2.6;
        matchedTerms.add(token);
      }
      if (contentLower.includes(token)) {
        rawScore += 0.8;
      }
    }

    const normalizedScore = Math.min(0.99, Number((1 - Math.exp(-rawScore / 9)).toFixed(2)));
    return {
      chunk,
      score: normalizedScore,
      matchedTerms: Array.from(matchedTerms).slice(0, 5),
    };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .filter((item, idx) => idx === 0 || item.score >= 0.15);
}

const CHUNK_BY_ID = new Map(SAFETY_STANDARDS_CORPUS.map((c) => [c.id, c]));

const BOX_STANDARD_RULES: Array<{ pattern: RegExp; chunkId: string }> = [
  { pattern: /安全帽|赤头/, chunkId: 'std-1' },
  { pattern: /反光背心|反光衣|荧光|警示服/, chunkId: 'std-2' },
  { pattern: /安全带|高挂低用/, chunkId: 'std-3' },
  { pattern: /挡脚板|安全立网|密目网/, chunkId: 'std-5' },
  { pattern: /洞口|井口/, chunkId: 'std-6' },
  { pattern: /攀登|梯子|悬空/, chunkId: 'std-16' },
  { pattern: /临边|护栏|栏杆|缺口/, chunkId: 'std-4' },
  { pattern: /配电箱|漏电|一机一闸|三级配电/, chunkId: 'std-8' },
  { pattern: /电缆|电线|拖地|临时用电/, chunkId: 'std-7' },
  { pattern: /模糊|证据不足|门控|拒判/, chunkId: 'std-13' },
  { pattern: /照明|暗光|夜间|照度/, chunkId: 'std-9' },
  { pattern: /垃圾|散落|碎石|废木|杂物/, chunkId: 'std-15' },
  { pattern: /材料|堆放|模板|通道/, chunkId: 'std-10' },
  { pattern: /脚手架|扫地杆|脚手板|立杆/, chunkId: 'std-11' },
  { pattern: /动火|焊接|电焊|明火|灭火/, chunkId: 'std-12' },
  { pattern: /警示标志|警戒/, chunkId: 'std-17' },
];

/**
 * Deterministic standard matcher for a detected bounding box so inspection results
 * immediately cite verified clause details and concrete rectification actions.
 */
export function matchStandardForBox(box: BoundingBox): SafetyStandardChunk | null {
  if (box.category === 'quality') {
    return CHUNK_BY_ID.get('std-13') || null;
  }
  const text = `${box.label} ${box.description} ${box.standardCode || ''}`.toLowerCase();
  for (const rule of BOX_STANDARD_RULES) {
    if (rule.pattern.test(text)) {
      return CHUNK_BY_ID.get(rule.chunkId) || null;
    }
  }
  const hits = retrieveRelevantStandards(text, 1);
  if (hits[0] && hits[0].score >= 0.25) {
    return hits[0].chunk;
  }
  return null;
}
