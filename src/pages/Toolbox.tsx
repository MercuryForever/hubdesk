import {
  ArrowLeftRight,
  Binary,
  Braces,
  CaseSensitive,
  Check,
  Clock,
  Copy,
  Dices,
  Hash,
  KeyRound,
  Link2,
  RefreshCw,
  Regex,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { copyText, cn } from '../lib/utils';

const textareaCls =
  'w-full resize-y rounded-xl border border-indigo-100 bg-white p-3 font-mono text-xs leading-relaxed outline-none transition-colors focus:border-indigo-400 dark:border-indigo-400/25 dark:bg-[#151b31] dark:focus:border-indigo-500';

const inputCls =
  'h-9 rounded-xl border border-indigo-100 bg-white px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:bg-[#151b31] dark:focus:border-indigo-500';

const btnCls =
  'inline-flex items-center gap-1.5 rounded-xl border border-indigo-100 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-indigo-400/25 dark:text-zinc-200 dark:hover:bg-white/5';

const primaryBtnCls =
  'inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50';

function CopyButton({ text, label = '复制' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={label || '复制'}
      aria-label={label || '复制'}
      onClick={async () => {
        const ok = await copyText(text);
        if (!ok) return;
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
      disabled={!text}
      className={btnCls}
    >
      {copied ? <Check size={13} className="text-sky-500" /> : <Copy size={13} />}
      {copied ? '已复制' : label}
    </button>
  );
}

function ToolShell({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-4">
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {children}
    </div>
  );
}

function FieldLabel({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-zinc-500">{children}</span>
      {extra}
    </div>
  );
}

function JsonTool() {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');

  const run = (pretty: boolean) => {
    if (!input.trim()) {
      setOutput('');
      setError('');
      return;
    }
    try {
      const parsed: unknown = JSON.parse(input);
      setOutput(JSON.stringify(parsed, null, pretty ? 2 : 0));
      setError('');
    } catch (err) {
      setOutput('');
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <ToolShell
      actions={
        <>
          <button type="button" className={primaryBtnCls} onClick={() => run(true)}>
            格式化
          </button>
          <button type="button" className={btnCls} onClick={() => run(false)}>
            压缩
          </button>
          <button
            type="button"
            className={btnCls}
            onClick={() => {
              setInput(JSON.stringify({ name: 'Hubdesk', version: 1, tags: ['todo', 'notes'], ok: true }, null, 2));
              setOutput('');
              setError('');
            }}
          >
            填入示例
          </button>
          <span className="flex-1" />
          <CopyButton text={output} />
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <FieldLabel>输入 JSON</FieldLabel>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={12}
            spellCheck={false}
            placeholder='{"key": "value"}'
            className={textareaCls}
          />
        </div>
        <div>
          <FieldLabel>结果</FieldLabel>
          <textarea readOnly value={output} rows={12} spellCheck={false} placeholder="格式化结果会显示在这里" className={cn(textareaCls, 'bg-indigo-50/60 dark:bg-[#151b31]/60')} />
        </div>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 font-mono text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
    </ToolShell>
  );
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function Base64Tool() {
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      return { output: mode === 'encode' ? utf8ToBase64(input) : base64ToUtf8(input), error: '' };
    } catch {
      return { output: '', error: '无法解码：输入不是有效的 Base64 字符串' };
    }
  }, [input, mode]);

  return (
    <ToolShell
      actions={
        <>
          <div className="flex items-center gap-0.5 rounded-xl bg-indigo-50 p-0.5 dark:bg-white/10">
            {(['encode', 'decode'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  mode === m
                    ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200',
                )}
              >
                {m === 'encode' ? '文本 → Base64' : 'Base64 → 文本'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={btnCls}
            disabled={!output}
            onClick={() => {
              setInput(output);
              setMode(mode === 'encode' ? 'decode' : 'encode');
            }}
          >
            <ArrowLeftRight size={13} /> 交换
          </button>
          <span className="flex-1" />
          <CopyButton text={output} />
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <FieldLabel>{mode === 'encode' ? '原文' : 'Base64'}</FieldLabel>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={10}
            spellCheck={false}
            placeholder={mode === 'encode' ? '输入要编码的文本（支持中文）' : '粘贴 Base64 字符串'}
            className={textareaCls}
          />
        </div>
        <div>
          <FieldLabel>结果</FieldLabel>
          <textarea readOnly value={output} rows={10} spellCheck={false} placeholder="结果" className={cn(textareaCls, 'bg-indigo-50/60 dark:bg-[#151b31]/60')} />
        </div>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
    </ToolShell>
  );
}

function UrlTool() {
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      return { output: mode === 'encode' ? encodeURIComponent(input) : decodeURIComponent(input), error: '' };
    } catch {
      return { output: '', error: '无法解码：输入包含无效的百分号编码' };
    }
  }, [input, mode]);

  return (
    <ToolShell
      actions={
        <>
          <div className="flex items-center gap-0.5 rounded-xl bg-indigo-50 p-0.5 dark:bg-white/10">
            {(['encode', 'decode'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  mode === m
                    ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200',
                )}
              >
                {m === 'encode' ? 'URL 编码' : 'URL 解码'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={btnCls}
            disabled={!output}
            onClick={() => {
              setInput(output);
              setMode(mode === 'encode' ? 'decode' : 'encode');
            }}
          >
            <ArrowLeftRight size={13} /> 交换
          </button>
          <span className="flex-1" />
          <CopyButton text={output} />
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <FieldLabel>{mode === 'encode' ? '原始文本 / URL 参数' : '编码后的文本'}</FieldLabel>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={10}
            spellCheck={false}
            placeholder={mode === 'encode' ? '例如：https://example.com/?q=你好 世界' : '%E4%BD%A0%E5%A5%BD'}
            className={textareaCls}
          />
        </div>
        <div>
          <FieldLabel>结果</FieldLabel>
          <textarea readOnly value={output} rows={10} spellCheck={false} placeholder="结果" className={cn(textareaCls, 'bg-indigo-50/60 dark:bg-[#151b31]/60')} />
        </div>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
    </ToolShell>
  );
}

function TimestampTool() {
  const [now, setNow] = useState(() => Date.now());
  const [tsInput, setTsInput] = useState('');
  const [dateInput, setDateInput] = useState(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const tsResult = useMemo(() => {
    const raw = tsInput.trim();
    if (!raw) return null;
    if (!/^-?\d+(\.\d+)?$/.test(raw)) return { error: '请输入纯数字时间戳（秒或毫秒）' };
    const num = Number(raw);
    const ms = Math.abs(num) < 1e11 ? num * 1000 : num;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return { error: '时间戳超出有效范围' };
    return { local: d.toLocaleString('zh-CN', { hour12: false }), iso: d.toISOString(), utc: d.toUTCString() };
  }, [tsInput]);

  const dateResult = useMemo(() => {
    if (!dateInput) return null;
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;
    const ms = d.getTime();
    return { ms: String(ms), seconds: String(Math.floor(ms / 1000)), iso: d.toISOString() };
  }, [dateInput]);

  return (
    <ToolShell>
      <div className="rounded-2xl border border-indigo-100 bg-white p-4 dark:border-indigo-400/15 dark:bg-[#151b31]/50">
        <FieldLabel>当前时间</FieldLabel>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl bg-indigo-50/60 p-2.5 dark:bg-white/10/60">
            <div className="text-[11px] text-zinc-400">秒</div>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="font-mono text-sm">{Math.floor(now / 1000)}</span>
              <CopyButton text={String(Math.floor(now / 1000))} label="" />
            </div>
          </div>
          <div className="rounded-xl bg-indigo-50/60 p-2.5 dark:bg-white/10/60">
            <div className="text-[11px] text-zinc-400">毫秒</div>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="font-mono text-sm">{now}</span>
              <CopyButton text={String(now)} label="" />
            </div>
          </div>
          <div className="rounded-xl bg-indigo-50/60 p-2.5 dark:bg-white/10/60">
            <div className="text-[11px] text-zinc-400">本地时间</div>
            <div className="mt-0.5 font-mono text-sm">{new Date(now).toLocaleString('zh-CN', { hour12: false })}</div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
          <FieldLabel>时间戳 → 日期（自动识别秒 / 毫秒）</FieldLabel>
          <input
            value={tsInput}
            onChange={(e) => setTsInput(e.target.value)}
            placeholder={`例如：${Math.floor(now / 1000)}`}
            spellCheck={false}
            className={cn(inputCls, 'w-full font-mono')}
          />
          {tsResult && 'error' in tsResult && <p className="mt-2 text-xs text-red-500">{tsResult.error}</p>}
          {tsResult && !('error' in tsResult) && (
            <dl className="mt-3 space-y-2 text-xs">
              {[
                ['本地时间', tsResult.local],
                ['ISO 8601', tsResult.iso],
                ['UTC', tsResult.utc],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2 rounded-xl bg-indigo-50/60 px-2.5 py-2 dark:bg-white/10/60">
                  <div className="min-w-0">
                    <dt className="text-[11px] text-zinc-400">{label}</dt>
                    <dd className="font-mono break-all">{value}</dd>
                  </div>
                  <CopyButton text={value} label="" />
                </div>
              ))}
            </dl>
          )}
        </div>

        <div className="rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
          <FieldLabel>日期 → 时间戳</FieldLabel>
          <input type="datetime-local" value={dateInput} onChange={(e) => setDateInput(e.target.value)} className={cn(inputCls, 'w-full')} />
          {dateResult && (
            <dl className="mt-3 space-y-2 text-xs">
              {[
                ['Unix 秒', dateResult.seconds],
                ['Unix 毫秒', dateResult.ms],
                ['ISO 8601', dateResult.iso],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2 rounded-xl bg-indigo-50/60 px-2.5 py-2 dark:bg-white/10/60">
                  <div className="min-w-0">
                    <dt className="text-[11px] text-zinc-400">{label}</dt>
                    <dd className="font-mono break-all">{value}</dd>
                  </div>
                  <CopyButton text={value} label="" />
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </ToolShell>
  );
}

function base64UrlToUtf8(part: string): string {
  const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return base64ToUtf8(padded);
}

function JwtTool() {
  const [token, setToken] = useState('');

  const result = useMemo(() => {
    const raw = token.trim();
    if (!raw) return null;
    const parts = raw.split('.');
    if (parts.length !== 3) return { error: 'JWT 应包含由两个点分隔的三段内容（header.payload.signature）' };
    try {
      const header: unknown = JSON.parse(base64UrlToUtf8(parts[0]));
      const payload: unknown = JSON.parse(base64UrlToUtf8(parts[1]));
      const payloadObj = payload as Record<string, unknown>;
      const timeClaims: { label: string; value: string; expired?: boolean }[] = [];
      for (const key of ['iat', 'exp', 'nbf']) {
        const v = payloadObj?.[key];
        if (typeof v === 'number') {
          const date = new Date(v * 1000);
          timeClaims.push({
            label: key,
            value: date.toLocaleString('zh-CN', { hour12: false }),
            expired: key === 'exp' ? v * 1000 < Date.now() : undefined,
          });
        }
      }
      return {
        header: JSON.stringify(header, null, 2),
        payload: JSON.stringify(payload, null, 2),
        signature: parts[2],
        timeClaims,
      };
    } catch {
      return { error: '无法解码 JWT：header 或 payload 不是有效的 Base64URL JSON' };
    }
  }, [token]);

  return (
    <ToolShell
      actions={
        <>
          <span className="text-xs text-zinc-500">仅在本地解码，不会校验签名，也不会上传任何数据</span>
          <span className="flex-1" />
          {result && !('error' in result) && <CopyButton text={result.payload} label="复制 payload" />}
        </>
      }
    >
      <div>
        <FieldLabel>JWT Token</FieldLabel>
        <textarea
          value={token}
          onChange={(e) => setToken(e.target.value)}
          rows={4}
          spellCheck={false}
          placeholder="粘贴 eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.…"
          className={cn(textareaCls, 'break-all')}
        />
      </div>
      {result && 'error' in result && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{result.error}</p>
      )}
      {result && !('error' in result) && (
        <>
          {result.timeClaims.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {result.timeClaims.map((c) => (
                <span
                  key={c.label}
                  className={cn(
                    'rounded-xl px-2.5 py-1.5 text-xs',
                    c.expired
                      ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'
                      : 'bg-indigo-50 text-zinc-600 dark:bg-white/10 dark:text-zinc-300',
                  )}
                >
                  <span className="font-mono font-medium">{c.label}</span>：{c.value}
                  {c.expired && '（已过期）'}
                </span>
              ))}
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <FieldLabel>Header</FieldLabel>
              <pre className="overflow-x-auto rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 font-mono text-xs leading-relaxed dark:border-indigo-400/15 dark:bg-[#151b31]/60">
                {result.header}
              </pre>
            </div>
            <div>
              <FieldLabel>Payload</FieldLabel>
              <pre className="overflow-x-auto rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 font-mono text-xs leading-relaxed dark:border-indigo-400/15 dark:bg-[#151b31]/60">
                {result.payload}
              </pre>
            </div>
          </div>
        </>
      )}
    </ToolShell>
  );
}

interface RegexMatch {
  index: number;
  match: string;
  groups: string[];
}

function RegexTool() {
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState({ g: true, i: false, m: false, s: false });
  const [text, setText] = useState('');

  const { matches, error } = useMemo(() => {
    if (!pattern) return { matches: [] as RegexMatch[], error: '' };
    try {
      const flagStr = `${flags.g ? 'g' : ''}${flags.i ? 'i' : ''}${flags.m ? 'm' : ''}${flags.s ? 's' : ''}`;
      const re = new RegExp(pattern, flagStr);
      const found: RegexMatch[] = [];
      if (flags.g) {
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) !== null) {
          found.push({ index: m.index, match: m[0], groups: m.slice(1).map((g) => g ?? '') });
          if (m[0].length === 0) {
            re.lastIndex++;
            if (re.lastIndex > text.length) break;
          }
          if (found.length >= 500) break;
        }
      } else {
        const m = re.exec(text);
        if (m) found.push({ index: m.index, match: m[0], groups: m.slice(1).map((g) => g ?? '') });
      }
      return { matches: found, error: '' };
    } catch (err) {
      return { matches: [] as RegexMatch[], error: err instanceof Error ? err.message : String(err) };
    }
  }, [pattern, flags, text]);

  const highlighted = useMemo(() => {
    if (!text) return [];
    const nonEmpty = matches.filter((m) => m.match.length > 0);
    if (nonEmpty.length === 0) return [{ text, hit: false }];
    const segments: { text: string; hit: boolean }[] = [];
    let last = 0;
    for (const m of nonEmpty) {
      if (m.index > last) segments.push({ text: text.slice(last, m.index), hit: false });
      segments.push({ text: text.slice(m.index, m.index + m.match.length), hit: true });
      last = m.index + m.match.length;
    }
    if (last < text.length) segments.push({ text: text.slice(last), hit: false });
    return segments;
  }, [text, matches]);

  return (
    <ToolShell
      actions={
        <div className="flex flex-wrap items-center gap-3">
          {(['g', 'i', 'm', 's'] as const).map((f) => (
            <label key={f} className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={flags[f]}
                onChange={(e) => setFlags((prev) => ({ ...prev, [f]: e.target.checked }))}
                className="h-3.5 w-3.5 rounded border-zinc-300 accent-indigo-600"
              />
              <span className="font-mono">{f}</span>
              <span className="text-zinc-400">
                {f === 'g' ? '全局' : f === 'i' ? '忽略大小写' : f === 'm' ? '多行' : 'dotAll'}
              </span>
            </label>
          ))}
        </div>
      }
    >
      <div>
        <FieldLabel>正则表达式</FieldLabel>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-sm text-zinc-400">/</span>
          <input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="例如：\\b\\w+@\\w+\\.\\w+"
            spellCheck={false}
            className={cn(inputCls, 'min-w-0 flex-1 font-mono')}
          />
          <span className="font-mono text-sm text-zinc-400">
            /{flags.g ? 'g' : ''}
            {flags.i ? 'i' : ''}
            {flags.m ? 'm' : ''}
            {flags.s ? 's' : ''}
          </span>
        </div>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 font-mono text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
      <div>
        <FieldLabel extra={<span className="text-[11px] text-zinc-400">{matches.length} 处匹配</span>}>测试文本</FieldLabel>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder="输入要测试的文本"
          className={textareaCls}
        />
      </div>
      {text && (
        <div>
          <FieldLabel>匹配高亮</FieldLabel>
          <pre className="max-h-48 overflow-auto rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all dark:border-indigo-400/15 dark:bg-[#151b31]/60">
            {highlighted.map((seg, i) =>
              seg.hit ? (
                <mark key={i} className="rounded bg-amber-200 px-0.5 text-zinc-900 dark:bg-amber-500/40 dark:text-zinc-100">
                  {seg.text}
                </mark>
              ) : (
                <span key={i}>{seg.text}</span>
              ),
            )}
          </pre>
        </div>
      )}
      {matches.length > 0 && (
        <div>
          <FieldLabel>匹配详情</FieldLabel>
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {matches.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50/60 px-3 py-1.5 font-mono text-xs dark:bg-white/10/60">
                <span className="text-zinc-400">#{i + 1} @{m.index}</span>
                <span className="break-all text-zinc-800 dark:text-zinc-100">{m.match || '(空匹配)'}</span>
                {m.groups.map((g, gi) => (
                  <span key={gi} className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                    ${gi + 1} = {g || '(空)'}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </ToolShell>
  );
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function HashTool() {
  const [input, setInput] = useState('');
  const [hashes, setHashes] = useState<{ alg: string; value: string }[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!input) {
      setHashes([]);
      setError('');
      return;
    }
    if (typeof crypto.subtle === 'undefined') {
      setError('当前环境不支持 Web Crypto API（需要 HTTPS 或 localhost）');
      return;
    }
    let cancelled = false;
    const data = new TextEncoder().encode(input);
    Promise.all([
      crypto.subtle.digest('SHA-1', data).then(bytesToHex),
      crypto.subtle.digest('SHA-256', data).then(bytesToHex),
      crypto.subtle.digest('SHA-512', data).then(bytesToHex),
    ])
      .then(([sha1, sha256, sha512]) => {
        if (cancelled) return;
        setError('');
        setHashes([
          { alg: 'SHA-1', value: sha1 },
          { alg: 'SHA-256', value: sha256 },
          { alg: 'SHA-512', value: sha512 },
        ]);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [input]);

  return (
    <ToolShell>
      <div>
        <FieldLabel>输入文本（实时计算，支持中文）</FieldLabel>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={5}
          spellCheck={false}
          placeholder="输入要计算哈希的文本"
          className={textareaCls}
        />
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
      <div className="space-y-2">
        {hashes.map((h) => (
          <div key={h.alg} className="rounded-2xl border border-indigo-100 p-3 dark:border-indigo-400/15">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">{h.alg}</span>
              <CopyButton text={h.value} />
            </div>
            <code className="block font-mono text-xs break-all text-zinc-700 dark:text-zinc-200">{h.value}</code>
          </div>
        ))}
        {!input && <p className="text-xs text-zinc-400">输入文本后自动计算 SHA-1 / SHA-256 / SHA-512</p>}
      </div>
    </ToolShell>
  );
}

function secureRandomInt(max: number): number {
  const arr = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / max) * max;
  let x: number;
  do {
    crypto.getRandomValues(arr);
    x = arr[0];
  } while (x >= limit);
  return x % max;
}

const SYMBOL_CHARS = '!@#$%^&*()-_=+[]{};:,.<>?/~';

function passwordSets(opts: { lower: boolean; upper: boolean; digits: boolean; symbols: boolean }): string[] {
  const sets: string[] = [];
  if (opts.lower) sets.push('abcdefghijklmnopqrstuvwxyz');
  if (opts.upper) sets.push('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  if (opts.digits) sets.push('0123456789');
  if (opts.symbols) sets.push(SYMBOL_CHARS);
  return sets;
}

function generatePassword(length: number, sets: string[]): string {
  if (sets.length === 0) return '';
  const all = sets.join('');
  const chars: string[] = [];
  for (const set of sets) chars.push(set[secureRandomInt(set.length)]);
  while (chars.length < length) chars.push(all[secureRandomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.slice(0, length).join('');
}

function GeneratorTool() {
  const [uuid, setUuid] = useState(() => crypto.randomUUID());
  const [length, setLength] = useState(20);
  const [opts, setOpts] = useState({ lower: true, upper: true, digits: true, symbols: true });
  const [password, setPassword] = useState('');

  useEffect(() => {
    const sets = passwordSets(opts);
    setPassword(sets.length > 0 ? generatePassword(length, sets) : '');
  }, [length, opts]);

  const poolSize = passwordSets(opts).join('').length;
  const bits = poolSize > 0 ? Math.round(length * Math.log2(poolSize)) : 0;
  const strength = bits >= 128 ? '很强' : bits >= 80 ? '强' : bits >= 50 ? '中等' : '较弱';
  const strengthTone =
    bits >= 128
      ? 'text-sky-600 dark:text-sky-400'
      : bits >= 80
        ? 'text-indigo-600 dark:text-indigo-400'
        : bits >= 50
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-red-500';

  return (
    <ToolShell>
      <div className="rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
        <FieldLabel>UUID v4</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <code className="w-full min-w-0 flex-1 rounded-xl bg-indigo-50/60 px-3 py-2 font-mono text-sm break-all sm:w-auto dark:bg-white/10/60">{uuid}</code>
          <button type="button" className={cn(btnCls, 'shrink-0')} onClick={() => setUuid(crypto.randomUUID())}>
            <RefreshCw size={13} /> 重新生成
          </button>
          <CopyButton text={uuid} label="" />
        </div>
      </div>

      <div className="rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
        <FieldLabel>随机密码</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <code className="w-full min-w-0 flex-1 rounded-xl bg-indigo-50/60 px-3 py-2 font-mono text-sm break-all sm:w-auto dark:bg-white/10/60">
            {password || '请至少选择一种字符类型'}
          </code>
          <CopyButton text={password} label="" />
        </div>
        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-3 text-xs text-zinc-600 dark:text-zinc-300">
            <span className="w-16 shrink-0">长度 {length}</span>
            <input
              type="range"
              min={6}
              max={64}
              value={length}
              onChange={(e) => setLength(Number(e.target.value))}
              className="flex-1 accent-indigo-600"
            />
          </label>
          <div className="flex flex-wrap gap-4">
            {(
              [
                ['lower', '小写字母'],
                ['upper', '大写字母'],
                ['digits', '数字'],
                ['symbols', '符号'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={opts[key]}
                  onChange={(e) => setOpts((prev) => ({ ...prev, [key]: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded border-zinc-300 accent-indigo-600"
                />
                {label}
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">约 {bits} 位熵</span>
            <span className={cn('font-medium', strengthTone)}>强度：{strength}</span>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}

function splitWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9\u4e00-\u9fff]+/)
    .filter(Boolean);
}

function CaseTool() {
  const [input, setInput] = useState('');

  const rows = useMemo(() => {
    const words = splitWords(input);
    if (words.length === 0) return [];
    const lower = words.map((w) => w.toLowerCase());
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return [
      { label: 'camelCase', value: lower.map((w, i) => (i === 0 ? w : cap(w))).join('') },
      { label: 'PascalCase', value: lower.map(cap).join('') },
      { label: 'snake_case', value: lower.join('_') },
      { label: 'kebab-case', value: lower.join('-') },
      { label: 'CONSTANT_CASE', value: lower.join('_').toUpperCase() },
      { label: 'dot.case', value: lower.join('.') },
      { label: 'Title Case', value: words.map(cap).join(' ') },
    ];
  }, [input]);

  return (
    <ToolShell>
      <div>
        <FieldLabel>输入标识符或短语</FieldLabel>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="例如：user profile settings 或 getUserName"
          spellCheck={false}
          className={cn(inputCls, 'w-full font-mono')}
        />
      </div>
      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-100 px-3.5 py-2.5 dark:border-indigo-400/15"
            >
              <div className="min-w-0">
                <div className="text-[11px] text-zinc-400">{row.label}</div>
                <code className="font-mono text-sm break-all text-zinc-800 dark:text-zinc-100">{row.value}</code>
              </div>
              <CopyButton text={row.value} label="" />
            </div>
          ))}
        </div>
      )}
    </ToolShell>
  );
}

const tools: {
  id: string;
  name: string;
  desc: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  Component: ComponentType;
}[] = [
  { id: 'json', name: 'JSON 格式化', desc: '格式化、压缩与校验 JSON，定位语法错误', icon: Braces, Component: JsonTool },
  { id: 'base64', name: 'Base64', desc: '文本与 Base64 互转，支持 UTF-8 中文', icon: Binary, Component: Base64Tool },
  { id: 'url', name: 'URL 编解码', desc: 'encodeURIComponent / decodeURIComponent', icon: Link2, Component: UrlTool },
  { id: 'timestamp', name: '时间戳转换', desc: 'Unix 秒 / 毫秒与日期时间互转', icon: Clock, Component: TimestampTool },
  { id: 'jwt', name: 'JWT 解码', desc: '解析 Header 与 Payload，查看过期时间', icon: KeyRound, Component: JwtTool },
  { id: 'regex', name: '正则测试', desc: '实时匹配、高亮与分组结果', icon: Regex, Component: RegexTool },
  { id: 'hash', name: '哈希计算', desc: 'SHA-1 / SHA-256 / SHA-512', icon: Hash, Component: HashTool },
  { id: 'generator', name: 'UUID / 密码生成', desc: 'UUID v4 与高强度随机密码', icon: Dices, Component: GeneratorTool },
  { id: 'case', name: '命名转换', desc: 'camelCase / snake_case / kebab-case 等', icon: CaseSensitive, Component: CaseTool },
];

export default function ToolboxPage() {
  const [params, setParams] = useSearchParams();
  const toolParam = params.get('tool');
  const active = tools.find((t) => t.id === toolParam) ?? tools[0];

  const select = (id: string) => setParams({ tool: id }, { replace: true });

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-5 sm:mb-6">
          <h1 className="text-2xl font-semibold tracking-tight">工具箱</h1>
          <p className="mt-1 text-sm text-zinc-500">面向开发者的常用小工具，全部在浏览器本地运行</p>
        </header>

        <div className="flex flex-col gap-5 md:flex-row">
          <aside className="min-w-0 shrink-0 md:w-52">
            <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0">
              {tools.map((t) => (
                <button
                  key={t.id}
                  onClick={() => select(t.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors md:w-full',
                    active.id === t.id
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-zinc-600 hover:bg-indigo-50 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5/60 dark:hover:text-zinc-100',
                  )}
                >
                  <t.icon size={15} className="shrink-0" />
                  <span className="whitespace-nowrap">{t.name}</span>
                </button>
              ))}
            </nav>
          </aside>

          <section className="min-w-0 flex-1 rounded-2xl border border-indigo-100 bg-white p-4 md:p-5 dark:border-indigo-400/15 dark:bg-[#151b31]/40">
            <div className="mb-4 border-b border-indigo-100 pb-4 dark:border-indigo-400/15">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <active.icon size={17} className="text-indigo-500" />
                {active.name}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">{active.desc}</p>
            </div>
            <active.Component key={active.id} />
          </section>
        </div>
      </div>
    </div>
  );
}
