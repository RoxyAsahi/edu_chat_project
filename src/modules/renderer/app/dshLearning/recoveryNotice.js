/**
 * One-time notice after the learning record file was found damaged and
 * restored (or restarted). Shown on the review page until the student
 * presses 知道了; the dismissal is keyed by the recovery time so a later
 * recovery shows again.
 */

import { unicoArtHtml } from '../dom/unicoArt.js';

const DISMISS_KEY = 'unistudy.recoveryNoticeSeen.v1';

function formatTime(at) {
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Plain-Chinese text for a recovery record, or '' when there is nothing to say. */
export function describeRecovery(lastRecovery) {
    if (!lastRecovery || typeof lastRecovery !== 'object' || !lastRecovery.at) return '';
    const when = formatTime(lastRecovery.at);
    const prefix = when ? `${when}，` : '';
    if (lastRecovery.restoredFrom) {
        return `${prefix}学习记录文件损坏过，已经从最近的备份恢复。备份之后的少量记录可能没有保存下来。`;
    }
    return `${prefix}学习记录文件损坏过，而且没有找到可用的备份，所以复习记录重新开始了。损坏的文件已另存，没有删除。`;
}

export function shouldShowRecoveryNotice(lastRecovery, storage) {
    if (!describeRecovery(lastRecovery)) return false;
    try {
        return storage?.getItem?.(DISMISS_KEY) !== String(lastRecovery.at);
    } catch (_err) {
        return true;
    }
}

export function dismissRecoveryNotice(lastRecovery, storage) {
    if (!lastRecovery?.at) return;
    try {
        storage?.setItem?.(DISMISS_KEY, String(lastRecovery.at));
    } catch (_err) {
        // Storage unavailable: the notice shows again next time, which is harmless.
    }
}

/** Notice markup for the review page; '' when hidden. `escape` escapes text. */
export function buildRecoveryNoticeMarkup(lastRecovery, storage, escape = (s) => s) {
    if (!shouldShowRecoveryNotice(lastRecovery, storage)) return '';
    return `
        <div class="fsrs-recovery-notice" role="status">
            ${unicoArtHtml('restore', 'xs')}
            <span>${escape(describeRecovery(lastRecovery))}</span>
            <button type="button" class="fsrs-recovery-notice__dismiss" data-fsrs-recovery-dismiss>知道了</button>
        </div>
    `;
}
