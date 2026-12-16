import type { AiConfig, AiParsedProject, BoardItem } from '../types/board';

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
    hint: '国内直连稳定，性价比高'
  },
  {
    id: 'qwen',
    label: '通义千问 (阿里云)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    hint: '阿里云百炼 OpenAI 兼容模式'
  },
  {
    id: 'doubao',
    label: '豆包 (火山方舟)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-1-5-pro-32k-250115',
    hint: '模型名请填写你的推理接入点 ID 或模型名'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    hint: '官方 OpenAI 接口'
  },
  {
    id: 'gemini',
    label: 'Gemini (OpenAI 兼容)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    hint: 'Google AI Studio OpenAI 兼容接口'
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

function extractJsonObject(text: string): AiParsedProject {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型返回内容中未找到合法 JSON');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as AiParsedProject;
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
  return extractJsonObject(content);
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
