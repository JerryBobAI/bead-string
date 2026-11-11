/**
 * 存档：localStorage 持久化柜上收藏与音频偏好（v0.7）。
 * 只存数据（词 / 珍稀度 / 珠序列），柜视觉由引擎按存档重建——数据与渲染分离。
 * 隐私模式等场景读写失败静默容错，不阻塞游戏。
 */
import type { BeadSpec } from '../model';

export type ShelfEntry = {
  /** 手链拼的词 */
  word: string;
  /** 珍稀度等级（RARITIES 下标） */
  lv: number;
  /** 珠序列（装饰珠颜色随局随机，重建视觉需要完整序列） */
  specs: BeadSpec[];
};

export type SaveData = {
  shelf: ShelfEntry[];
  /** 柜满溢出的寄存链（柜边挂钩位，v0.8.1）；旧存档无此字段视为空 */
  basket?: ShelfEntry[];
  /** 收纳盒里的链（钩也满后玩家选入；不渲染、不参与合成升级，v0.8.1） */
  boxed?: ShelfEntry[];
  /** 换词排除窗口的词序列（旧 → 新） */
  recentWords: string[];
  /** 音频偏好：true = 开启 */
  audio: { bgm: boolean; sfx: boolean };
};

const KEY = 'bead-string-save-v1';

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (!Array.isArray(d.shelf) || !Array.isArray(d.recentWords)) return null;
    return d;
  } catch {
    return null;
  }
}

export function writeSave(d: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // 静默失败
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 静默失败
  }
}
