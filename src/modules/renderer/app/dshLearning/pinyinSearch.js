/**
 * Zero-dependency Chinese Pinyin Initials & Tiered Command Search Scorer.
 *
 * Inspired by DeepStudent's command palette pinyin/initials matching, while fixing
 * the prefix-vs-substring ordering bug (startsWith is checked BEFORE includes).
 * Combines a deterministic high-frequency polyphone/education character map with
 * GB2312 zh-CN collator boundary anchors so both Electron and Node environments
 * resolve Chinese initials reliably with zero external packages.
 */

const PINYIN_BOUNDARY_LETTERS = 'abcdefghjklmnopqrstwxyz';
const PINYIN_BOUNDARY_CHARS = '阿芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝';

// Explicit initial map for common polyphones and high-frequency UniStudy UI/subject characters
// (ensures deterministic initials even on minimal ICU builds or polyphonic characters like 调/行/重/长/数/解/乐).
const EXPLICIT_INITIALS = Object.freeze({
    // Common UI & learning verbs/nouns
    思: 's', 维: 'w', 导: 'd', 图: 't', 大: 'd', 纲: 'g', 背: 'b', 诵: 's',
    作: 'z', 文: 'w', 批: 'p', 改: 'g', 润: 'r', 色: 's', 提: 't', 升: 's',
    闭: 'b', 卷: 'j', 自: 'z', 测: 'c', 复: 'f', 习: 'x', 计: 'j', 划: 'h',
    无: 'w', 痕: 'h', 模: 'm', 式: 's', 隐: 'y', 私: 's', 记: 'j', 忆: 'y',
    联: 'l', 想: 'x', 草: 'c', 稿: 'g', 白: 'b', 板: 'b', 费: 'f', 曼: 'm',
    讲: 'j', 给: 'g', 我: 'w', 听: 't', 概: 'g', 览: 'l', 考: 'k', 前: 'q',
    速: 's', 查: 'c', 分: 'f', 节: 'j', 学: 'x', 伴: 'b', 读: 'd', 专: 'z',
    注: 'z', 时: 's', 目: 'm', 标: 'b', 引: 'y', 先: 'x', 列: 'l', 摸: 'm',
    底: 'd', 问: 'w', 科: 'k', 法: 'f', 教: 'j', 研: 'y', 会: 'h', 诊: 'z',
    动: 'd', 手: 's', 实: 's', 验: 'y', 课: 'k', 预: 'y', 后: 'h', 盘: 'p',
    出: 'c', 义: 'y', 整: 'z', 理: 'l', 对: 'd', 话: 'h', 从: 'c', 这: 'z',
    里: 'l', 另: 'l', 开: 'k', 运: 'y', 行: 'x', 录: 'l', 快: 'k', 捷: 'j',
    键: 'j', 闪: 's', 卡: 'k', 笔: 'b', 资: 'z', 料: 'l', 题: 't', 桌: 'z',
    宠: 'c', 设: 's', 置: 'z', 主: 'z', 浅: 'q', 深: 's', 搜: 's', 索: 's',
    新: 'x', 今: 'j', 天: 't', 始: 's', 错: 'c', 集: 'j', 语: 'y', 数: 's',
    英: 'y', 物: 'w', 化: 'h', 生: 's', 历: 'l', 史: 's', 地: 'd', 政: 'z',
    治: 'z', 音: 'y', 乐: 'y', 美: 'm', 术: 's', 信: 'x', 息: 'x', 技: 'j',
    // Common polyphones
    长: 'c', 重: 'c', 调: 't', 解: 'j', 参: 'c', 差: 'c', 藏: 'c', 朝: 'c',
    乘: 'c', 称: 'c', 传: 'c', 创: 'c', 单: 'd', 当: 'd', 倒: 'd', 得: 'd',
    度: 'd', 恶: 'e', 发: 'f', 干: 'g', 供: 'g', 观: 'g', 广: 'g', 还: 'h',
    好: 'h', 号: 'h', 和: 'h', 横: 'h', 划: 'h', 假: 'j', 间: 'j', 将: 'j',
    降: 'j', 觉: 'j', 校: 'x', 结: 'j', 禁: 'j', 尽: 'j', 劲: 'j', 圈: 'q',
    空: 'k', 落: 'l', 率: 'l', 露: 'l', 没: 'm', 秘: 'm', 难: 'n', 宁: 'n',
    切: 'q', 强: 'q', 曲: 'q', 任: 'r', 散: 's', 丧: 's', 少: 's', 舍: 's',
    省: 's', 盛: 's', 识: 's', 似: 's', 宿: 's', 弹: 't', 提: 't', 统: 't',
    为: 'w', 系: 'x', 相: 'x', 兴: 'x', 削: 'x', 血: 'x', 要: 'y', 应: 'y',
    与: 'y', 载: 'z', 脏: 'z', 择: 'z', 曾: 'z', 扎: 'z', 占: 'z', 涨: 'z',
    着: 'z', 正: 'z', 只: 'z', 中: 'z', 种: 'z', 转: 'z', 综: 'z', 钻: 'z',
});

let zhCollator = null;
try {
    zhCollator = new Intl.Collator('zh-CN');
} catch (_err) {
    zhCollator = null;
}

const initialsCache = new Map();

function getCharPinyinInitial(ch) {
    if (!ch) return '';
    if (/[a-zA-Z0-9]/.test(ch)) return ch.toLowerCase();
    if (EXPLICIT_INITIALS[ch]) return EXPLICIT_INITIALS[ch];
    const code = ch.charCodeAt(0);
    if (code < 0x4e00 || code > 0x9fff) return '';
    if (!zhCollator) return '';
    // Binary/linear search across GB2312 boundary anchors
    let idx = -1;
    for (let i = 0; i < PINYIN_BOUNDARY_CHARS.length; i += 1) {
        if (zhCollator.compare(ch, PINYIN_BOUNDARY_CHARS[i]) >= 0) {
            idx = i;
        } else {
            break;
        }
    }
    return idx >= 0 ? PINYIN_BOUNDARY_LETTERS[idx] : '';
}

/**
 * Convert a mixed Chinese/English string into its lowercase pinyin initials string.
 * Example: "思维导图" -> "swdt", "作文批改" -> "zwpg", "Ctrl+K" -> "ctrlk".
 */
export function toPinyinInitials(text = '') {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const cached = initialsCache.get(raw);
    if (cached !== undefined) return cached;

    let out = '';
    for (const ch of raw) {
        out += getCharPinyinInitial(ch);
    }
    if (initialsCache.size > 500) {
        initialsCache.clear();
    }
    initialsCache.set(raw, out);
    return out;
}

function isOrderedSubsequence(needle, haystack) {
    if (!needle || !haystack || needle.length > haystack.length) return -1;
    let j = 0;
    let firstHit = -1;
    for (let i = 0; i < haystack.length && j < needle.length; i += 1) {
        if (haystack[i] === needle[j]) {
            if (firstHit === -1) firstHit = i;
            j += 1;
        }
    }
    return j === needle.length ? firstHit : -1;
}

function scoreSingleField(q, compactQ, rawText, isPrimary) {
    const text = String(rawText || '').trim().toLowerCase();
    if (!text) return 0;

    if (text === q) return isPrimary ? 100 : 72;
    if (text.startsWith(q)) return isPrimary ? 88 : 64;

    // Word/slash/space boundary match
    const boundaryIdx = text.indexOf(q);
    if (boundaryIdx > 0) {
        const prev = text[boundaryIdx - 1];
        if (/[\s/\-_·「【(（]/.test(prev)) {
            return isPrimary ? 82 : 58;
        }
        return isPrimary ? 72 : 50;
    }

    // Pinyin initials match (ONLY when query is ASCII letters/digits)
    if (compactQ && /^[a-z0-9]+$/.test(compactQ)) {
        const initials = toPinyinInitials(text);
        if (initials) {
            // Check startsWith BEFORE includes (fixes DeepStudent 55-vs-58 inversion bug!)
            if (initials === compactQ) return isPrimary ? 78 : 54;
            if (initials.startsWith(compactQ)) return isPrimary ? 66 : 46;
            if (initials.includes(compactQ)) return isPrimary ? 58 : 40;
            const subPos = isOrderedSubsequence(compactQ, initials);
            if (subPos >= 0) return isPrimary ? Math.max(30, 44 - subPos) : Math.max(20, 32 - subPos);
        }
    }

    // Direct fuzzy subsequence on text
    const directSub = isOrderedSubsequence(compactQ || q, text.replace(/\s+/g, ''));
    if (directSub >= 0) {
        return isPrimary ? Math.max(24, 38 - directSub) : Math.max(14, 24 - directSub);
    }

    return 0;
}

/**
 * Score a command palette candidate against a user query.
 * Returns 0 when unmatched, or a positive relevance score up to 100.
 */
export function scoreCommandMatch(query = '', primaryFields = [], secondaryFields = []) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return 1;
    const compactQ = q.replace(/[\s/+\-_]+/g, '');
    let best = 0;

    for (const f of primaryFields) {
        const s = scoreSingleField(q, compactQ, f, true);
        if (s > best) best = s;
    }
    for (const f of secondaryFields) {
        const s = scoreSingleField(q, compactQ, f, false);
        if (s > best) best = s;
    }
    return best;
}
