/**
 * React UI 层：顾客订单卡（拼词 + 进度）、针槽状态、提示与结算浮层、帮助/设置面板。
 * 只订阅引擎快照，不直接操作 Three.js 对象；
 * 穿珠由点击 3D 珠盘触发，重开通过引擎公共方法下发。
 * window.__beadGame 挂引擎实例，供浏览器验证脚本结算与读状态。
 */
import { CSSProperties, useEffect, useRef, useState } from 'react';
import { BeadSpec, LOOKAHEAD, NEEDLE_CAPACITY, RARITIES, colorHex } from './game/model';
import { type Lang, t, tf, loadLangPref, saveLangPref } from './game/i18n';

/** 单词表条目（设置面板用，来自引擎 getWordbook，释义已按当前语言译好） */
type WordbookEntry = { word: string; meaning: string; lv: number | null };
import { GameEngine, UiSnapshot } from './game/engine/GameEngine';

declare global {
  interface Window {
    __beadGame?: GameEngine;
  }
}

/** 订单位小圆点：字母珠白底黑字、装饰珠色块、前瞻窗口外未知灰点 */
function OrderDot({ spec, isNext }: { spec: BeadSpec | null; isNext: boolean }) {
  const letter = spec?.kind === 'letter' ? spec.char : null;
  const decoColor = spec?.kind === 'deco' ? spec.color : null;
  return (
    <span
      style={{
        width: 20,
        height: 20,
        borderRadius: '50%',
        background: letter ? '#f7f2e8' : decoColor ? colorHex(decoColor) : '#d8d2c4',
        color: '#3a332b',
        fontSize: 11,
        fontWeight: 700,
        lineHeight: '20px',
        textAlign: 'center',
        display: 'inline-block',
        opacity: isNext ? 0.95 : 0.75,
        outline: isNext ? '2px solid #e8a13c' : 'none',
        outlineOffset: 1,
        transform: isNext ? 'scale(1.12)' : 'none',
        transition: 'all 0.2s',
        boxSizing: 'border-box',
        border: letter ? '1px solid rgba(0,0,0,0.15)' : 'none',
      }}
    >
      {letter ?? ''}
    </span>
  );
}

/** 右上角图标按钮统一样式（SVG 线性图标居中） */
const ICON_BTN_STYLE: CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: '50%',
  border: 'none',
  background: 'rgba(60, 48, 36, 0.75)',
  color: '#fff',
  cursor: 'pointer',
  pointerEvents: 'auto',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
};

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [snapshot, setSnapshot] = useState<UiSnapshot | null>(null);
  const [message, setMessage] = useState('');
  const [showHelp, setShowHelp] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [boxPicks, setBoxPicks] = useState<Set<string>>(new Set()); // 收纳浮层勾选（柜+钩满时弹）
  const [swapPick, setSwapPick] = useState<string | null>(null); // 盒内待换出的链（查看浮层交换流程）
  const [wordbook, setWordbook] = useState<WordbookEntry[]>([]);
  const [lang, setLang] = useState<Lang>(() => loadLangPref());
  // 窄屏竖屏拉远后柜投影几乎全屏宽（满柜取证：展签 sx −46~417），左上角也压第二层
  // 展签带（sy≈31±14）——HUD 纵列整体下移到展签带与第一层珠串之间的空隙
  const [narrow, setNarrow] = useState(() => window.innerWidth < 500);
  const startedRef = useRef(false);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 500);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    const engine = new GameEngine(containerRef.current, {
      onSnapshot: setSnapshot,
      onMessage: setMessage,
    });
    engineRef.current = engine;
    engine.setLang(lang); // 引擎初始 'en'，构造后同步偏好语言
    engine.start();
    window.__beadGame = engine;
    return () => {
      window.__beadGame = undefined;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 2400);
    return () => clearTimeout(timer);
  }, [message]);

  const s = snapshot;
  const word = s?.word ?? '';
  const pattern = s?.pattern ?? [];
  const strungCount = s?.strungCount ?? 0;
  const needle = s?.needle ?? [];
  const status = s?.status ?? 'playing';
  const shelfCount = s?.shelfCount ?? 0;
  const audio = s?.audio ?? { bgm: true, sfx: true };

  /** 开始穿珠（首次用户交互）：关浮层 + 启动 BGM（规避自动播放限制）+ 概览飞进玩法特写 */
  const startGame = () => {
    setShowHelp(false);
    setShowSettings(false);
    if (!startedRef.current) {
      startedRef.current = true;
      engineRef.current?.startBgm();
      engineRef.current?.enterPlay();
    }
  };

  /** 切语言：偏好落盘 + 引擎消息/展签重建 + 单词表按新语言刷新 */
  const changeLang = (l: Lang) => {
    setLang(l);
    saveLangPref(l);
    engineRef.current?.setLang(l);
    setWordbook(engineRef.current?.getWordbook() ?? []);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, userSelect: 'none' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />

      {/* 左上角 HUD：订单卡在上、状态条在下（窄屏合并单卡两行）——顶部居中会与柜第二层
          展签/珠串带打架（满 8 条取证 artifacts/hud-conflict-*.png，用户拍板挪左上）。
          订单卡瘦身：只画前瞻 3 珠（窗口外不画，已穿进度看 n/N 数字，原状态条「已穿」
          是重复项删除）——原全 dot 卡最坏 ~480px 超出柜投影左缘外的角落可用宽 ~336px。
          窄屏竖屏拉远后柜投影几乎全屏宽（展签 sx −46~417），上下两条展签带（第二层
          sy≈27-31、第一层 sy≈120-137）之间空隙仅 ~65px 只容一张卡 → 单卡两行 y46~98 */}
      {(() => {
        const wordBits = (
          <>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#8a5a3a', whiteSpace: 'nowrap' }}>
              {tf(t(lang, 'spellWord'), { word })}
            </span>
            {(s?.shelfWords ?? []).includes(word) && (
              <span
                style={{ fontSize: 14, color: '#9b6bb3', lineHeight: 1 }}
                title={t(lang, 'mergeAgain')}
              >
                ✦
              </span>
            )}
            <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              {pattern.slice(strungCount, strungCount + LOOKAHEAD).map((spec, k) => (
                <OrderDot
                  key={strungCount + k}
                  spec={spec}
                  isNext={k === 0 && status === 'playing'}
                />
              ))}
            </span>
            <span style={{ fontSize: 13, color: '#8a5a3a', whiteSpace: 'nowrap' }}>
              <strong>{strungCount}</strong> / {pattern.length}
            </span>
          </>
        );
        const statusBits = (
          <>
            <span>
              {t(lang, 'cabinet')} <strong>{shelfCount}</strong>
            </span>
            {(s?.boxed ?? 0) > 0 && (
              <>
                <span style={{ opacity: 0.4 }}>·</span>
                <span
                  role="button"
                  tabIndex={0}
                  onClick={() => engineRef.current?.openBox()}
                  onKeyDown={(e) => e.key === 'Enter' && engineRef.current?.openBox()}
                  style={{
                    pointerEvents: 'auto',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                  title={t(lang, 'boxTitle')}
                >
                  {t(lang, 'boxTitle')} <strong>{s?.boxed}</strong>
                </span>
              </>
          )}
            <span style={{ opacity: 0.4 }}>·</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {t(lang, 'needleLabel')}
              <span style={{ display: 'inline-flex', gap: 3 }}>
                {Array.from({ length: NEEDLE_CAPACITY }, (_, i) => {
                  const spec = needle[i];
                  const letter = spec?.kind === 'letter' ? spec.char : null;
                  const decoColor = spec?.kind === 'deco' ? spec.color : null;
                  return (
                    <span
                      key={i}
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        background: spec
                          ? letter
                            ? '#f7f2e8'
                            : decoColor
                              ? colorHex(decoColor)
                              : 'rgba(0,0,0,0.08)'
                          : 'rgba(0,0,0,0.08)',
                        color: '#3a332b',
                        fontSize: 8,
                        fontWeight: 700,
                        lineHeight: '12px',
                        textAlign: 'center',
                        border: needle.length >= 1 && i === needle.length ? '1.5px dashed #e8a13c' : '1px solid rgba(0,0,0,0.06)',
                      }}
                    >
                      {letter ?? ''}
                    </span>
                  );
                })}
              </span>
              <strong style={{ marginLeft: 2 }}>{needle.length}</strong> / {NEEDLE_CAPACITY}
            </span>
          </>
        );
        const pill = {
          background: 'rgba(255, 252, 246, 0.9)',
          boxShadow: '0 2px 8px rgba(90, 60, 30, 0.12)',
          pointerEvents: 'none',
        } as const;
        if (narrow) {
          return (
            <div
              style={{
                position: 'absolute',
                top: 46,
                left: 12,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
                borderRadius: 14,
                padding: '6px 12px',
                fontSize: 13,
                ...pill,
              }}
            >
              <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>{wordBits}</span>
              <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>{statusBits}</span>
            </div>
          );
        }
        return (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 12,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 8,
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                borderRadius: 14,
                padding: '8px 12px',
                ...pill,
              }}
            >
              {wordBits}
            </div>
            <div
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                borderRadius: 12,
                padding: '5px 12px',
                fontSize: 13,
                ...pill,
              }}
            >
              {statusBits}
            </div>
          </div>
        );
      })()}

      {/* 提示消息 */}
      {message && (
        <div
          style={{
            position: 'absolute',
            top: narrow ? 130 : 110,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(60, 48, 36, 0.85)',
            color: '#fff',
            padding: '8px 16px',
            borderRadius: 10,
            fontSize: 14,
            pointerEvents: 'none',
            maxWidth: '80%',
            textAlign: 'center',
            zIndex: 20,
          }}
        >
          {message}
        </div>
      )}

      {/* 帮助浮层 */}
      {showHelp && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(60, 48, 36, 0.94)',
            color: '#f5efe4',
            padding: '22px 26px',
            borderRadius: 14,
            fontSize: 14,
            lineHeight: 1.8,
            maxWidth: 380,
            width: 'calc(100% - 32px)',
            boxSizing: 'border-box',
            maxHeight: '82vh',
            overflowY: 'auto',
            pointerEvents: 'auto',
            zIndex: 30,
          }}
        >
          <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 10 }}>
            {t(lang, 'appTitle')}
          </div>
          <Section title={t(lang, 'howToPlay')}>
            <span dangerouslySetInnerHTML={{ __html: t(lang, 'helpHow') }} />
          </Section>
          <Section title={t(lang, 'watchOut')}>
            <span dangerouslySetInnerHTML={{ __html: t(lang, 'helpCare') }} />
          </Section>
          <Section title={t(lang, 'collectMerge')}>
            <span dangerouslySetInnerHTML={{ __html: t(lang, 'helpMerge') }} />
          </Section>
          <button
            onClick={startGame}
            style={{
              marginTop: 12,
              width: '100%',
              padding: '10px 0',
              border: 'none',
              borderRadius: 10,
              background: '#d98a5f',
              color: '#fff',
              fontSize: 15,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {startedRef.current ? t(lang, 'resume') : t(lang, 'start')}
          </button>
          <div style={{ marginTop: 8, fontSize: 12, opacity: 0.55, textAlign: 'center' }}>
            {t(lang, 'dragHint')}
          </div>
        </div>
      )}

      {/* 说明书（左）+ 设置（右）图标按钮 */}
      {!showHelp && !showSettings && (
        <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', gap: 8, zIndex: 20 }}>
          <button
            onClick={() => setShowHelp(true)}
            title={t(lang, 'howToPlayTitle')}
            style={{ ...ICON_BTN_STYLE }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
          </button>
          <button
            onClick={() => {
              setWordbook(engineRef.current?.getWordbook() ?? []); // 打开面板时取最新单词表
              setShowSettings(true);
            }}
            title={t(lang, 'settingsTitle')}
            style={{ ...ICON_BTN_STYLE }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      )}

      {/* 设置面板：声音开关 + 重置进度 */}
      {showSettings && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(60, 48, 36, 0.94)',
            color: '#f5efe4',
            padding: '20px 24px',
            borderRadius: 14,
            fontSize: 14,
            lineHeight: 1.8,
            width: 'calc(100% - 32px)',
            maxWidth: 320,
            boxSizing: 'border-box',
            pointerEvents: 'auto',
            zIndex: 30,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{t(lang, 'settingsTitle')}</div>
          {(
            [
              [t(lang, 'bgm'), audio.bgm, (v: boolean) => engineRef.current?.setBgmMuted(!v)],
              [t(lang, 'sfx'), audio.sfx, (v: boolean) => engineRef.current?.setSfxMuted(!v)],
            ] as const
          ).map(([label, on, set]) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0' }}>
              <span>{label}</span>
              <button
                onClick={() => set(!on)}
                style={{
                  width: 52,
                  padding: '3px 0',
                  borderRadius: 999,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: on ? '#fff' : 'rgba(245, 239, 228, 0.55)',
                  background: on ? '#d98a5f' : 'rgba(255, 255, 255, 0.16)',
                }}
              >
                {on ? t(lang, 'on') : t(lang, 'off')}
              </button>
            </div>
          ))}
          {/* 语言切换：默认随浏览器环境（海外平台默认英语），玩家可手动换 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0' }}>
            <span>{t(lang, 'language')}</span>
            <span style={{ display: 'inline-flex', gap: 6 }}>
              {(['en', 'zh'] as Lang[]).map((l) => (
                <button
                  key={l}
                  onClick={() => changeLang(l)}
                  style={{
                    width: 52,
                    padding: '3px 0',
                    borderRadius: 999,
                    border: 'none',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: lang === l ? '#fff' : 'rgba(245, 239, 228, 0.55)',
                    background: lang === l ? '#d98a5f' : 'rgba(255, 255, 255, 0.16)',
                  }}
                >
                  {l === 'en' ? 'EN' : '中文'}
                </button>
              ))}
            </span>
          </div>
          {/* 单词表：柜上展签词义汇总（家长查看孩子学了哪些词，跟随当前语言） */}
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
              {tf(t(lang, 'wordList'), { count: String(wordbook.length) })}
            </div>
            <div
              style={{
                maxHeight: 190,
                overflowY: 'auto',
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: 10,
                padding: '4px 10px',
              }}
            >
              {wordbook.map(({ word, meaning, lv }) => (
                <div
                  key={word}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    lineHeight: 1.9,
                    opacity: lv === null ? 0.62 : 1,
                  }}
                >
                  <span style={{ fontWeight: 700, width: 58 }}>{word}</span>
                  <span style={{ flex: 1 }}>{meaning}</span>
                  {lv !== null && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: RARITIES[lv].ropeHex,
                        }}
                      />
                      {RARITIES[lv].name[lang]}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, opacity: 0.55, marginTop: 2 }}>
              {t(lang, 'wordListHint')}
            </div>
          </div>
          <button
            onClick={() => {
              engineRef.current?.resetProgress();
              setShowSettings(false);
            }}
            style={{
              marginTop: 12,
              width: '100%',
              padding: '9px 0',
              border: 'none',
              borderRadius: 10,
              background: '#b2543f',
              color: '#fff',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t(lang, 'resetProgress')}
          </button>
          <button
            onClick={startGame}
            style={{
              marginTop: 8,
              width: '100%',
              padding: '9px 0',
              border: 'none',
              borderRadius: 10,
              background: 'rgba(255, 255, 255, 0.16)',
              color: '#f5efe4',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t(lang, 'back')}
          </button>
        </div>
      )}

      {/* 收纳盒浮层：柜+钩都满 → 挂柜暂缓，玩家选展示链收进盒腾位（盒内链不再升级） */}
      {s?.awaitBoxing && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(60, 48, 36, 0.94)',
            color: '#f5efe4',
            padding: '18px 20px',
            borderRadius: 14,
            fontSize: 14,
            lineHeight: 1.6,
            width: 'calc(100% - 32px)',
            maxWidth: 340,
            maxHeight: '78%',
            overflowY: 'auto',
            boxSizing: 'border-box',
            pointerEvents: 'auto',
            zIndex: 31,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>{t(lang, 'boxTitle')}</div>
          <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 8 }}>{t(lang, 'boxPrompt')}</div>
          {engineRef.current?.boxingList().map((it) => (
            <label key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={boxPicks.has(it.key)}
                onChange={() =>
                  setBoxPicks((prev) => {
                    const nx = new Set(prev);
                    if (nx.has(it.key)) nx.delete(it.key);
                    else nx.add(it.key);
                    return nx;
                  })
                }
              />
              <span style={{ flex: 1 }}>{it.word}</span>
              <span style={{ fontSize: 11, opacity: 0.6 }}>
                {it.where === 'shelf' ? t(lang, 'boxWhereShelf') : t(lang, 'boxWhereHook')}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: RARITIES[it.lv].ropeHex }} />
                {RARITIES[it.lv].name[lang]}
              </span>
            </label>
          ))}
          <button
            disabled={boxPicks.size === 0}
            onClick={() => {
              engineRef.current?.confirmBoxing([...boxPicks]);
              setBoxPicks(new Set());
            }}
            style={{
              marginTop: 10,
              width: '100%',
              padding: '9px 0',
              border: 'none',
              borderRadius: 10,
              background: boxPicks.size === 0 ? 'rgba(255,255,255,0.1)' : '#d98a5f',
              color: '#fff',
              fontSize: 14,
              fontWeight: 600,
              cursor: boxPicks.size === 0 ? 'default' : 'pointer',
              opacity: boxPicks.size === 0 ? 0.5 : 1,
            }}
          >
            {t(lang, 'boxConfirm')}
          </button>
          <button
            onClick={() => {
              engineRef.current?.cancelBoxing();
              setBoxPicks(new Set());
            }}
            style={{
              marginTop: 8,
              width: '100%',
              padding: '9px 0',
              border: 'none',
              borderRadius: 10,
              background: 'rgba(255, 255, 255, 0.16)',
              color: '#f5efe4',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t(lang, 'boxCancel')}
          </button>
        </div>
      )}

      {/* 收纳盒查看浮层：点桌面收纳盒道具打开，盒内手链只读展示（不参与合成=不可升级） */}
      {s?.boxOpen && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(60, 48, 36, 0.94)',
            color: '#f5efe4',
            padding: '18px 20px',
            borderRadius: 14,
            fontSize: 14,
            lineHeight: 1.6,
            width: 'calc(100% - 32px)',
            maxWidth: 340,
            maxHeight: '78%',
            overflowY: 'auto',
            boxSizing: 'border-box',
            pointerEvents: 'auto',
            zIndex: 31,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{t(lang, 'boxTitle')}</div>
          {(engineRef.current?.boxedList().length ?? 0) === 0 ? (
            <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 8 }}>{t(lang, 'boxEmpty')}</div>
          ) : swapPick === null ? (
            engineRef.current?.boxedList().map((it) => (
              <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0' }}>
                <span style={{ flex: 1 }}>{it.word}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: RARITIES[it.lv].ropeHex }} />
                  {RARITIES[it.lv].name[lang]}
                </span>
                <button
                  title={t(lang, 'boxSwapHint')}
                  onClick={() => setSwapPick(it.key)}
                  style={{
                    border: 'none',
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.16)',
                    color: '#f5efe4',
                    width: 28,
                    height: 24,
                    fontSize: 14,
                    cursor: 'pointer',
                    lineHeight: 1,
                  }}
                >
                  {t(lang, 'boxSwap')}
                </button>
              </div>
            ))
          ) : (
            <>
              <div style={{ fontSize: 12, opacity: 0.85, marginBottom: 4 }}>{t(lang, 'boxSwapHint')}</div>
              {engineRef.current?.boxingList().map((it) => (
                <div
                  key={it.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    engineRef.current?.swapBoxed(Number(swapPick), it.key);
                    setSwapPick(null);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '5px 6px',
                    borderRadius: 8,
                    cursor: 'pointer',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.12)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <span style={{ flex: 1 }}>{it.word}</span>
                  <span style={{ fontSize: 11, opacity: 0.6 }}>
                    {it.where === 'shelf' ? t(lang, 'boxWhereShelf') : t(lang, 'boxWhereHook')}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: RARITIES[it.lv].ropeHex }} />
                    {RARITIES[it.lv].name[lang]}
                  </span>
                </div>
              ))}
              <button
                onClick={() => setSwapPick(null)}
                style={{
                  marginTop: 8,
                  width: '100%',
                  padding: '8px 0',
                  border: 'none',
                  borderRadius: 10,
                  background: 'rgba(255, 255, 255, 0.16)',
                  color: '#f5efe4',
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {t(lang, 'boxCancel')}
              </button>
            </>
          )}
          <button
            onClick={() => {
              engineRef.current?.closeBox();
              setSwapPick(null);
            }}
            style={{
              marginTop: 10,
              width: '100%',
              padding: '9px 0',
              border: 'none',
              borderRadius: 10,
              background: 'rgba(255, 255, 255, 0.16)',
              color: '#f5efe4',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t(lang, 'boxClose')}
          </button>
        </div>
      )}

      {/* 结算浮层：失败弹中央；done 走镜头仪式（浮层会挡特写），只留角落跳过按钮 */}
      {status === 'failed' && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(60, 48, 36, 0.94)',
            color: '#f5efe4',
            padding: '26px 32px',
            borderRadius: 16,
            textAlign: 'center',
            maxWidth: 320,
            width: 'calc(100% - 48px)',
            boxSizing: 'border-box',
            pointerEvents: 'auto',
            zIndex: 30,
          }}
        >
          <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>{t(lang, 'needleFullTitle')}</div>
          <div style={{ opacity: 0.85, marginBottom: 16 }}>{t(lang, 'needleFullBody')}</div>
          <button
            onClick={() => engineRef.current?.reset()}
            style={{
              width: '100%',
              padding: '10px 0',
              border: 'none',
              borderRadius: 10,
              background: '#d98a5f',
              color: '#fff',
              fontSize: 15,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t(lang, 'tryAgain')}
          </button>
        </div>
      )}
      {status === 'done' && (() => {
        const hanging = (s?.finale ?? 'idle') === 'hanging';
        const pos = s?.hangBtnPos ?? null;
        const anchor = pos
          ? { left: pos.x, top: pos.y + 12, transform: 'translate(-50%, 0)' } // 就近贴着展示圆盘前缘
          : { right: 18, bottom: 18 };
        return (
          <button
            onClick={() => engineRef.current?.hangShowcase()}
            style={{
              position: 'absolute',
              ...anchor,
              padding: '10px 20px',
              border: 'none',
              borderRadius: 999,
              background: '#d98a5f',
              color: '#fff',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 3px 10px rgba(90, 60, 30, 0.25)',
              pointerEvents: hanging ? 'none' : 'auto',
              opacity: hanging ? 0 : 1,
              transition: 'opacity 0.35s ease, left 0.25s ease, top 0.25s ease',
              zIndex: 30,
            }}
          >
            {t(lang, 'hangUp')}
          </button>
        );
      })()}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontWeight: 700, color: '#ffd97a', marginBottom: 2 }}>{title}</div>
      <div style={{ opacity: 0.92 }}>{children}</div>
    </div>
  );
}
