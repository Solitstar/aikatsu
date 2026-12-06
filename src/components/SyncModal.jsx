import { useEffect, useMemo, useRef, useState } from 'react';
import { gzipSync, gunzipSync, strToU8, strFromU8 } from 'fflate';

// 同步字符格式：AKV1: + base64(gzip(JSON))
// JSON 结构：{ collection: {...}, folders: {...} }
const PREFIX = 'AKV1:';
const COLLECTION_KEY = 'aikatsu_collection';
const FOLDERS_KEY = 'aikatsu_folders';

const bytesToBase64 = (bytes) => {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
};

const base64ToBytes = (base64) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const readCollection = () => {
  try {
    const raw = localStorage.getItem(COLLECTION_KEY);
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
};

const readFolders = () => {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
};

const encodeSyncData = () => {
  const payload = {
    v: 1,
    collection: readCollection(),
    folders: readFolders(),
  };
  const compressed = gzipSync(strToU8(JSON.stringify(payload)));
  return PREFIX + bytesToBase64(compressed);
};

const decodeSyncData = (text) => {
  const trimmed = String(text || '').trim();
  const body = trimmed.startsWith(PREFIX) ? trimmed.slice(PREFIX.length) : trimmed;
  const payload = JSON.parse(strFromU8(gunzipSync(base64ToBytes(body))));
  if (!payload || typeof payload !== 'object') throw new Error('invalid payload');
  return payload;
};

const SyncModal = ({ open, onClose }) => {
  const [tab, setTab] = useState('export');
  const [importText, setImportText] = useState('');
  const [copyState, setCopyState] = useState('idle');
  const [result, setResult] = useState(null);
  const textareaRef = useRef(null);

  const exportText = useMemo(() => {
    if (!open) return '';
    try {
      return encodeSyncData();
    } catch {
      return '';
    }
  }, [open]);

  const itemCount = useMemo(() => {
    if (!open) return 0;
    try {
      return Object.keys(readCollection()).length;
    } catch {
      return 0;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('modal-open');
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('modal-open');
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setTab('export');
      setImportText('');
      setCopyState('idle');
      setResult(null);
    }
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!exportText) return;
    try {
      await navigator.clipboard.writeText(exportText);
      setCopyState('ok');
    } catch {
      const el = textareaRef.current;
      if (el) {
        el.select();
        const ok = document.execCommand('copy');
        setCopyState(ok ? 'ok' : 'fail');
      } else {
        setCopyState('fail');
      }
    }
    setTimeout(() => setCopyState('idle'), 2200);
  };

  const handlePaste = async () => {
    setResult(null);
    try {
      const text = await navigator.clipboard.readText();
      setImportText(text);
    } catch {
      setResult({ type: 'err', text: '浏览器拒绝读取剪贴板，请手动粘贴字符' });
    }
  };

  const handleImport = () => {
    const text = importText.trim();
    if (!text) {
      setResult({ type: 'err', text: '请先粘贴同步字符' });
      return;
    }
    if (!window.confirm('导入会覆盖当前浏览器已有的收藏数据，确定要导入吗？')) return;
    try {
      const payload = decodeSyncData(text);
      const collection = payload.collection && typeof payload.collection === 'object'
        ? payload.collection
        : {};
      localStorage.setItem(COLLECTION_KEY, JSON.stringify(collection));
      if (payload.folders && typeof payload.folders === 'object') {
        localStorage.setItem(FOLDERS_KEY, JSON.stringify(payload.folders));
      }
      const count = Object.keys(collection).length;
      setResult({ type: 'ok', text: `导入成功！共 ${count} 件商品的收藏数据，正在刷新页面...` });
      setTimeout(() => window.location.reload(), 900);
    } catch {
      setResult({ type: 'err', text: '字符格式无效，可能复制时缺失了内容或来自不兼容的版本' });
    }
  };

  const tabBtn = (key, label, icon) => (
    <button
      onClick={() => { setTab(key); setResult(null); }}
      className={`flex-1 py-2.5 text-sm font-medium transition-colors flex items-center justify-center gap-1.5 ${
        tab === key ? 'text-accent border-b-2 border-accent' : 'text-text-secondary hover:text-text-primary'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[70] overflow-hidden" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div className="absolute inset-0 flex items-stretch sm:items-center sm:justify-center sm:p-4">
        <div
          className="relative w-full sm:max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-card-bg sm:rounded-3xl shadow-soft overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex-shrink-0 bg-accent/10 px-4 py-3 border-b border-accent/20 flex items-center justify-between">
            <h3 className="font-bold text-text-primary flex items-center gap-2 text-sm sm:text-base">
              <svg className="w-5 h-5 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
              </svg>
              同步收藏数据
            </h3>
            <button
              onClick={onClose}
              className="p-1 text-text-secondary hover:text-text-primary hover:bg-accent/10 rounded-lg transition-colors"
              title="关闭"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="flex-shrink-0 flex border-b border-accent/10">
            {tabBtn('export', '导出（当前设备 → 其他设备）', (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
            ))}
            {tabBtn('import', '导入（其他设备 → 当前设备）', (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
            {tab === 'export' ? (
              <>
                <div className="bg-accent/5 rounded-xl p-3 border border-accent/15 text-xs text-text-secondary space-y-1.5">
                  <p className="font-semibold text-accent text-sm mb-1 flex items-center gap-1.5">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                    </svg>
                    怎么用？3 步搞定跨设备同步
                  </p>
                  <p><span className="font-medium text-text-primary">第 1 步：</span>当前设备点下面的「复制字符」。</p>
                  <p><span className="font-medium text-text-primary">第 2 步：</span>通过微信 / QQ / 邮件等把字符发到新设备（不上传服务器）。</p>
                  <p><span className="font-medium text-text-primary">第 3 步：</span>新设备打开本站 →「同步」→ 切到「导入」→ 粘贴字符 → 点「导入」。</p>
                </div>

                <div>
                  <label className="block text-xs text-text-secondary mb-1.5">
                    同步字符（包含已拥有 / 心愿单 / 价格 / 文件夹，共 {itemCount} 件记录）
                  </label>
                  <textarea
                    ref={textareaRef}
                    readOnly
                    value={exportText}
                    className="w-full h-24 px-3 py-2 rounded-lg border border-accent/20 bg-bg-primary text-text-primary text-[11px] font-mono resize-y focus:outline-none focus:border-accent"
                  />
                </div>

                <button
                  onClick={handleCopy}
                  disabled={!exportText}
                  className="w-full px-4 py-2.5 rounded-xl bg-accent text-white font-medium text-sm hover:bg-accent/90 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h8m-8 4h8m-8 4h5M6 3h12a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2z" />
                  </svg>
                  {copyState === 'ok' ? '已复制到剪贴板' : copyState === 'fail' ? '复制失败，请手动选中' : '复制字符'}
                </button>
              </>
            ) : (
              <>
                <div className="bg-accent/5 rounded-xl p-3 border border-accent/15 text-xs text-text-secondary space-y-1.5">
                  <p className="font-semibold text-accent text-sm mb-1 flex items-center gap-1.5">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                    </svg>
                    怎么导入？
                  </p>
                  <p><span className="font-medium text-text-primary">方式 A：</span>点「粘贴剪贴板」自动填入。</p>
                  <p><span className="font-medium text-text-primary">方式 B：</span>手动粘贴字符到下面的输入框 → 点「导入」。</p>
                  <p className="text-rose-500/80 flex items-start gap-1.5">
                    <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                    </svg>
                    导入会覆盖当前浏览器已有的收藏数据，请先确认已导出备份，或当前浏览器是空的。
                  </p>
                </div>

                <div>
                  <label className="block text-xs text-text-secondary mb-1.5">粘贴同步字符</label>
                  <textarea
                    ref={textareaRef}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="粘贴以 AKV1: 开头的字符..."
                    className="w-full h-28 px-3 py-2 rounded-lg border border-accent/20 bg-bg-primary text-text-primary text-[11px] font-mono resize-y focus:outline-none focus:border-accent"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={handlePaste}
                    className="px-4 py-2.5 rounded-xl bg-bg-primary border border-accent/30 text-text-primary font-medium text-sm hover:bg-accent/10 transition-colors inline-flex items-center justify-center gap-1.5 flex-shrink-0"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                    粘贴剪贴板
                  </button>
                  <button
                    onClick={handleImport}
                    disabled={!importText.trim()}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-accent text-white font-medium text-sm hover:bg-accent/90 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    导入
                  </button>
                </div>

                {result && (
                  <div className={`rounded-lg px-3 py-2 text-sm flex items-start gap-2 ${
                    result.type === 'ok'
                      ? 'bg-green-50 border border-green-200 text-green-700'
                      : 'bg-red-50 border border-red-200 text-red-600'
                  }`}>
                    <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      {result.type === 'ok'
                        ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />}
                    </svg>
                    {result.text}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SyncModal;
