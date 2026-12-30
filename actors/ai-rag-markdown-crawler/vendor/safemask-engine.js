/**
 * SafeMask Pro / VaultPrompt — Pure Offline Privacy Sanitization & Lossless Restoration Engine
 * Zero external dependencies. Runs identically in Modern Browsers (file:// or https://),
 * Chrome/Edge MV3 Extensions, and Node.js 22+.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SafeMask = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder('utf-8');

  // ============================================================================
  // 1. Entity Definitions & Built-in Prompt Templates
  // ============================================================================

  const ENTITY_TYPES = [
    { id: 'CUSTOM', labelZh: '自定义词库', labelEn: 'Custom Terms', tagZh: '自定义', tagEn: 'CUSTOM', priority: 120, defaultEnabled: true, color: '#ec4899' },
    { id: 'SECRET_KEY', labelZh: '密钥/Token/连接串', labelEn: 'API Keys & Secrets', tagZh: '密钥', tagEn: 'SECRET', priority: 110, defaultEnabled: true, color: '#ef4444' },
    { id: 'ID_CN', labelZh: '身份证/SSN', labelEn: 'National ID / SSN', tagZh: '身份证', tagEn: 'ID', priority: 100, defaultEnabled: true, color: '#dc2626' },
    { id: 'CREDIT_CODE', labelZh: '统一社会信用代码', labelEn: 'Business Reg Code', tagZh: '信用代码', tagEn: 'USCC', priority: 95, defaultEnabled: true, color: '#ea580c' },
    { id: 'EMAIL', labelZh: '电子邮箱', labelEn: 'Email Address', tagZh: '邮箱', tagEn: 'EMAIL', priority: 90, defaultEnabled: true, color: '#0284c7' },
    { id: 'BANK_CARD', labelZh: '银行卡/对公账号', labelEn: 'Bank / Card Number', tagZh: '银行账号', tagEn: 'ACCOUNT', priority: 85, defaultEnabled: true, color: '#d97706' },
    { id: 'PHONE', labelZh: '手机/固话号码', labelEn: 'Phone Number', tagZh: '电话', tagEn: 'PHONE', priority: 80, defaultEnabled: true, color: '#2563eb' },
    { id: 'PLATE_IP', labelZh: '车牌号/IP地址', labelEn: 'License Plate & IP', tagZh: '网络车牌', tagEn: 'NET', priority: 75, defaultEnabled: true, color: '#0d9488' },
    { id: 'AMOUNT', labelZh: '合同/财务金额', labelEn: 'Financial Amount', tagZh: '金额', tagEn: 'AMT', priority: 70, defaultEnabled: true, color: '#16a34a' },
    { id: 'ORG', labelZh: '公司/机构/银行名', labelEn: 'Organization / Company', tagZh: '机构', tagEn: 'ORG', priority: 65, defaultEnabled: true, color: '#7c3aed' },
    { id: 'ADDRESS', labelZh: '详细通讯地址', labelEn: 'Physical Address', tagZh: '地址', tagEn: 'ADDR', priority: 60, defaultEnabled: true, color: '#4f46e5' },
    { id: 'PERSON', labelZh: '联系人/姓名', labelEn: 'Person Name', tagZh: '姓名', tagEn: 'NAME', priority: 55, defaultEnabled: true, color: '#9333ea' }
  ];

  const ENTITY_MAP = Object.fromEntries(ENTITY_TYPES.map((t) => [t.id, t]));

  const PROMPT_TEMPLATES = [
    {
      id: 'legal_contract',
      titleZh: '法务：合同风险漏洞审查',
      titleEn: 'Legal: Contract Risk Review',
      category: 'legal',
      promptZh: '请作为资深商事法务顾问，审阅以下已脱敏合同文本（文中形如 [机构_01]、[金额_01]、[姓名_01] 为脱敏占位符，请在你的分析与修改建议中原样保留这些占位符，不要自行替换或删改格式，以便我后续在本地自动还原）：\n1. 指出对己方不利的权利义务不对等条款、违约责任陷阱及付款/验收风险；\n2. 给出可直接替换的具体修订条款文本。\n\n【待审阅脱敏文本】：\n',
      promptEn: 'Act as a senior commercial legal counsel and review the following anonymized contract. Keep all placeholders like [ORG_01], [AMT_01], [NAME_01] intact in your output so I can automatically restore them locally:\n1. Identify unfavorable clauses, liability traps, and payment/acceptance risks;\n2. Provide concrete redline wording for each issue.\n\n[Anonymized Contract]:\n'
    },
    {
      id: 'year_end_review',
      titleZh: '职场：年终述职与业绩亮点提炼',
      titleEn: 'Career: Year-End Performance Summary',
      category: 'career',
      promptZh: '请作为高管沟通教练，帮我把以下已脱敏的全年工作素材与项目数据提炼为结构清晰的年终述职报告（请原样保留文中所有 [机构_xx]、[金额_xx]、[自定义_xx] 等占位符或缩放数据，不要改动代号拼写）：\n1. 按“核心业务结果 -> 关键攻坚动作 -> 方法论沉淀 -> 来年规划”组织；\n2. 强化量化对比与业务价值表达。\n\n【已脱敏工作素材】：\n',
      promptEn: 'Act as an executive communications coach and turn the following anonymized work notes into a high-impact year-end review. Preserve all placeholders such as [ORG_xx], [AMT_xx] verbatim:\n1. Structure into Key Outcomes, Critical Initiatives, Playbooks Built, and Next-Year Plan;\n2. Emphasize measurable business impact.\n\n[Anonymized Notes]:\n'
    },
    {
      id: 'finance_audit',
      titleZh: '财务：报表异动与利润结构分析',
      titleEn: 'Finance: Financial Variance Analysis',
      category: 'finance',
      promptZh: '请作为资深财务分析师（FP&A），分析以下经过本地隐私保护的财务数据（注：数据中的主体已替换为代号，金额可能经过同比例缩放，各项占比与增长率保持真实勾稽关系；请原样保留代号引用）：\n1. 分析营收成本结构、毛利率/净利率变化及异常波动项；\n2. 提出 3~5 条具体的降本增效或现金流优化建议。\n\n【脱敏财务数据】：\n',
      promptEn: 'Act as a senior FP&A analyst and analyze the following privacy-protected financial data (entities are tokenized and amounts may be proportionally scaled while preserving all ratios; keep tokens verbatim):\n1. Analyze margin shifts, cost structure, and abnormal variances;\n2. Recommend 3-5 actionable cost or cash-flow optimizations.\n\n[Sanitized Financial Data]:\n'
    },
    {
      id: 'hr_resume',
      titleZh: 'HR：候选人简历盲评与面试提纲',
      titleEn: 'HR: Blind Resume Evaluation & Interview Guide',
      category: 'hr',
      promptZh: '请作为业务招聘专家，对以下已隐去个人隐私信息的候选人简历进行客观评估（请在回复中原样保留 [姓名_01]、[机构_01] 等代号）：\n1. 提炼核心能力匹配度与潜在履历疑点；\n2. 设计 5 道基于行为面试法（STAR）的深挖追问问题。\n\n【脱敏简历内容】：\n',
      promptEn: 'Act as a technical recruiter and evaluate this anonymized resume (keep placeholders like [NAME_01], [ORG_01] verbatim):\n1. Summarize core strengths and potential resume red flags;\n2. Design 5 targeted STAR behavioral interview questions.\n\n[Anonymized Resume]:\n'
    },
    {
      id: 'dev_log_debug',
      titleZh: '研发：生产日志与配置排障审计',
      titleEn: 'DevOps: Sanitized Log & Config RCA',
      category: 'dev',
      promptZh: '请作为资深系统架构师，排查以下已脱敏生产环境日志与配置文件（其中密钥、内网 IP、数据库连接串已替换为 [密钥_xx]、[网络车牌_xx] 等占位符，请原样保留占位符给出修复配置）：\n1. 定位根因（Root Cause）与触发链路；\n2. 给出具体的修复代码或配置补丁。\n\n【脱敏日志/配置】：\n',
      promptEn: 'Act as a principal SRE/architect and diagnose the following sanitized logs and config (secrets and IPs are replaced with [SECRET_xx], [NET_xx]; preserve placeholders in patches):\n1. Identify the root cause and failure chain;\n2. Provide exact code or config fixes.\n\n[Sanitized Logs]:\n'
    }
  ];

  // ============================================================================
  // 2. CRC32 & Pure Web-Streams Binary ZIP Reader/Writer (OpenXML .docx/.xlsx)
  // ============================================================================

  const CRC32_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function runByteStream(inputBytes, transformStream) {
    const writer = transformStream.writable.getWriter();
    const reader = transformStream.readable.getReader();
    const chunks = [];
    let totalLen = 0;

    const writeTask = (async () => {
      if (inputBytes.byteLength > 0) {
        await writer.write(inputBytes);
      }
      await writer.close();
    })();

    const readTask = (async () => {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
        totalLen += value.byteLength;
      }
    })();

    await Promise.all([writeTask, readTask]);
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  function deflateRaw(bytes) {
    return runByteStream(bytes, new CompressionStream('deflate-raw'));
  }

  function inflateRaw(bytes) {
    return runByteStream(bytes, new DecompressionStream('deflate-raw'));
  }

  function concatByteArrays(arrays) {
    let total = 0;
    for (const a of arrays) total += a.byteLength;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const a of arrays) {
      out.set(a, pos);
      pos += a.byteLength;
    }
    return out;
  }

  async function unzip(inputBuffer) {
    const bytes = inputBuffer instanceof Uint8Array ? inputBuffer : new Uint8Array(inputBuffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Locate End of Central Directory (0x06054b50) from the end
    const minEocdOffset = Math.max(0, bytes.byteLength - 65557);
    let eocdOffset = -1;
    for (let i = bytes.byteLength - 22; i >= minEocdOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error('Invalid ZIP/OpenXML container: End of Central Directory not found.');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    const entries = [];
    let ptr = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (ptr + 46 > bytes.byteLength || view.getUint32(ptr, true) !== 0x02014b50) {
        throw new Error('Invalid ZIP Central Directory header at entry ' + i);
      }
      const flags = view.getUint16(ptr + 8, true);
      const method = view.getUint16(ptr + 10, true);
      const dosTime = view.getUint16(ptr + 12, true);
      const dosDate = view.getUint16(ptr + 14, true);
      const entryCrc = view.getUint32(ptr + 16, true);
      const compSize = view.getUint32(ptr + 20, true);
      const uncompSize = view.getUint32(ptr + 24, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
      const name = textDecoder.decode(nameBytes);
      ptr += 46 + nameLen + extraLen + commentLen;

      if (localHeaderOffset + 30 > bytes.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        throw new Error('Invalid ZIP Local File Header for ' + name);
      }
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compData = bytes.subarray(dataStart, dataStart + compSize);

      let data;
      const isDirectory = name.endsWith('/') && uncompSize === 0;
      if (isDirectory || compSize === 0) {
        data = new Uint8Array(0);
      } else if (method === 0) {
        data = compData.slice();
      } else if (method === 8) {
        data = await inflateRaw(compData);
      } else {
        throw new Error(`Unsupported ZIP compression method ${method} in ${name}`);
      }

      entries.push({
        name,
        data,
        isDirectory,
        dosTime,
        dosDate,
        flags,
        originalMethod: method,
        originalCrc: entryCrc,
        originalCompData: compData.slice(),
        modified: false
      });
    }
    return entries;
  }

  async function zip(entries) {
    const localChunks = [];
    const centralChunks = [];
    let currentOffset = 0;

    const now = new Date();
    const defaultDosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
    const defaultDosDate = (((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

    for (const entry of entries) {
      const nameBytes = textEncoder.encode(entry.name);
      const rawData = entry.data instanceof Uint8Array
        ? entry.data
        : (typeof entry.data === 'string' ? textEncoder.encode(entry.data) : new Uint8Array(entry.data || 0));

      const isDir = Boolean(entry.isDirectory || (entry.name.endsWith('/') && rawData.byteLength === 0));
      let method;
      let compData;
      let entryCrc;

      if (!entry.modified && entry.originalCompData && typeof entry.originalCrc === 'number' && typeof entry.originalMethod === 'number') {
        method = entry.originalMethod;
        compData = entry.originalCompData;
        entryCrc = entry.originalCrc;
      } else if (isDir || rawData.byteLength === 0) {
        method = 0;
        compData = new Uint8Array(0);
        entryCrc = 0;
      } else {
        entryCrc = crc32(rawData);
        if (entry.storeOnly) {
          method = 0;
          compData = rawData;
        } else {
          method = 8;
          compData = await deflateRaw(rawData);
        }
      }

      const dosTime = typeof entry.dosTime === 'number' ? entry.dosTime : defaultDosTime;
      const dosDate = typeof entry.dosDate === 'number' ? entry.dosDate : defaultDosDate;
      const flags = 0x0800; // Bit 11: UTF-8 filename

      const localHeader = new Uint8Array(30 + nameBytes.byteLength);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true); // version needed
      lv.setUint16(6, flags, true);
      lv.setUint16(8, method, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, entryCrc, true);
      lv.setUint32(18, compData.byteLength, true);
      lv.setUint32(22, rawData.byteLength, true);
      lv.setUint16(26, nameBytes.byteLength, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true); // version made by
      cv.setUint16(6, 20, true); // version needed
      cv.setUint16(8, flags, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, entryCrc, true);
      cv.setUint32(20, compData.byteLength, true);
      cv.setUint32(24, rawData.byteLength, true);
      cv.setUint16(28, nameBytes.byteLength, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, isDir ? 0x10 : 0, true);
      cv.setUint32(42, currentOffset, true);
      centralHeader.set(nameBytes, 46);

      localChunks.push(localHeader, compData);
      centralChunks.push(centralHeader);
      currentOffset += localHeader.byteLength + compData.byteLength;
    }

    const centralDirBytes = concatByteArrays(centralChunks);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralDirBytes.byteLength, true);
    ev.setUint32(16, currentOffset, true);
    ev.setUint16(20, 0, true);

    return concatByteArrays([...localChunks, centralDirBytes, eocd]);
  }

  // ============================================================================
  // 3. Recognition Validators & Domain Heuristics
  // ============================================================================

  const CN_PROVINCE_CODES = new Set([
    '11','12','13','14','15','21','22','23','31','32','33','34','35','36','37',
    '41','42','43','44','45','46','50','51','52','53','54','61','62','63','64',
    '65','71','81','82','83'
  ]);
  const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const ID_CHECKS = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];

  function checkCnId18(raw) {
    if (!/^\d{17}[\dXx]$/.test(raw)) return null;
    if (!CN_PROVINCE_CODES.has(raw.slice(0, 2))) return null;
    const year = Number(raw.slice(6, 10));
    const month = Number(raw.slice(10, 12));
    const day = Number(raw.slice(12, 14));
    if (year < 1900 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const dt = new Date(year, month - 1, day);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;

    let sum = 0;
    for (let i = 0; i < 17; i++) {
      sum += Number(raw[i]) * ID_WEIGHTS[i];
    }
    const expected = ID_CHECKS[sum % 11];
    return raw[17].toUpperCase() === expected ? 'high' : 'medium';
  }

  function validateLuhn(digits) {
    if (digits.length < 13 || digits.length > 19 || /^0+$/.test(digits)) return false;
    let sum = 0;
    let doubleDigit = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = digits.charCodeAt(i) - 48;
      if (d < 0 || d > 9) return false;
      if (doubleDigit) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
      doubleDigit = !doubleDigit;
    }
    return sum % 10 === 0;
  }

  const COMMON_SURNAMES = new Set(
    ('王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾萧田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤' +
     '古康施文牛洪龚安颜倪严章鲁葛伍韦申尤毕聂丛焦柳乔贺嵇邢滑裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴郁胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍卻璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公'
    ).split('')
  );
  const COMPOUND_SURNAMES = ['欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '诸葛', '尉迟', '公羊', '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶', '太叔', '申屠', '公孙', '慕容', '仲孙', '钟离', '长孙', '宇文', '司徒', '鲜于', '司空', '闾丘', '子车', '亓官', '司寇'];

  const NON_PERSON_WORDS = new Set([
    '项目经理','产品经理','客户经理','销售经理','总经理','副总经理','部门经理','财务经理','人事经理','法务经理','区域经理',
    '技术总监','财务总监','销售总监','运营总监','人力总监','市场总监','艺术总监','执行董事','法定代表','授权代表','签约代表',
    '甲方代表','乙方代表','公司法人','企业法人','全体员工','相关人员','工作人员','负责同志','各位老师','主任医师','注册会计',
    '高级工程','资深律师','主办律师','合伙律师','银行支行','有限公司','股份有限','知识产权','高新技术','人工智能','保密协议',
    '违约责任','争议解决','不可抗力','付款方式','开户银行','收款账号','统一社会','信用代码','中华人民共和国','北京','上海','广州','深圳'
  ]);

  const ORG_STOP_PREFIXES = /^(?:根据|按照|依据|委托|受托|联合|通过|关于|由|与|和|及|向|在|对|将|把|系|给|从|即|含|指|称|如|或|并|且|而|但|因|于)+/;
  const ORG_ACTION_SPLIT_RE = /^(?:[\s\S]*(?:根据|按照|依据|委托|受托|关于|以及|或者|并且|签订|签署|通知|支付|汇入|开具|属于|位于|聘请|授权|主导|交付|签约|拓展|对接|负责|承接|中标|收购|入职|就职于|供职于|任职于|协同|推进|落地|完成|协助|携手|依托|走访|拜访|调研|服务于|受聘于|隶属于|服务|合作|甲方与|乙方与|甲方和|乙方和|并由|交由|已向|付给|转给|发给))([\u4e00-\u9fa5（()）A-Za-z0-9]{6,})$/;

  function trimOrgCandidate(raw, startIndex) {
    let text = raw;
    let delta = 0;
    // Greedy split on explicit multi-char action verbs/phrases while preserving >=6-char company names (protects "华为"/"天和")
    const splitMatch = text.match(ORG_ACTION_SPLIT_RE);
    if (splitMatch && splitMatch[1]) {
      const idx = text.lastIndexOf(splitMatch[1]);
      if (idx > 0) {
        delta += idx;
        text = text.slice(idx);
      }
    }
    const prefixMatch = text.match(ORG_STOP_PREFIXES);
    if (prefixMatch && text.length - prefixMatch[0].length >= 5) {
      delta += prefixMatch[0].length;
      text = text.slice(prefixMatch[0].length);
    }
    return { value: text, start: startIndex + delta };
  }

  function isPlausibleChineseName(name) {
    if (!name || name.length < 2 || name.length > 4) return false;
    if (!/^[\u4e00-\u9fa5]+$/.test(name)) return false;
    if (NON_PERSON_WORDS.has(name)) return false;
    if (/(?:公司|有限|集团|银行|支行|分行|中心|医院|大学|学院|部门|委员会|事务所|工作室|人民币|合同|协议|条款|金额|账户|账号|地址|电话|日期)$/.test(name)) {
      return false;
    }
    if (COMPOUND_SURNAMES.some((s) => name.startsWith(s)) && name.length >= 3) return true;
    return COMMON_SURNAMES.has(name[0]);
  }

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function scaleNumericString(rawAmount, scaleFactor, minExtraDecimals = 0, defaultCurrencySymbol = '¥') {
    let subCentFallback = false;
    // Scale numbers inside an amount expression while keeping currency symbol, commas, and units
    let result = rawAmount.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (numStr) => {
      const hasComma = numStr.includes(',');
      const dotIdx = numStr.indexOf('.');
      const origDecimals = dotIdx >= 0 ? Math.min(6, Math.max(2, numStr.length - dotIdx - 1)) : 0;
      const cleanVal = Number(numStr.replace(/,/g, ''));
      if (!Number.isFinite(cleanVal) || cleanVal === 0) return numStr;
      const scaled = cleanVal * scaleFactor;
      if (Math.abs(scaled) > 0 && Math.abs(scaled) < 0.01) {
        subCentFallback = true;
        return numStr;
      }
      // If scaled value < 10 and has fractional part, keep at least 2 decimals so 10*0.05 -> 0.50 instead of rounding to 1
      const autoSmallDecimals = (Math.abs(scaled) < 10 && Math.abs(scaled - Math.round(scaled)) > 1e-9) ? 2 : 0;
      const decimals = Math.min(6, Math.max(origDecimals, minExtraDecimals, autoSmallDecimals));
      let formatted = decimals > 0 ? scaled.toFixed(decimals) : String(Math.round(scaled));
      if (decimals > origDecimals && formatted.includes('.')) {
        const trimmed = formatted.replace(/0+$/, '').replace(/\.$/, '');
        if (trimmed && Number(trimmed) >= 0.01) {
          formatted = origDecimals > 0 ? Number(trimmed).toFixed(Math.max(origDecimals, (trimmed.split('.')[1] || '').length)) : trimmed;
        }
      }
      if (hasComma) {
        const parts = formatted.split('.');
        parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        formatted = parts.join('.');
      }
      return formatted;
    });
    if (subCentFallback) return rawAmount;
    // If original was a bare unitless number (e.g. "1000" from "合同总价：1000"), prefix currency symbol so restore never hits unrelated counts
    if (/^[\d,.]+$/.test(result.trim()) && defaultCurrencySymbol) {
      result = defaultCurrencySymbol + result.trim();
    }
    return result;
  }

  // ============================================================================
  // 4. XML Lossless Cross-Run Alignment Engine (.docx & .xlsx)
  // ============================================================================

  const XML_ENTITY_LOOKUP = {
    '&lt;': '<',
    '&gt;': '>',
    '&amp;': '&',
    '&quot;': '"',
    '&apos;': "'"
  };

  function unescapeXml(xmlText) {
    return xmlText.replace(/&(?:lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (entity) => {
      if (XML_ENTITY_LOOKUP[entity]) return XML_ENTITY_LOOKUP[entity];
      if (entity.startsWith('&#x')) {
        return String.fromCodePoint(parseInt(entity.slice(3, -1), 16));
      }
      if (entity.startsWith('&#')) {
        return String.fromCodePoint(parseInt(entity.slice(2, -1), 10));
      }
      return entity;
    });
  }

  function escapeXml(plainText) {
    return plainText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /**
   * Projects replacements computed on concatenated plain text back onto discrete XML <t>/<w:t> nodes
   * without altering surrounding XML elements, styles, or unaffected runs.
   */
  function applyReplacementsToTextNodes(nodes, getReplacementsFn, tagName) {
    if (!nodes || nodes.length === 0) return { patches: [], transformedText: '' };

    // Build concatenated text and character spans per node
    let fullText = '';
    const spans = [];
    for (const node of nodes) {
      if (node.isSeparator) {
        fullText += node.text;
        continue;
      }
      const start = fullText.length;
      fullText += node.text;
      const end = fullText.length;
      spans.push({
        node,
        start,
        end,
        pieces: [{ origStart: start, origEnd: end, text: node.text }]
      });
    }

    if (!fullText.trim()) return { patches: [], transformedText: '' };
    const replacements = getReplacementsFn(fullText);
    if (!replacements || replacements.length === 0) {
      return { patches: [], transformedText: fullText };
    }

    let transformedText = '';
    let cursor = 0;
    for (const r of replacements) {
      if (r.replacement === null || r.replacement === undefined) continue;
      transformedText += fullText.slice(cursor, r.start) + r.replacement;
      cursor = r.end;
    }
    transformedText += fullText.slice(cursor);

    const modifiedSpans = new Set();

    for (const rep of replacements) {
      const rStart = rep.start;
      const rEnd = rep.end;
      if (rEnd <= rStart) continue;

      let inserted = false;
      for (const span of spans) {
        if (span.end <= rStart || span.start >= rEnd) continue;

        const nextPieces = [];
        for (const piece of span.pieces) {
          if (piece.origEnd <= rStart || piece.origStart >= rEnd) {
            nextPieces.push(piece);
            continue;
          }
          // Left remainder before [rStart, rEnd)
          if (piece.origStart < rStart) {
            const cut = rStart - piece.origStart;
            nextPieces.push({
              origStart: piece.origStart,
              origEnd: rStart,
              text: piece.text.slice(0, cut)
            });
          }
          // Insert replacement once at the first intersecting position
          if (!inserted) {
            nextPieces.push({
              origStart: rStart,
              origEnd: rStart,
              text: rep.replacement
            });
            inserted = true;
          }
          // Right remainder after [rStart, rEnd)
          if (piece.origEnd > rEnd) {
            const cutFromEnd = piece.origEnd - rEnd;
            nextPieces.push({
              origStart: rEnd,
              origEnd: piece.origEnd,
              text: piece.text.slice(piece.text.length - cutFromEnd)
            });
          }
        }
        span.pieces = nextPieces;
        modifiedSpans.add(span);
      }
    }

    const xmlPatches = [];
    for (const span of modifiedSpans) {
      const newPlain = span.pieces.map((p) => p.text).join('');
      if (newPlain === span.node.text) continue;
      let attrs = span.node.attrs || '';
      if ((/^\s|\s$/.test(newPlain)) && !/xml:space\s*=/.test(attrs)) {
        attrs += ' xml:space="preserve"';
      }
      const newTag = `<${tagName}${attrs}>${escapeXml(newPlain)}</${tagName}>`;
      xmlPatches.push({
        xmlStart: span.node.xmlStart,
        xmlEnd: span.node.xmlEnd,
        replacementXml: newTag
      });
    }
    return { patches: xmlPatches, transformedText };
  }

  function applyXmlPatches(xmlString, patches) {
    if (!patches || patches.length === 0) return { xml: xmlString, changed: false };
    patches.sort((a, b) => b.xmlStart - a.xmlStart);
    let out = xmlString;
    for (const p of patches) {
      out = out.slice(0, p.xmlStart) + p.replacementXml + out.slice(p.xmlEnd);
    }
    return { xml: out, changed: true };
  }

  /**
   * Stack-based WordprocessingML scanner: supports nested <w:txbxContent><w:p> inside outer <w:p>
   * and strictly distinguishes <w:p> / <w:t> from <w:pPr> / <w:tbl> / <w:tc> / <w:tr>.
   */
  function transformDocxXml(xmlString, getReplacementsFn, previewCollector) {
    const tokenRe = /<w:p(?=[\s/>])[^>]*>|<\/w:p>|<w:tab(?=[\s/>])[^>]*\/>|<w:br(?=[\s/>])[^>]*\/>|<w:t(?=\s|>)([^>]*)>([\s\S]*?)<\/w:t>/g;
    const pStack = [];
    const allPatches = [];

    let m;
    while ((m = tokenRe.exec(xmlString)) !== null) {
      const tok = m[0];
      if (tok.startsWith('<w:p')) {
        if (!tok.endsWith('/>')) {
          pStack.push([]);
        }
      } else if (tok === '</w:p>') {
        const nodes = pStack.pop();
        if (nodes && nodes.length > 0) {
          const { patches, transformedText } = applyReplacementsToTextNodes(nodes, getReplacementsFn, 'w:t');
          if (previewCollector && transformedText.trim()) {
            previewCollector.push(transformedText.trim());
          }
          for (const patch of patches) allPatches.push(patch);
        }
      } else if (tok.startsWith('<w:tab')) {
        if (pStack.length > 0) {
          pStack[pStack.length - 1].push({ isSeparator: true, text: '\t' });
        }
      } else if (tok.startsWith('<w:br')) {
        if (pStack.length > 0) {
          pStack[pStack.length - 1].push({ isSeparator: true, text: '\n' });
        }
      } else if (tok.startsWith('<w:t')) {
        if (pStack.length > 0) {
          pStack[pStack.length - 1].push({
            isSeparator: false,
            attrs: m[1] || '',
            text: unescapeXml(m[2] || ''),
            xmlStart: m.index,
            xmlEnd: m.index + tok.length
          });
        }
      }
    }

    return applyXmlPatches(xmlString, allPatches);
  }

  /**
   * Transforms Excel <si> (sharedStrings) or <is> (inlineStr) blocks while skipping <rPh> phonetic runs.
   */
  function transformXlsxRichBlocks(xmlString, containerTag, getReplacementsFn, previewCollector) {
    const blockRe = new RegExp(`<${containerTag}(?=[\\s>])[^>]*>([\\s\\S]*?)<\\/${containerTag}>`, 'g');
    const allPatches = [];

    let bm;
    while ((bm = blockRe.exec(xmlString)) !== null) {
      const blockXml = bm[0];
      const blockStart = bm.index;

      // Mask out <rPh>...</rPh> phonetic guide spans so their <t> isn't merged into cell value
      const rPhRanges = [];
      const rPhRe = /<rPh(?=[\s>])[^>]*>[\s\S]*?<\/rPh>/g;
      let pm;
      while ((pm = rPhRe.exec(blockXml)) !== null) {
        rPhRanges.push([pm.index, pm.index + pm[0].length]);
      }

      const nodes = [];
      const tRe = /<t(?=\s|>)([^>]*)>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRe.exec(blockXml)) !== null) {
        const relPos = tm.index;
        if (rPhRanges.some(([s, e]) => relPos >= s && relPos < e)) continue;
        nodes.push({
          isSeparator: false,
          attrs: tm[1] || '',
          text: unescapeXml(tm[2] || ''),
          xmlStart: blockStart + relPos,
          xmlEnd: blockStart + relPos + tm[0].length
        });
      }

      if (nodes.length > 0) {
        const { patches, transformedText } = applyReplacementsToTextNodes(nodes, getReplacementsFn, 't');
        if (previewCollector && transformedText.trim()) {
          previewCollector.push(transformedText.trim());
        }
        for (const p of patches) allPatches.push(p);
      }
    }

    return applyXmlPatches(xmlString, allPatches);
  }

  /**
   * Transforms Excel formula string cache cells: <c ... t="str"...><f>...</f><v>...</v></c>
   * Strictly skips self-closing empty cells like <c r="A1" t="str"/> so it never bleeds into adjacent cells.
   */
  function transformXlsxStrValueCells(xmlString, getReplacementsFn) {
    const openCellRe = /<c\b(?:[^>"']|"[^"]*"|'[^']*')*?\bt="str"(?:[^>"']|"[^"]*"|'[^']*')*?>/g;
    const allPatches = [];
    let om;
    while ((om = openCellRe.exec(xmlString)) !== null) {
      const openTag = om[0];
      if (openTag.endsWith('/>')) continue;
      const contentStart = om.index + openTag.length;
      const closeIdx = xmlString.indexOf('</c>', contentStart);
      if (closeIdx === -1) break;
      const cellBody = xmlString.slice(contentStart, closeIdx);
      openCellRe.lastIndex = closeIdx + 4;

      const vMatch = /<v(?=\s|>)([^>]*)>([\s\S]*?)<\/v>/.exec(cellBody);
      if (!vMatch) continue;
      const nodes = [{
        isSeparator: false,
        attrs: vMatch[1] || '',
        text: unescapeXml(vMatch[2] || ''),
        xmlStart: contentStart + vMatch.index,
        xmlEnd: contentStart + vMatch.index + vMatch[0].length
      }];
      const { patches } = applyReplacementsToTextNodes(nodes, getReplacementsFn, 'v');
      for (const p of patches) allPatches.push(p);
    }
    return applyXmlPatches(xmlString, allPatches);
  }

  /**
   * Transforms simple single-tag XML metadata fields (e.g. docProps/core.xml <dc:creator>, <cp:lastModifiedBy>)
   */
  function transformSimpleXmlTags(xmlString, tagNames, getReplacementsFn) {
    const tagAlternation = tagNames.map(escapeRegExp).join('|');
    const re = new RegExp(`<(${tagAlternation})(?=\\s|>)([^>]*)>([\\s\\S]*?)<\\/\\1>`, 'g');
    const allPatches = [];
    let m;
    while ((m = re.exec(xmlString)) !== null) {
      if (m[0].endsWith('/>')) continue;
      const tagName = m[1];
      const nodes = [{
        isSeparator: false,
        attrs: m[2] || '',
        text: unescapeXml(m[3] || ''),
        xmlStart: m.index,
        xmlEnd: m.index + m[0].length
      }];
      const { patches } = applyReplacementsToTextNodes(nodes, getReplacementsFn, tagName);
      for (const p of patches) allPatches.push(p);
    }
    return applyXmlPatches(xmlString, allPatches);
  }

  const SUPPORTED_DOC_EXTS = ['.docx', '.xlsx', '.txt', '.md', '.csv', '.json', '.log', '.xml', '.yml', '.yaml', '.html'];
  const LEGACY_BINARY_OFFICE_EXTS = new Set(['.doc', '.xls', '.ppt', '.pptx', '.pdf', '.rtf', '.wps', '.et']);

  function validateSupportedDocument(bytes, fileName, lang = 'zh') {
    const lower = String(fileName || '').toLowerCase();
    const dotIdx = lower.lastIndexOf('.');
    const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';
    if (LEGACY_BINARY_OFFICE_EXTS.has(ext)) {
      throw new Error(
        lang === 'en'
          ? `Unsupported binary format "${ext}". Please re-save as .docx or .xlsx first.`
          : `暂不支持旧版或二进制格式 "${ext}"，请先在 Office/WPS 中另存为 .docx 或 .xlsx。`
      );
    }
    if (!SUPPORTED_DOC_EXTS.includes(ext)) {
      throw new Error(
        lang === 'en'
          ? `Unsupported file extension "${ext || '(none)'}". Supported: ${SUPPORTED_DOC_EXTS.join(', ')}`
          : `不支持的文件扩展名 "${ext || '(无)'}"。支持格式：${SUPPORTED_DOC_EXTS.join(', ')}`
      );
    }
    if (ext !== '.docx' && ext !== '.xlsx') {
      // Guard against renamed binary files disguised with a text extension
      const checkLen = Math.min(bytes.byteLength, 512);
      for (let i = 0; i < checkLen; i++) {
        if (bytes[i] === 0x00) {
          throw new Error(
            lang === 'en'
              ? `Binary file content detected in "${fileName}". Plain-text UTF-8 expected.`
              : `在 "${fileName}" 中检测到二进制字节内容，纯文本模式仅支持 UTF-8 文本文件。`
          );
        }
      }
    }
  }

  // ============================================================================
  // 5. MaskSession — Stateful Bidirectional Sanitization & Vault Encryption
  // ============================================================================

  class MaskSession {
    constructor(options = {}) {
      this.lang = options.lang === 'en' ? 'en' : 'zh';
      this.enabledTypes = new Set(options.enabledTypes || ENTITY_TYPES.map((t) => t.id));
      this.customWords = Array.isArray(options.customWords)
        ? options.customWords.map((w) => String(w || '').trim()).filter(Boolean)
        : [];
      this.whitelistWords = new Set(
        Array.isArray(options.whitelistWords)
          ? options.whitelistWords.map((w) => String(w || '').trim()).filter(Boolean)
          : []
      );
      this.amountMode = options.amountMode === 'scale' ? 'scale' : 'token';
      const rawScale = Number(options.amountScale);
      this.amountScale = (Number.isFinite(rawScale) && rawScale >= 0.05 && rawScale <= 9.99 && Math.abs(rawScale - 1) > 0.01)
        ? rawScale
        : 0.37;

      // Bidirectional ledger
      this.originalToEntry = new Map(); // original -> { token, original, type }
      this.tokenToEntry = new Map();    // canonical token -> { token, original, type }
      this.normalizedKeyToEntry = new Map(); // normalized inner key -> entry (fuzzy bracket tolerance)
      this.counters = Object.create(null);
    }

    configure(options = {}) {
      if (options.lang) this.lang = options.lang === 'en' ? 'en' : 'zh';
      if (options.enabledTypes) this.enabledTypes = new Set(options.enabledTypes);
      if (Array.isArray(options.customWords)) {
        this.customWords = options.customWords.map((w) => String(w || '').trim()).filter(Boolean);
      }
      if (Array.isArray(options.whitelistWords)) {
        this.whitelistWords = new Set(options.whitelistWords.map((w) => String(w || '').trim()).filter(Boolean));
      }
      if (options.amountMode) this.amountMode = options.amountMode === 'scale' ? 'scale' : 'token';
      if (options.amountScale !== undefined) {
        const s = Number(options.amountScale);
        if (Number.isFinite(s) && s >= 0.05 && s <= 9.99 && Math.abs(s - 1) > 0.01) {
          this.amountScale = s;
        }
      }
      return this;
    }

    clear() {
      this.originalToEntry.clear();
      this.tokenToEntry.clear();
      this.normalizedKeyToEntry.clear();
      this.counters = Object.create(null);
    }

    _normalizeInnerToken(inner) {
      // Canonicalizes "机构_01", "机构_1", "ORG_01", "ORG_1" -> "机构_1" / "ORG_1"
      return String(inner || '')
        .trim()
        .replace(/\s+/g, '')
        .replace(/_0+(\d+)$/, '_$1')
        .toUpperCase();
    }

    _registerEntry(original, token, type) {
      const entry = { token, original, type };
      this.originalToEntry.set(original, entry);
      this.tokenToEntry.set(token, entry);
      if (token.startsWith('[') && token.endsWith(']')) {
        const inner = token.slice(1, -1);
        this.normalizedKeyToEntry.set(this._normalizeInnerToken(inner), entry);
      }
      return entry;
    }

    _getOrCreateToken(original, type) {
      const existing = this.originalToEntry.get(original);
      if (existing) return existing.token;

      if (type === 'AMOUNT' && this.amountMode === 'scale') {
        const curSym = this.lang === 'en' ? '$' : '¥';
        for (const prec of [0, 2, 4, 6]) {
          const scaled = scaleNumericString(original, this.amountScale, prec, curSym);
          if (scaled !== original && !this.tokenToEntry.has(scaled)) {
            this._registerEntry(original, scaled, type);
            return scaled;
          }
        }
      }

      const meta = ENTITY_MAP[type] || ENTITY_MAP.CUSTOM;
      const tag = this.lang === 'en' ? meta.tagEn : meta.tagZh;
      let idx = (this.counters[type] || 0) + 1;
      let candidate;
      do {
        const numStr = idx < 10 ? '0' + idx : String(idx);
        candidate = `[${tag}_${numStr}]`;
        idx++;
      } while (this.tokenToEntry.has(candidate));
      this.counters[type] = idx - 1;

      this._registerEntry(original, candidate, type);
      return candidate;
    }

    addManualMapping(originalValue, type = 'CUSTOM') {
      const clean = String(originalValue || '').trim();
      if (!clean) return null;
      if (!this.customWords.includes(clean)) {
        this.customWords.push(clean);
      }
      const token = this._getOrCreateToken(clean, ENTITY_MAP[type] ? type : 'CUSTOM');
      return this.tokenToEntry.get(token);
    }

    removeMappingByToken(token) {
      const entry = this.tokenToEntry.get(token);
      if (!entry) return false;
      this.tokenToEntry.delete(token);
      this.originalToEntry.delete(entry.original);
      if (token.startsWith('[') && token.endsWith(']')) {
        this.normalizedKeyToEntry.delete(this._normalizeInnerToken(token.slice(1, -1)));
      }
      this.customWords = this.customWords.filter((w) => w !== entry.original);
      return true;
    }

    getLedgerEntries() {
      return Array.from(this.tokenToEntry.values());
    }

    detect(text) {
      if (!text || typeof text !== 'string') return [];
      const candidates = [];

      const pushCandidate = (start, value, type, confidence = 'high') => {
        if (!value || !this.enabledTypes.has(type)) return;
        const trimmed = value.trim();
        if (!trimmed) return;
        const leadTrim = value.indexOf(trimmed);
        const realStart = start + leadTrim;
        const realEnd = realStart + trimmed.length;
        if (this.whitelistWords.has(trimmed)) return;
        // Skip already-masked placeholders like [机构_01] or [ORG_01]
        if (/^[\[【][A-Za-z\u4e00-\u9fa5]+_\d{1,4}[\]】]$/.test(trimmed)) return;
        const priority = (ENTITY_MAP[type]?.priority || 50) + (confidence === 'high' ? 2 : 0);
        candidates.push({ start: realStart, end: realEnd, value: trimmed, type, priority, confidence });
      };

      // 0. Existing session mappings + user custom words (preserve registered entity type first)
      const knownTerms = new Map();
      for (const [orig, entry] of this.originalToEntry.entries()) {
        if (orig) knownTerms.set(orig, entry.type);
      }
      for (const w of this.customWords) {
        if (w && !knownTerms.has(w)) knownTerms.set(w, 'CUSTOM');
      }
      if (knownTerms.size > 0) {
        const sortedTerms = Array.from(knownTerms.keys()).sort((a, b) => b.length - a.length);
        for (const term of sortedTerms) {
          if (term.length < 1) continue;
          const type = knownTerms.get(term);
          if (!this.enabledTypes.has(type)) continue;
          let idx = text.indexOf(term);
          while (idx !== -1) {
            pushCandidate(idx, term, type, 'high');
            idx = text.indexOf(term, idx + term.length);
          }
        }
      }

      // 1. SECRET_KEY (OpenAI, Anthropic, AWS, GitHub, Google, JWT, Private Keys, DB DSNs)
      if (this.enabledTypes.has('SECRET_KEY')) {
        const secretPatterns = [
          /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
          /\b(?:sk-ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,})\b/g,
          /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
          /\bgithub_pat_[A-Za-z0-9_]{35,}\b/g,
          /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
          /\bAIza[0-9A-Za-z_-]{35}\b/g,
          /\bxox[baprs]-[0-9A-Za-z-]{20,}\b/g,
          /\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g,
          /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s'"<>]+/gi
        ];
        for (const re of secretPatterns) {
          let m;
          while ((m = re.exec(text)) !== null) {
            pushCandidate(m.index, m[0], 'SECRET_KEY', 'high');
          }
        }
        // Generic labeled secret assignments: api_key = "...", password: "..."
        const kvSecretRe = /(?:api[_-]?key|secret[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|pwd)\s*[:=]\s*['"]?([A-Za-z0-9!@#$%^&*._+-]{8,128})['"]?/gi;
        let km;
        while ((km = kvSecretRe.exec(text)) !== null) {
          const valOffset = km[0].lastIndexOf(km[1]);
          pushCandidate(km.index + valOffset, km[1], 'SECRET_KEY', 'high');
        }
      }

      // 2. ID_CN (Chinese 18-digit Resident ID + US SSN)
      if (this.enabledTypes.has('ID_CN')) {
        const cnIdRe = /(?<!\d)([1-8]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?!\d)/g;
        let m;
        while ((m = cnIdRe.exec(text)) !== null) {
          const conf = checkCnId18(m[1]);
          if (conf) pushCandidate(m.index, m[1], 'ID_CN', conf);
        }
        const ssnRe = /(?:\bSSN\s*[:#]?\s*)(?!000|666|9\d\d)(\d{3}-(?!00)\d{2}-(?!0000)\d{4})\b|(?<!\d)(?!000|666|9\d\d)(\d{3}-(?!00)\d{2}-(?!0000)\d{4})(?!\d)/gi;
        while ((m = ssnRe.exec(text)) !== null) {
          const val = m[1] || m[2];
          const off = m[0].lastIndexOf(val);
          pushCandidate(m.index + off, val, 'ID_CN', 'high');
        }
      }

      // 3. CREDIT_CODE (18-char Unified Social Credit Code, must contain both digits & letters or follow label)
      if (this.enabledTypes.has('CREDIT_CODE')) {
        const usccRe = /(?<![0-9A-Za-z])([159Y][1239][1-8]\d{5}[0-9A-HJ-NPQRTUWXY]{10})(?![0-9A-Za-z])/g;
        let m;
        while ((m = usccRe.exec(text)) !== null) {
          if (!checkCnId18(m[1])) {
            pushCandidate(m.index, m[1], 'CREDIT_CODE', 'high');
          }
        }
        const labeledUsccRe = /(?:统一社会信用代码|信用代码|纳税人识别号|税号)\s*[：:]\s*([0-9A-Z]{15,20})/g;
        while ((m = labeledUsccRe.exec(text)) !== null) {
          const off = m[0].lastIndexOf(m[1]);
          pushCandidate(m.index + off, m[1], 'CREDIT_CODE', 'high');
        }
      }

      // 4. EMAIL
      if (this.enabledTypes.has('EMAIL')) {
        const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,12}/g;
        let m;
        while ((m = emailRe.exec(text)) !== null) {
          pushCandidate(m.index, m[0], 'EMAIL', 'high');
        }
      }

      // 5. BANK_CARD (Luhn-valid personal cards + context-labeled corporate bank accounts)
      if (this.enabledTypes.has('BANK_CARD')) {
        const cardRe = /(?<!\d)(\d{4}(?:[ -]?\d{4}){2,3}(?:[ -]?\d{1,3})?)(?!\d)/g;
        let m;
        while ((m = cardRe.exec(text)) !== null) {
          const digits = m[1].replace(/[ -]/g, '');
          if (digits.length === 18 && checkCnId18(digits)) continue;
          if (validateLuhn(digits)) {
            pushCandidate(m.index, m[1], 'BANK_CARD', 'high');
          }
        }
        const corpAcctRe = /(?:银行账号|收款账号|付款账号|开户账号|对公账号|卡号|账号|Account\s*(?:No\.?|Number)?|IBAN)\s*[：:#]?\s*([A-Z]{0,2}\d[\d -]{10,26}\d)/gi;
        while ((m = corpAcctRe.exec(text)) !== null) {
          const digits = m[1].replace(/\D/g, '');
          if (digits.length >= 12 && digits.length <= 25 && !(digits.length === 18 && checkCnId18(digits))) {
            const off = m[0].lastIndexOf(m[1]);
            pushCandidate(m.index + off, m[1], 'BANK_CARD', 'high');
          }
        }
      }

      // 6. PHONE (CN mobile, CN landline, International phone)
      if (this.enabledTypes.has('PHONE')) {
        const cnMobileRe = /(?<!\d)(?:\+?86[-\s]?)?(1[3-9]\d(?:[-\s]?\d{4}){2})(?!\d)/g;
        let m;
        while ((m = cnMobileRe.exec(text)) !== null) {
          pushCandidate(m.index, m[0], 'PHONE', 'high');
        }
        const landlineRe = /(?<!\d)(0\d{2,3}-\d{7,8})(?!\d)|(?<!\d)(400-\d{3}-\d{4})(?!\d)/g;
        while ((m = landlineRe.exec(text)) !== null) {
          pushCandidate(m.index, m[0], 'PHONE', 'high');
        }
        const usPhoneRe = /(?<!\d)(\+1[-\s.]?)?\(\d{3}\)[-\s.]?\d{3}[-\s.]?\d{4}(?!\d)|(?<!\d)\+\d{1,3}[-\s.]\d{2,4}[-\s.]\d{3,4}[-\s.]\d{3,4}(?!\d)/g;
        while ((m = usPhoneRe.exec(text)) !== null) {
          pushCandidate(m.index, m[0], 'PHONE', 'high');
        }
      }

      // 7. PLATE_IP (CN License Plates incl. 8-char EV + IPv4)
      if (this.enabledTypes.has('PLATE_IP')) {
        const plateRe = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-HJ-NP-Z][·•\-]?[A-HJ-NP-Z0-9]{4,5}[A-HJ-NP-Z0-9挂学警港澳]/g;
        let m;
        while ((m = plateRe.exec(text)) !== null) {
          pushCandidate(m.index, m[0], 'PLATE_IP', 'high');
        }
        const ipv4Re = /(?<!\d)(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?::\d{2,5})?(?!\d)/g;
        while ((m = ipv4Re.exec(text)) !== null) {
          // Ignore obvious software semantic versions like 1.0.0.0 when preceded by v/V
          const prevChar = m.index > 0 ? text[m.index - 1] : '';
          if (prevChar === 'v' || prevChar === 'V') continue;
          pushCandidate(m.index, m[0], 'PLATE_IP', 'high');
        }
      }

      // 8. AMOUNT (Currency symbols, Chinese units, and Chinese uppercase RMB amounts)
      if (this.enabledTypes.has('AMOUNT')) {
        const amountPatterns = [
          /(?:人民币|RMB|CNY|USD|HKD|EUR|GBP)\s*[¥￥$€£]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\d)(?:\s*(?:万|亿|千|百)?(?:元|美元|港元|欧元|英镑)?(?:整|正)?)?/gi,
          /[¥￥$€£]\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\d)(?:\s*(?:万|亿|千|百)?(?:元|美元|港元|欧元|英镑)?(?:整|正)?)?/g,
          /(?<!\d)\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)\s*(?:万元|亿元|元人民币|元整|元正|元|美元|港元|欧元)/g,
          /(?<!\d)\d+(?:\.\d+)?(?!\d)\s*(?:万元整|万元正|亿元整|万元|亿元|元整|元正|元人民币)/g,
          /(?:人民币)?[零壹贰叁肆伍陆柒捌玖拾佰仟万亿]{2,24}(?:元|圆)(?:[零壹贰叁肆伍陆柒捌玖拾角分]{1,6}|整|正)/g
        ];
        for (const re of amountPatterns) {
          let m;
          while ((m = re.exec(text)) !== null) {
            pushCandidate(m.index, m[0], 'AMOUNT', 'high');
          }
        }
        const labeledAmtRe = /(?:合同总价|总金额|合同金额|采购金额|付款金额|结算金额|标的额|年薪|月薪|税前薪资|营收|净利润|预算)\s*[：:为]?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\d)\s*(?:万|亿)?元?)/g;
        let lm;
        while ((lm = labeledAmtRe.exec(text)) !== null) {
          if (/\d/.test(lm[1])) {
            const off = lm[0].lastIndexOf(lm[1]);
            pushCandidate(lm.index + off, lm[1], 'AMOUNT', 'high');
          }
        }
      }

      // 9. ORG (Chinese & English Organizations, Companies, Banks, Law Firms)
      if (this.enabledTypes.has('ORG')) {
        // 9a. Context-anchored parties
        const partyRe = /(?:甲方|乙方|丙方|丁方|委托方|受托方|出租方|承租方|采购方|供应方|发包人|承包人|开户银行|开户行|收款单位|付款单位|公司名称|企业名称|单位名称|客户名称)\s*(?:（[^）]{1,8}）|\([^)]{1,8}\))?\s*[：:]\s*([^\s，。；、,.;:\n\r【】\[\]]{4,40})/g;
        let m;
        while ((m = partyRe.exec(text)) !== null) {
          let val = m[1].replace(/[（(](?:以下简称|下称|盖章|签章)[\s\S]*$/, '');
          if (val.length >= 4 && !/^(?:先生|女士|待定|无|详见)/.test(val)) {
            const off = m[0].indexOf(val);
            pushCandidate(m.index + off, val, 'ORG', 'high');
          }
        }

        // 9b. Structural Chinese organization suffixes (non-greedy stem prevents merging two adjacent companies like "A有限公司及B有限公司")
        const cnOrgRe = /[\u4e00-\u9fa5]{2,22}?(?:(?:（[\u4e00-\u9fa5]{2,8}）|\([\u4e00-\u9fa5]{2,8}\))[\u4e00-\u9fa5]{0,10}?)?(?:银行(?:股份有限公司)?[\u4e00-\u9fa5]{2,12}(?:支行|分行|营业部)|(?:股份有限公司|有限责任公司|有限公司|集团有限公司)(?:[\u4e00-\u9fa5]{2,10}(?:分公司|支行|分行|营业部))?|合伙企业(?:（有限合伙）|\(有限合伙\))?|律师事务所|会计师事务所|税务师事务所|知识产权代理有限公司)/g;
        while ((m = cnOrgRe.exec(text)) !== null) {
          const cleaned = trimOrgCandidate(m[0], m.index);
          if (cleaned.value.length >= 5) {
            pushCandidate(cleaned.start, cleaned.value, 'ORG', 'high');
          }
        }

        // 9c. English company names
        const enOrgRe = /\b(?:[A-Z][A-Za-z0-9&.-]*\s+){1,5}(?:Inc\.?|LLC|Ltd\.?|Corp\.?|Corporation|GmbH|PLC|Holdings|Technologies|Partners|LLP)\b/g;
        while ((m = enOrgRe.exec(text)) !== null) {
          pushCandidate(m.index, m[0], 'ORG', 'high');
        }
      }

      // 10. ADDRESS (Chinese street/building addresses + context-anchored addresses)
      if (this.enabledTypes.has('ADDRESS')) {
        const labeledAddrRe = /(?:联系地址|通讯地址|注册地址|办公地址|收货地址|项目地址|住址|住所地|Address)\s*[：:]\s*([^\n\r，。；;]{6,60})/gi;
        let m;
        while ((m = labeledAddrRe.exec(text)) !== null) {
          const off = m[0].lastIndexOf(m[1]);
          pushCandidate(m.index + off, m[1], 'ADDRESS', 'high');
        }
        const cnAddrRe = /(?:[\u4e00-\u9fa5]{2,5}(?:省|自治区|特别行政区))?[\u4e00-\u9fa5]{2,6}市[\u4e00-\u9fa5]{1,6}(?:区|县|市)[\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:路|街|大道|道|胡同|弄|巷)\d{1,5}号[\u4e00-\u9fa5A-Za-z0-9\-单元栋座层室大厦广场园区中心]{0,22}/g;
        while ((m = cnAddrRe.exec(text)) !== null) {
          const clean = trimOrgCandidate(m[0], m.index);
          pushCandidate(clean.start, clean.value, 'ADDRESS', 'high');
        }
      }

      // 11. PERSON (Context-anchored names + Honorific-anchored Chinese names)
      if (this.enabledTypes.has('PERSON')) {
        const labeledPersonRe = /(?:法定代表人|法人代表|联系人|授权代表|签约代表|经办人|项目负责人|收款人|付款人|户名|员工姓名|候选人|汇报人|述职人|申请人|审批人|审核人|编制人|签发人|紧急联系人|姓名|董事长|总经理|副总经理|财务总监|技术总监|运营总监|市场总监|销售总监|人力总监|项目经理|产品经理|客户经理|商务经理|财务经理|人事经理|法务经理)\s*[：:]\s*([\u4e00-\u9fa5]{2,4}|[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})/g;
        let m;
        while ((m = labeledPersonRe.exec(text)) !== null) {
          const rawCapture = m[1].trim();
          const name = rawCapture.replace(/(?:先生|女士|同志|老师|律师|博士|经理|总监)$/, '') || rawCapture;
          if (/^[\u4e00-\u9fa5]+$/.test(name)) {
            if (!isPlausibleChineseName(name)) continue;
          }
          const off = m[0].lastIndexOf(rawCapture);
          pushCandidate(m.index + off, name, 'PERSON', 'high');
        }

        const titledPersonRe = /([\u4e00-\u9fa5]{2,4})(?:先生|女士|律师|博士|教授|会计师|总经理|总监|经理|工程师)/g;
        while ((m = titledPersonRe.exec(text)) !== null) {
          let name = m[1];
          let start = m.index;
          while (name.length > 2 && !COMPOUND_SURNAMES.some((s) => name.startsWith(s))) {
            if (/^[与和由向找请致给同系为人电询见]/.test(name) || !COMMON_SURNAMES.has(name[0])) {
              name = name.slice(1);
              start += 1;
            } else {
              break;
            }
          }
          if (isPlausibleChineseName(name)) {
            pushCandidate(start, name, 'PERSON', 'medium');
          }
        }

        const enLabeledPersonRe = /\b(?:Contact|Representative|Signatory|Candidate|Employee|Attention|Attn|CFO|CTO|CEO|Director|Manager)\s*[:]\s*([A-Z][a-z]{1,18}(?:\s+[A-Z][a-z]{1,18}){1,2})\b/g;
        while ((m = enLabeledPersonRe.exec(text)) !== null) {
          const off = m[0].lastIndexOf(m[1]);
          pushCandidate(m.index + off, m[1], 'PERSON', 'high');
        }
      }

      // Overlap resolution: sort by higher priority & longer span first, then keep in start order
      candidates.sort((a, b) => {
        const lenA = a.end - a.start;
        const lenB = b.end - b.start;
        // Strongly prefer spans that strictly contain the other
        if (a.start <= b.start && a.end >= b.end && lenA !== lenB) return -1;
        if (b.start <= a.start && b.end >= a.end && lenA !== lenB) return 1;
        if (b.priority !== a.priority) return b.priority - a.priority;
        if (lenB !== lenA) return lenB - lenA;
        return a.start - b.start;
      });

      const accepted = [];
      for (const cand of candidates) {
        let overlaps = false;
        for (const acc of accepted) {
          if (cand.start < acc.end && cand.end > acc.start) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) accepted.push(cand);
      }

      accepted.sort((a, b) => a.start - b.start);
      return accepted;
    }

    computeMaskReplacements(text) {
      const detections = this.detect(text);
      return detections.map((d) => {
        const token = this._getOrCreateToken(d.value, d.type);
        return {
          start: d.start,
          end: d.end,
          original: d.value,
          replacement: token,
          type: d.type
        };
      });
    }

    computeRestoreReplacements(maskedText) {
      if (!maskedText) return [];
      const hits = [];

      // 1. Exact matches for all tokens in ledger (with numeric boundary guard for unbracketed scaled amounts)
      if (this.tokenToEntry.size > 0) {
        const exactTokens = Array.from(this.tokenToEntry.keys()).sort((a, b) => b.length - a.length);
        for (const tok of exactTokens) {
          if (!tok) continue;
          const isBracketed = tok.startsWith('[') && tok.endsWith(']');
          const startsWithDigit = /^\d/.test(tok);
          const endsWithDigit = /\d$/.test(tok);
          let idx = maskedText.indexOf(tok);
          while (idx !== -1) {
            let boundaryOk = true;
            if (!isBracketed) {
              const prevCh = idx > 0 ? maskedText[idx - 1] : '';
              const prevPrevCh = idx > 1 ? maskedText[idx - 2] : '';
              const nextCh = idx + tok.length < maskedText.length ? maskedText[idx + tok.length] : '';
              const nextNextCh = idx + tok.length + 1 < maskedText.length ? maskedText[idx + tok.length + 1] : '';
              if (startsWithDigit && (/[0-9]/.test(prevCh) || ((prevCh === '.' || prevCh === ',') && /[0-9]/.test(prevPrevCh)))) boundaryOk = false;
              if (endsWithDigit && (/[0-9]/.test(nextCh) || (nextCh === '.' && /[0-9]/.test(nextNextCh)))) boundaryOk = false;
            }
            if (boundaryOk) {
              const entry = this.tokenToEntry.get(tok);
              hits.push({
                start: idx,
                end: idx + tok.length,
                token: tok,
                replacement: entry.original,
                matched: true
              });
            }
            idx = maskedText.indexOf(tok, idx + (boundaryOk ? tok.length : 1));
          }
        }
      }

      // 2. Tolerant bracket matches for LLM output variations: 【机构_01】, [ 机构_01 ], [机构_1]
      const fuzzyBracketRe = /[\[【]\s*([A-Za-z\u4e00-\u9fa5]{1,12}_\d{1,4})\s*[\]】]/g;
      let fm;
      while ((fm = fuzzyBracketRe.exec(maskedText)) !== null) {
        const norm = this._normalizeInnerToken(fm[1]);
        const entry = this.normalizedKeyToEntry.get(norm);
        if (entry) {
          hits.push({
            start: fm.index,
            end: fm.index + fm[0].length,
            token: fm[0],
            replacement: entry.original,
            matched: true
          });
        } else {
          hits.push({
            start: fm.index,
            end: fm.index + fm[0].length,
            token: fm[0],
            replacement: null,
            matched: false
          });
        }
      }

      // Deduplicate overlaps preferring longer exact matches
      hits.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
      const accepted = [];
      for (const h of hits) {
        if (!accepted.some((a) => h.start < a.end && h.end > a.start)) {
          accepted.push(h);
        }
      }
      accepted.sort((a, b) => a.start - b.start);
      return accepted;
    }

    maskText(text) {
      if (typeof text !== 'string' || text.length === 0) {
        return { maskedText: text || '', hits: [], stats: {}, totalHits: 0 };
      }
      const reps = this.computeMaskReplacements(text);
      const stats = Object.create(null);
      const hits = [];
      let out = '';
      let cursor = 0;

      for (const r of reps) {
        out += text.slice(cursor, r.start) + r.replacement;
        cursor = r.end;
        stats[r.type] = (stats[r.type] || 0) + 1;
        hits.push({
          start: r.start,
          end: r.end,
          original: r.original,
          token: r.replacement,
          type: r.type
        });
      }
      out += text.slice(cursor);

      return {
        maskedText: out,
        hits,
        stats,
        totalHits: hits.length
      };
    }

    restoreText(maskedText) {
      if (typeof maskedText !== 'string' || maskedText.length === 0) {
        return { restoredText: maskedText || '', restoredCount: 0, unmappedTokens: [] };
      }
      const reps = this.computeRestoreReplacements(maskedText);
      const unmappedSet = new Set();
      let restoredCount = 0;
      let out = '';
      let cursor = 0;

      for (const r of reps) {
        if (!r.matched) {
          unmappedSet.add(r.token);
          continue;
        }
        out += maskedText.slice(cursor, r.start) + r.replacement;
        cursor = r.end;
        restoredCount++;
      }
      out += maskedText.slice(cursor);

      return {
        restoredText: out,
        restoredCount,
        unmappedTokens: Array.from(unmappedSet)
      };
    }

    // ==========================================================================
    // 6. Document Processing (.docx, .xlsx, and text-based formats)
    // ==========================================================================

    async maskDocument(inputBytes, fileName = 'document.txt') {
      const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
      validateSupportedDocument(bytes, fileName, this.lang);
      const lower = String(fileName).toLowerCase();
      const dotIdx = fileName.lastIndexOf('.');
      const baseName = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
      const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
      const suffix = this.lang === 'en' ? '.masked' : '_已脱敏';
      const maskedFileName = `${baseName}${suffix}${ext}`;

      const stats = Object.create(null);
      let totalHits = 0;
      const previewLines = [];

      const recordMaskFn = (plainSegment) => {
        const reps = this.computeMaskReplacements(plainSegment);
        for (const r of reps) {
          stats[r.type] = (stats[r.type] || 0) + 1;
          totalHits++;
        }
        return reps;
      };

      if (lower.endsWith('.docx')) {
        const entries = await unzip(bytes);
        const targetXmlRe = /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i;
        for (const entry of entries) {
          if (targetXmlRe.test(entry.name) && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const collector = entry.name === 'word/document.xml' ? previewLines : null;
            const res = transformDocxXml(xml, recordMaskFn, collector);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (entry.name === 'docProps/core.xml' && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformSimpleXmlTags(xml, ['dc:creator', 'cp:lastModifiedBy', 'dc:title', 'dc:subject', 'dc:description'], recordMaskFn);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          }
        }
        const outputBytes = await zip(entries);
        return {
          outputBytes,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          maskedFileName,
          totalHits,
          stats,
          previewText: previewLines.slice(0, 30).join('\n')
        };
      }

      if (lower.endsWith('.xlsx')) {
        const entries = await unzip(bytes);
        for (const entry of entries) {
          if (entry.name === 'xl/sharedStrings.xml' && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformXlsxRichBlocks(xml, 'si', recordMaskFn, previewLines);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name) && entry.data.byteLength > 0) {
            let xml = textDecoder.decode(entry.data);
            const r1 = transformXlsxRichBlocks(xml, 'is', recordMaskFn, previewLines);
            xml = r1.xml;
            const r2 = transformXlsxStrValueCells(xml, recordMaskFn);
            xml = r2.xml;
            if (r1.changed || r2.changed) {
              entry.data = textEncoder.encode(xml);
              entry.modified = true;
            }
          } else if (/^xl\/comments\d*\.xml$/i.test(entry.name) && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformXlsxRichBlocks(xml, 'text', recordMaskFn, null);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (/^xl\/threadedComments\/threadedComment\d*\.xml$/i.test(entry.name) && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformSimpleXmlTags(xml, ['text'], recordMaskFn);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (entry.name === 'docProps/core.xml' && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformSimpleXmlTags(xml, ['dc:creator', 'cp:lastModifiedBy', 'dc:title', 'dc:subject'], recordMaskFn);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          }
        }
        const outputBytes = await zip(entries);
        return {
          outputBytes,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          maskedFileName,
          totalHits,
          stats,
          previewText: previewLines.slice(0, 40).join(' | ')
        };
      }

      // Plain-text family (.txt, .md, .csv, .json, .log, .xml, .yml, .html, etc.)
      const text = textDecoder.decode(bytes);
      const masked = this.maskText(text);
      return {
        outputBytes: textEncoder.encode(masked.maskedText),
        mimeType: 'text/plain;charset=utf-8',
        maskedFileName,
        totalHits: masked.totalHits,
        stats: masked.stats,
        previewText: masked.maskedText.slice(0, 2000)
      };
    }

    async restoreDocument(inputBytes, fileName = 'document.masked.txt') {
      const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
      validateSupportedDocument(bytes, fileName, this.lang);
      const lower = String(fileName).toLowerCase();
      const cleanedBase = fileName.replace(/(?:_已脱敏|\.masked)(?=\.[^.]+$|$)/i, '');
      const dotIdx = cleanedBase.lastIndexOf('.');
      const baseName = dotIdx > 0 ? cleanedBase.slice(0, dotIdx) : cleanedBase;
      const ext = dotIdx > 0 ? cleanedBase.slice(dotIdx) : '';
      const suffix = this.lang === 'en' ? '.restored' : '_已还原';
      const restoredFileName = `${baseName}${suffix}${ext}`;

      let restoredCount = 0;
      const recordRestoreFn = (plainSegment) => {
        const reps = this.computeRestoreReplacements(plainSegment).filter((r) => r.matched);
        restoredCount += reps.length;
        return reps;
      };

      if (lower.endsWith('.docx')) {
        const entries = await unzip(bytes);
        const targetXmlRe = /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i;
        for (const entry of entries) {
          if (targetXmlRe.test(entry.name) && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformDocxXml(xml, recordRestoreFn, null);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (entry.name === 'docProps/core.xml' && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformSimpleXmlTags(xml, ['dc:creator', 'cp:lastModifiedBy', 'dc:title', 'dc:subject', 'dc:description'], recordRestoreFn);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          }
        }
        return {
          outputBytes: await zip(entries),
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          restoredFileName,
          restoredCount
        };
      }

      if (lower.endsWith('.xlsx')) {
        const entries = await unzip(bytes);
        for (const entry of entries) {
          if (entry.name === 'xl/sharedStrings.xml' && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformXlsxRichBlocks(xml, 'si', recordRestoreFn, null);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name) && entry.data.byteLength > 0) {
            let xml = textDecoder.decode(entry.data);
            const r1 = transformXlsxRichBlocks(xml, 'is', recordRestoreFn, null);
            xml = r1.xml;
            const r2 = transformXlsxStrValueCells(xml, recordRestoreFn);
            xml = r2.xml;
            if (r1.changed || r2.changed) {
              entry.data = textEncoder.encode(xml);
              entry.modified = true;
            }
          } else if (/^xl\/comments\d*\.xml$/i.test(entry.name) && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformXlsxRichBlocks(xml, 'text', recordRestoreFn, null);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (/^xl\/threadedComments\/threadedComment\d*\.xml$/i.test(entry.name) && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformSimpleXmlTags(xml, ['text'], recordRestoreFn);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          } else if (entry.name === 'docProps/core.xml' && entry.data.byteLength > 0) {
            const xml = textDecoder.decode(entry.data);
            const res = transformSimpleXmlTags(xml, ['dc:creator', 'cp:lastModifiedBy', 'dc:title', 'dc:subject'], recordRestoreFn);
            if (res.changed) {
              entry.data = textEncoder.encode(res.xml);
              entry.modified = true;
            }
          }
        }
        return {
          outputBytes: await zip(entries),
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          restoredFileName,
          restoredCount
        };
      }

      const text = textDecoder.decode(bytes);
      const res = this.restoreText(text);
      return {
        outputBytes: textEncoder.encode(res.restoredText),
        mimeType: 'text/plain;charset=utf-8',
        restoredFileName,
        restoredCount: res.restoredCount
      };
    }

    // ==========================================================================
    // 7. Ledger Serialization & AES-256-GCM Encrypted Vault (.smvault)
    // ==========================================================================

    exportLedger() {
      return {
        version: 1,
        product: 'SafeMask-Pro',
        lang: this.lang,
        amountMode: this.amountMode,
        amountScale: this.amountScale,
        createdAt: new Date().toISOString(),
        entries: this.getLedgerEntries()
      };
    }

    importLedger(ledgerObj, merge = false) {
      if (!ledgerObj || typeof ledgerObj !== 'object' || !Array.isArray(ledgerObj.entries)) {
        throw new Error('Invalid SafeMask ledger format.');
      }
      if (!merge) {
        this.clear();
        if (ledgerObj.amountMode === 'scale' || ledgerObj.amountMode === 'token') {
          this.amountMode = ledgerObj.amountMode;
        }
        const s = Number(ledgerObj.amountScale);
        if (Number.isFinite(s) && s >= 0.05 && s <= 9.99 && Math.abs(s - 1) > 0.01) {
          this.amountScale = s;
        }
      }
      if (ledgerObj.lang === 'en' || ledgerObj.lang === 'zh') {
        this.lang = ledgerObj.lang;
      }
      for (const item of ledgerObj.entries) {
        if (!item || typeof item.token !== 'string' || typeof item.original !== 'string') continue;
        const type = ENTITY_MAP[item.type] ? item.type : 'CUSTOM';
        this._registerEntry(item.original, item.token, type);
        const numMatch = item.token.match(/_(\d+)[\]】]$/);
        if (numMatch) {
          const n = parseInt(numMatch[1], 10);
          if (n > (this.counters[type] || 0)) {
            this.counters[type] = n;
          }
        }
      }
      return this.tokenToEntry.size;
    }

    async exportEncryptedLedger(password) {
      const pwd = String(password || '');
      if (pwd.length < 4) {
        throw new Error('Password must be at least 4 characters.');
      }
      const subtle = globalThis.crypto?.subtle;
      if (!subtle) {
        throw new Error('Web Crypto API unavailable in current runtime.');
      }

      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const baseKey = await subtle.importKey('raw', textEncoder.encode(pwd), 'PBKDF2', false, ['deriveKey']);
      const aesKey = await subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
      );

      const plaintext = textEncoder.encode(JSON.stringify(this.exportLedger()));
      const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
      const cipherBytes = new Uint8Array(cipherBuf);

      // Binary envelope: "SMV1" (4B) + salt (16B) + iv (12B) + ciphertext
      const packet = new Uint8Array(4 + 16 + 12 + cipherBytes.byteLength);
      packet.set(textEncoder.encode('SMV1'), 0);
      packet.set(salt, 4);
      packet.set(iv, 20);
      packet.set(cipherBytes, 32);

      return bytesToBase64(packet);
    }

    async importEncryptedLedger(encryptedBase64, password, merge = false) {
      const pwd = String(password || '');
      const subtle = globalThis.crypto?.subtle;
      if (!subtle) {
        throw new Error('Web Crypto API unavailable in current runtime.');
      }

      const packet = base64ToBytes(String(encryptedBase64 || '').trim());
      if (packet.byteLength < 48 || textDecoder.decode(packet.subarray(0, 4)) !== 'SMV1') {
        throw new Error('Invalid .smvault encrypted file header.');
      }
      const salt = packet.subarray(4, 20);
      const iv = packet.subarray(20, 32);
      const cipherBytes = packet.subarray(32);

      const baseKey = await subtle.importKey('raw', textEncoder.encode(pwd), 'PBKDF2', false, ['deriveKey']);
      const aesKey = await subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );

      let plainBuf;
      try {
        plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipherBytes);
      } catch (_err) {
        throw new Error('Decryption failed: wrong password or corrupted vault file.');
      }
      const json = JSON.parse(textDecoder.decode(new Uint8Array(plainBuf)));
      return this.importLedger(json, merge);
    }
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const clean = b64.replace(/\s+/g, '');
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(clean, 'base64'));
    }
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  return {
    VERSION: '1.0.0',
    ENTITY_TYPES,
    ENTITY_MAP,
    PROMPT_TEMPLATES,
    SUPPORTED_DOC_EXTS,
    MaskSession,
    Zip: { unzip, zip, crc32 },
    Utils: { unescapeXml, escapeXml, validateLuhn, checkCnId18, scaleNumericString, bytesToBase64, base64ToBytes }
  };
});
