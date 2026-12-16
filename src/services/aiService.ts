import type { AiConfig, AiParsedProject, BoardItem, DocumentAiResult } from '../types/board';

export interface AiPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  hint: string;
}

export const AI_PRESETS: AiPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    hint: '国内直连稳定，适合文字版 PDF 与聊天记录解析（纯文本模型）'
  },
  {
    id: 'qwen',
    label: '通义千问 (阿里云)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-vl-max',
    hint: '支持看图！qwen-vl-max / qwen-vl-plus 可直接识别扫描版合同 PDF'
  },
  {
    id: 'doubao',
    label: '豆包 (火山方舟)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-1-5-vision-pro-32k-250115',
    hint: '选择视觉模型推理接入点可直接识别扫描件 PDF'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    hint: '支持看图，可直接识别扫描版合同 PDF'
  },
  {
    id: 'gemini',
    label: 'Gemini (OpenAI 兼容)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    hint: '支持看图且长文档能力强，非常适合读扫描版合同'
  },
  {
    id: 'custom',
    label: '自定义兼容接口',
    baseUrl: '',
    defaultModel: '',
    hint: '支持任何 OpenAI Chat Completions 格式（如中转或本地 Ollama）'
  }
];

function normalizeEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function extractJsonObject<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型返回内容中未找到合法 JSON');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as T;
}

export async function parseTextWithAi(
  config: AiConfig,
  rawText: string,
  existingBoard?: BoardItem
): Promise<AiParsedProject> {
  if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
    throw new Error('请先在左侧「设置」中填写 AI 接口地址、API Key 和模型名称');
  }

  const today = new Date().toISOString().slice(0, 10);
  const hasExisting = existingBoard && (existingBoard.title.trim() || existingBoard.nodes.some((n) => n.name.trim()));

  const systemPrompt = [
    '你是一个极简项目协调助手，负责把零散的立项说明、合同条款、邮件或微信群聊天记录整理成结构化项目信息。',
    `今天日期是 ${today}。若文本中日期未写年份，请按最近合理日期补全为 YYYY-MM-DD 格式。`,
    '请严格只输出一个 JSON 对象，不要包含额外解释文字。JSON 字段如下：',
    '{',
    '  "title": "项目或事项简短名称（可选）",',
    '  "startDate": "YYYY-MM-DD（可选，不确定留空字符串）",',
    '  "ddlDate": "YYYY-MM-DD（总截止日期，可选，不确定留空字符串）",',
    '  "needSync": true或false（如果有需要对外或对团队同步的新动态则为true）,',
    '  "syncSummary": "一句话写清要同步什么信息（可选）",',
    '  "deliverables": "交付内容说明（可选）",',
    '  "notes": "注意事项或对接人习惯（可选）",',
    '  "nodes": [',
    '    {',
    '      "name": "阶段/节点名称",',
    '      "dueDate": "YYYY-MM-DD或空字符串",',
    '      "followup": "当前跟进/等待方（如等客户法务、内部推进中）",',
    '      "done": false,',
    '      "subNodes": [{ "name": "该阶段下的细分小交付物（若无则省略或空数组）", "done": false }]',
    '    }',
    '  ]',
    '}',
    hasExisting
      ? '当前是在更新已有项目：请保留已有未受影响的节点，只根据新文本更新发生变化的节点状态、时间、跟进对象、交付物或注意事项。'
      : '当前是在新建项目：请尽量清晰拆出 2~6 个关键阶段节点。'
  ].join('\n');

  const userContent = hasExisting
    ? `已有项目信息：\n${JSON.stringify({
        title: existingBoard.title,
        startDate: existingBoard.startDate,
        ddlDate: existingBoard.ddlDate,
        deliverables: existingBoard.deliverables,
        notes: existingBoard.notes,
        nodes: existingBoard.nodes.map((n) => ({
          name: n.name,
          dueDate: n.dueDate,
          followup: n.followup,
          done: n.done
        }))
      })}\n\n新粘贴的聊天记录/文本：\n${rawText}`
    : `请解析以下立项/合同/计划文本：\n${rawText}`;

  const res = await fetch(normalizeEndpoint(config.baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`
    },
    body: JSON.stringify({
      model: config.model.trim(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ]
    })
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`接口请求失败 (${res.status})：${errBody.slice(0, 160) || res.statusText}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('模型未返回有效文本');
  }
  return extractJsonObject<AiParsedProject>(content);
}

export async function parseDocumentWithAi(
  config: AiConfig,
  payload:
    | { mode: 'text'; fileName: string; text: string }
    | { mode: 'vision'; fileName: string; images: Array<{ pageNumber: number; dataUrl: string }> },
  existingBoard?: BoardItem
): Promise<DocumentAiResult> {
  if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
    throw new Error('请先在左侧「同步与设置」中填写 AI 接口地址、API Key 和模型名称');
  }

  const today = new Date().toISOString().slice(0, 10);
  const systemPrompt = [
    '你是一位资深商业项目协调与合同梳理助手。请阅读用户提供的合同、方案或交付报告，精准提取核心条款与进度节点。',
    `今天日期是 ${today}。若合同中给出相对时间或省略年份，请尽量折算为 YYYY-MM-DD 格式；无法确定的日期留空字符串。`,
    '严格只输出一个 JSON 对象，不要包含额外解释，结构如下：',
    '{',
    '  "fileSummary": "一句话概括这份文件的核心内容（30字以内）",',
    '  "contractInfo": {',
    '    "counterparty": "合作方/甲方/乙方名称（没有则留空）",',
    '    "summary": "合作标的与核心范围概述",',
    '    "keyDates": "合同约定的关键时间节点与周期要求",',
    '    "paymentTerms": "合同金额/付款比例/开票或回款条件（无则留空）",',
    '    "deliverablesSummary": "所有交付物清单与验收标准",',
    '    "risksAndNotes": "违约责任、保密要求、易扯皮或需重点盯防的注意事项"',
    '  },',
    '  "suggestedTitle": "建议的项目简称（若原项目已有名称则可留空）",',
    '  "suggestedStartDate": "YYYY-MM-DD 或空字符串",',
    '  "suggestedDdlDate": "总截止日期 YYYY-MM-DD 或空字符串",',
    '  "suggestedDeliverables": "适合填进项目交付内容栏的精简清单",',
    '  "suggestedNotes": "适合填进项目注意事项栏的关键提醒",',
    '  "suggestedNodes": [',
    '    {',
    '      "name": "阶段节点名称（按交付先后排序）",',
    '      "dueDate": "YYYY-MM-DD 或空字符串",',
    '      "followup": "该阶段主要需对接/跟进对象（如客户确认、法务盖章、内部交付）",',
    '      "subNodes": [{ "name": "该阶段下的具体小交付物" }]',
    '    }',
    '  ]',
    '}'
  ].join('\n');

  const contextHint = existingBoard?.title?.trim()
    ? `当前项目名称：${existingBoard.title}。文件名：${payload.fileName}。`
    : `文件名：${payload.fileName}。`;

  const userContent =
    payload.mode === 'text'
      ? `${contextHint}\n\n以下是文件内容：\n${payload.text}`
      : [
          {
            type: 'text',
            text: `${contextHint}以下是该文件的 ${payload.images.length} 页扫描画面（页码：${payload.images
              .map((i) => i.pageNumber)
              .join('、')}），请识别内容并严格按 JSON 输出。`
          },
          ...payload.images.map((img) => ({
            type: 'image_url',
            image_url: { url: img.dataUrl }
          }))
        ];

  const res = await fetch(normalizeEndpoint(config.baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`
    },
    body: JSON.stringify({
      model: config.model.trim(),
      temperature: 0.15,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ]
    })
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const hint =
      payload.mode === 'vision' && (res.status === 400 || res.status === 422)
        ? '（提示：扫描件需要支持看图的视觉模型，如 qwen-vl-max / gemini-2.5-flash / gpt-4o-mini）'
        : '';
    throw new Error(`接口请求失败 (${res.status}) ${hint}：${errBody.slice(0, 140) || res.statusText}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('模型未返回有效文本');
  }

  const parsed = extractJsonObject<DocumentAiResult>(content);
  return {
    fileSummary: parsed.fileSummary || '',
    contractInfo: {
      counterparty: parsed.contractInfo?.counterparty || '',
      summary: parsed.contractInfo?.summary || '',
      keyDates: parsed.contractInfo?.keyDates || '',
      paymentTerms: parsed.contractInfo?.paymentTerms || '',
      deliverablesSummary: parsed.contractInfo?.deliverablesSummary || '',
      risksAndNotes: parsed.contractInfo?.risksAndNotes || '',
      sourceFileName: payload.fileName,
      updatedAt: new Date().toISOString()
    },
    suggestedTitle: parsed.suggestedTitle,
    suggestedStartDate: parsed.suggestedStartDate,
    suggestedDdlDate: parsed.suggestedDdlDate,
    suggestedDeliverables: parsed.suggestedDeliverables,
    suggestedNotes: parsed.suggestedNotes,
    suggestedNodes: Array.isArray(parsed.suggestedNodes) ? parsed.suggestedNodes : []
  };
}

export async function testAiConnection(config: AiConfig): Promise<string> {
  if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
    throw new Error('请先完整填写 Base URL、API Key 与模型名');
  }
  const res = await fetch(normalizeEndpoint(config.baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`
    },
    body: JSON.stringify({
      model: config.model.trim(),
      max_tokens: 16,
      messages: [{ role: 'user', content: '回复OK' }]
    })
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`连接失败 (${res.status})：${errBody.slice(0, 140) || res.statusText}`);
  }
  return '连接成功，可正常使用 AI 帮填';
}
