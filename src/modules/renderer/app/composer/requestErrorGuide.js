/**
 * 请求失败时，在出错的那条回复下面放一张中文引导卡：说清楚是哪一类问题，
 * 并给出「去设置」按钮。只处理学生自己能修的几类（没配模型、密钥不对、超时、
 * 网络断开）；其他错误仍只走原来的提示条。
 */

const GUIDES = Object.freeze({
    'no-model': {
        title: '还没有接好模型服务',
        hint: '先到设置里填好模型服务的地址和 API Key，再回来重新发送。',
        action: '去设置',
    },
    auth: {
        title: 'API Key 不对或已失效',
        hint: '模型服务拒绝了这个密钥。请到设置里换一个有效的 API Key，或换一个服务。',
        action: '去设置',
    },
    quota: {
        title: '额度用完了或请求太频繁',
        hint: '稍等一会儿再试；如果一直这样，请到设置里换一个密钥或备用模型。',
        action: '去设置',
    },
    timeout: {
        title: '模型太久没有回应',
        hint: '可能是网络慢或服务繁忙。可以稍后重发，或到设置里换一个更快的模型。',
        action: '去设置',
    },
    network: {
        title: '连不上模型服务',
        hint: '请检查网络是否正常、服务地址有没有填错；也可以到设置里切换备用模型。',
        action: '去设置',
    },
});

// 设置类问题配“调设置”的 Unico，连不上/超时配“拔了网线”的 Unico。
// 这个文件也会被测试以 data: 地址加载，所以直接写图片路径，不引用 unicoArt.js。
const GUIDE_ART_BASE = '../assets/illustrations/unico/';

export function guideArtScene(kind) {
    return kind === 'network' || kind === 'timeout' ? 'offline' : 'settings';
}

function text(value) {
    return typeof value === 'string' ? value : (value?.message ? String(value.message) : String(value || ''));
}

/**
 * classifyRequestError(error, { timedOut }) -> 'no-model' | 'auth' | 'quota' | 'timeout' | 'network' | ''
 */
export function classifyRequestError(error, { timedOut = false, offline = false } = {}) {
    const raw = text(error).trim();
    if (/(endpoint|服务地址|接口地址).{0,12}未配置|未配置.{0,12}(模型|服务)|no model|model.{0,10}not configured|请先在设置中配置模型/i.test(raw)) {
        return 'no-model';
    }
    if (/HTTP 40[13]\b|invalid[_ ]api[_ ]?key|incorrect api key|unauthori[sz]ed|authentication|api key.{0,20}(missing|invalid|required)|密钥(无效|错误)|鉴权失败/i.test(raw)) {
        return 'auth';
    }
    if (/HTTP 429\b|rate.?limit|quota|insufficient[_ ]balance|余额不足|额度/i.test(raw)) {
        return 'quota';
    }
    if (timedOut || /timed? ?out|timeout|响应超时|超时/i.test(raw)) {
        return 'timeout';
    }
    if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|fetch failed|network|getaddrinfo|socket hang up|网络连接意外断开|暂时不可达|网关暂时不可用/i.test(raw)) {
        return 'network';
    }
    // 系统报告已断网时，说不清的错误也按“连不上”处理。
    return offline ? 'network' : '';
}

/** 连不上或超时的时候，本机的复习卡照样能做。 */
export function canReviewOffline(kind) {
    return kind === 'network' || kind === 'timeout';
}

/**
 * 在引导卡里加一行“先离线复习 N 张”。N 不大于 0 或已经有这一行时什么都不做。
 */
export function appendOfflineReviewOffer(card, { count, onOpen, documentObj } = {}) {
    const n = Math.floor(Number(count) || 0);
    if (!card || n <= 0 || typeof onOpen !== 'function') return null;
    if (card.querySelector('.request-error-guide__offline')) return null;
    const doc = documentObj || card.ownerDocument;
    if (!doc) return null;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'request-error-guide__offline';
    button.textContent = `先离线复习 ${n} 张`;
    button.title = '复习卡存在本机，不用联网也能做';
    button.addEventListener('click', () => onOpen(button));
    const body = card.querySelector('.request-error-guide__body') || card;
    body.appendChild(button);
    return button;
}

export function describeRequestError(error, options = {}) {
    const kind = classifyRequestError(error, options);
    return kind ? { kind, ...GUIDES[kind] } : null;
}

/**
 * 把引导卡放到 messageId 那条回复里。找不到消息或不属于可引导的错误时什么都不做。
 * onOpenSettings(trigger) 由调用方接到设置页的「模型服务」分区。
 */
export function showRequestErrorGuide({
    container,
    messageId,
    error,
    timedOut = false,
    offline = false,
    onOpenSettings,
    getDueReviewCount,
    onOfflineReview,
    documentObj,
} = {}) {
    const guide = describeRequestError(error, { timedOut, offline });
    if (!guide || !container || !messageId) return null;
    const doc = documentObj || container.ownerDocument;
    const item = Array.from(container.querySelectorAll('.message-item[data-message-id]'))
        .find((node) => node.dataset.messageId === String(messageId));
    if (!item || !doc) return null;
    item.querySelector('.request-error-guide')?.remove();

    const card = doc.createElement('div');
    card.className = 'request-error-guide';
    card.dataset.kind = guide.kind;
    card.setAttribute('role', 'note');

    const art = doc.createElement('img');
    art.className = 'unico-art unico-art--xs request-error-guide__art';
    art.src = `${GUIDE_ART_BASE}${guideArtScene(guide.kind)}.webp`;
    art.alt = '';
    art.setAttribute('aria-hidden', 'true');
    art.draggable = false;

    const body = doc.createElement('div');
    body.className = 'request-error-guide__body';
    const title = doc.createElement('div');
    title.className = 'request-error-guide__title';
    title.textContent = guide.title;
    const hint = doc.createElement('div');
    hint.className = 'request-error-guide__hint';
    hint.textContent = guide.hint;
    body.append(title, hint);

    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'request-error-guide__action';
    button.textContent = guide.action;
    button.addEventListener('click', () => {
        onOpenSettings?.(button);
    });

    card.append(art, body, button);
    const content = item.querySelector('.md-content');
    if (content?.parentNode) {
        content.parentNode.insertBefore(card, content.nextSibling);
    } else {
        item.appendChild(card);
    }
    if (canReviewOffline(guide.kind) && typeof getDueReviewCount === 'function' && typeof onOfflineReview === 'function') {
        card.offlineReviewReady = Promise.resolve()
            .then(() => getDueReviewCount())
            .then((count) => appendOfflineReviewOffer(card, { count, onOpen: onOfflineReview, documentObj: doc }))
            .catch(() => null);
    }
    return card;
}
