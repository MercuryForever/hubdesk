import { Check, Copy, Eye, EyeOff, Flame, KeyRound, Lock, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  burnEphemeral,
  decryptItem,
  generateKey,
  listEphemeral,
  loadDeviceName,
  loadEphemeralKey,
  saveDeviceName,
  saveEphemeralKey,
  sendEphemeral,
  type EphemeralItem,
} from '../lib/ephemeral';
import { isConfigComplete, loadConfig } from '../lib/sync/config';

const RECIPIENTS = [
  { value: 'all', label: '所有设备 / agent' },
  { value: 'muse-main', label: '主 agent（muse-main）' },
  { value: 'muse-alt', label: '副 agent（muse-alt）' },
  { value: 'web', label: '网页端（其他设备）' },
];

const inputCls =
  'w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-zinc-500 dark:border-indigo-400/25';
const btnCls =
  'inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-85 disabled:opacity-40 dark:bg-indigo-50 dark:text-zinc-900';
const ghostBtnCls =
  'inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium transition-colors hover:bg-indigo-50 disabled:opacity-40 dark:border-indigo-400/25 dark:hover:bg-white/5';

export default function EphemeralPage() {
  const [items, setItems] = useState<EphemeralItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [burned, setBurned] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState('');
  const [to, setTo] = useState('all');
  const [text, setText] = useState('');
  const [ttl, setTtl] = useState(10);
  const [plain, setPlain] = useState(false);
  const [sending, setSending] = useState(false);
  const [keyInput, setKeyInput] = useState(loadEphemeralKey());
  const [keyMsg, setKeyMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [deviceName, setDeviceName] = useState(loadDeviceName());

  const refresh = useCallback(async () => {
    const config = loadConfig();
    if (!isConfigComplete(config)) {
      setError('尚未配置数据仓库同步，请先到设置页完成配置');
      return;
    }
    setLoading(true);
    setError('');
    try {
      setItems(await listEphemeral(config));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const reveal = async (item: EphemeralItem) => {
    let plainText: string;
    try {
      plainText = await decryptItem(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    // 先把明文留在本页供复制，仓库条目随即焚毁；
    // 界面内容不会自动消失，用户复制完点「关闭」才移除。
    setRevealed((prev) => ({ ...prev, [item.id]: plainText }));
    try {
      await burnEphemeral(loadConfig(), item.id);
      setBurned((prev) => ({ ...prev, [item.id]: true }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`内容已解密，但焚毁失败，条目仍在仓库中：${msg}。请点该条的「焚毁」重试。`);
    }
  };

  const copyRevealed = async (item: EphemeralItem) => {
    try {
      await navigator.clipboard.writeText(revealed[item.id] ?? '');
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((cur) => (cur === item.id ? '' : cur)), 2000);
    } catch {
      setError('复制失败，请手动选中内容复制');
    }
  };

  const closeRevealed = (item: EphemeralItem) => {
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    setRevealed((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    setBurned((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
  };

  const burn = async (item: EphemeralItem) => {
    try {
      await burnEphemeral(loadConfig(), item.id);
      setBurned((prev) => ({ ...prev, [item.id]: true }));
      if (!revealed[item.id]) {
        setItems((prev) => prev.filter((i) => i.id !== item.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    setError('');
    try {
      await sendEphemeral(loadConfig(), to, text.trim(), ttl, plain);
      setText('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const minutesLeft = (item: EphemeralItem) =>
    Math.max(0, Math.ceil((item.expiresAt - Date.now()) / 60_000));

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <div className="mb-1 flex items-center justify-between">
        <h1 className="text-2xl font-bold">临时信息</h1>
        <button type="button" className={ghostBtnCls} onClick={() => void refresh()} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> 刷新
        </button>
      </div>
      <p className="mb-5 text-sm text-zinc-500">
        跨设备 / 给 agent 传验证码等临时内容：加密条目读后立即删除，全部条目到期自动清理。
      </p>

      {error && (
        <div className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </div>
      )}

      <section className="mb-6 rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          <Send size={16} /> 发送
        </h2>
        <div className="mb-3 grid grid-cols-2 gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-zinc-500">接收方</span>
            <select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>
              {RECIPIENTS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-500">过期（分钟）</span>
            <input
              className={inputCls}
              type="number"
              min={1}
              max={1440}
              value={ttl}
              onChange={(e) => setTtl(Number(e.target.value) || 10)}
            />
          </label>
        </div>
        <textarea
          className={`${inputCls} mb-3 min-h-20`}
          placeholder="要传的内容，如验证码…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm text-zinc-500">
            <input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} />
            明文发送（不加密，会留在仓库历史里）
          </label>
          <button type="button" className={btnCls} onClick={() => void send()} disabled={sending || !text.trim()}>
            <Flame size={15} /> {sending ? '发送中…' : '发送'}
          </button>
        </div>
      </section>

      <section className="mb-6 rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
        <h2 className="mb-3 font-semibold">待读（{items.length}）</h2>
        {items.length === 0 ? (
          <p className="text-sm text-zinc-500">没有待读的临时信息。</p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-indigo-50/60 px-3 py-2 dark:bg-[#151b31]"
              >
                <div className="min-w-0 text-sm">
                  <span className="mr-2 inline-flex items-center gap-1 font-medium">
                    {item.kind === 'secret' ? <Lock size={13} /> : <Flame size={13} />}
                    {item.kind === 'secret' ? '加密' : '明文'}
                  </span>
                  <span className="text-zinc-500">
                    {item.from} → {item.to} · 约 {minutesLeft(item)} 分钟后过期
                  </span>
                  {revealed[item.id] && (
                    <>
                      <div className="mt-1 break-all font-mono text-base select-all">
                        {revealed[item.id]}
                      </div>
                      <div className="mt-1 text-xs text-zinc-500">
                        {burned[item.id]
                          ? '已从仓库焚毁，内容只留在这页，复制完点「关闭」消失。'
                          : '尚未焚毁成功，复制后请点「焚毁」重试。'}
                      </div>
                    </>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  {!revealed[item.id] && (
                    <button type="button" className={ghostBtnCls} onClick={() => void reveal(item)}>
                      查看并焚毁
                    </button>
                  )}
                  {revealed[item.id] && (
                    <button
                      type="button"
                      className={ghostBtnCls}
                      onClick={() => void copyRevealed(item)}
                    >
                      {copiedId === item.id ? <Check size={15} /> : <Copy size={15} />}
                      {copiedId === item.id ? '已复制' : '复制'}
                    </button>
                  )}
                  {revealed[item.id] && burned[item.id] ? (
                    <button
                      type="button"
                      className={ghostBtnCls}
                      onClick={() => closeRevealed(item)}
                    >
                      <X size={15} /> 关闭
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={ghostBtnCls}
                      onClick={() => void burn(item)}
                      aria-label={revealed[item.id] ? '焚毁' : '直接删除'}
                      title={revealed[item.id] ? '焚毁' : '直接删除'}
                    >
                      <Trash2 size={15} />
                      {revealed[item.id] ? '焚毁' : ''}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-indigo-100 p-4 dark:border-indigo-400/15">
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          <KeyRound size={16} /> 加密密钥
        </h2>
        <p className="mb-3 text-sm text-zinc-500">
          密钥只存在本设备浏览器里，不进数据仓库。所有设备与 agent 须使用同一把密钥。
        </p>
        <label className="mb-3 block text-sm">
          <span className="mb-1 block text-zinc-500">本机设备名（发送时作为来源标识，如 我的手机）</span>
          <input
            className={inputCls}
            placeholder="给这台设备起个名字"
            value={deviceName}
            onChange={(e) => {
              setDeviceName(e.target.value);
              saveDeviceName(e.target.value.trim());
            }}
          />
        </label>
        <div className="relative mb-3">
          <input
            className={`${inputCls} pr-10 font-mono`}
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder="粘贴 base64 密钥，或点生成"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            title={showKey ? '隐藏密钥' : '显示密钥'}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnCls}
            onClick={() => {
              saveEphemeralKey(keyInput.trim());
              setKeyMsg('已保存到本设备');
            }}
          >
            保存密钥
          </button>
          <button
            type="button"
            className={ghostBtnCls}
            onClick={() => {
              const key = generateKey();
              setKeyInput(key);
              saveEphemeralKey(key);
              setKeyMsg('已生成并保存，请把这串密钥分发到其他设备/agent');
            }}
          >
            生成新密钥
          </button>
          {keyMsg && <span className="text-sm text-zinc-500">{keyMsg}</span>}
        </div>
      </section>
      </div>
    </div>
  );
}
