/**
 * 首次使用引导：在空对话页告诉新同学三件事——先接好模型服务、再放资料、然后开始学。
 * 纯逻辑 + HTML 字符串构建，不读写 document/window，便于 JSDOM 与 node:test 直接单测。
 */

import { buildProfileChipsHtml } from './onboardingProfile.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

export const FIRST_RUN_GUIDE_DISMISS_KEY = 'unistudy.firstRunGuide.dismissed';

const LOCAL_HOST_PATTERN = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\]|::1|[^.]+\.local)$/i;

function text(value) {
    return typeof value === 'string' ? value.trim() : '';
}

export function isLocalModelEndpoint(endpoint = '') {
    const raw = text(endpoint);
    if (!raw) return false;
    try {
        return LOCAL_HOST_PATTERN.test(new URL(raw).hostname);
    } catch (_error) {
        return false;
    }
}

/**
 * 判断聊天模型是否已经可用：需要服务地址、默认模型，以及 API Key（本机服务可免 Key）。
 * 返回 { ready, missing }，missing 取值 'endpoint' | 'model' | 'key' | ''。
 */
export function getChatModelReadiness(settings = {}) {
    const endpoint = text(settings?.chatEndpoint);
    if (!endpoint) return { ready: false, missing: 'endpoint' };
    if (!text(settings?.defaultModel)) return { ready: false, missing: 'model' };
    if (!text(settings?.chatApiKey) && !isLocalModelEndpoint(endpoint)) {
        return { ready: false, missing: 'key' };
    }
    return { ready: true, missing: '' };
}

/**
 * 从设置里找出「默认对话模型」所在的服务商，供一键测试连接使用。
 * 返回 { provider, modelId } 或 null。
 */
export function resolveChatDefaultProvider(settings = {}) {
    const service = settings?.modelService;
    const providers = Array.isArray(service?.providers) ? service.providers : [];
    const ref = service?.defaults?.chat || null;
    const modelId = text(ref?.modelId) || text(settings?.defaultModel);
    const provider = (ref?.providerId && providers.find((item) => item?.id === ref.providerId))
        || providers.find((item) => item?.enabled !== false && Array.isArray(item?.models)
            && item.models.some((model) => model?.id === modelId))
        || null;
    if (!provider || !modelId) return null;
    return { provider, modelId };
}

const MAX_REASON_CHARS = 120;

/**
 * 上游有时直接回一整页 HTML（网关拦截、地址填错），不能原样塞进界面。
 */
export function summarizeCheckError(error) {
    const raw = text(typeof error === 'string' ? error : error?.message);
    if (!raw) return '未能完成连接检测。';
    if (/<!doctype html|<html[\s>]/i.test(raw)) {
        return '服务返回了一个网页而不是接口响应，可能是地址填错或服务已停用。';
    }
    const plain = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!plain) return '未能完成连接检测。';
    const clipped = plain.length > MAX_REASON_CHARS ? `${plain.slice(0, MAX_REASON_CHARS)}…` : plain;
    return /[。.!！?？…]$/.test(clipped) ? clipped : `${clipped}。`;
}

/**
 * 把连接检测结果翻译成引导卡上的一句话。
 */
export function describeConnectionCheck(result) {
    if (result?.success) {
        const latency = Number(result.latencyMs) > 0 ? `，约 ${Math.round(Number(result.latencyMs))} ms` : '';
        return { tone: 'ready', message: `连接正常${latency}，可以开始学习了。` };
    }
    const reason = summarizeCheckError(result?.error);
    return { tone: 'pending', message: `连接失败：${reason}请到设置里换成你自己的 API Key 或服务地址。` };
}

export function isFirstRunGuideDismissed(storage) {
    try {
        return storage?.getItem?.(FIRST_RUN_GUIDE_DISMISS_KEY) === '1';
    } catch (_error) {
        return false;
    }
}

export function dismissFirstRunGuide(storage) {
    try {
        storage?.setItem?.(FIRST_RUN_GUIDE_DISMISS_KEY, '1');
    } catch (_error) {
        // 存储不可用时只在本次界面里隐藏。
    }
}

/**
 * 模型没接好时一定显示（不可关闭）；接好后只在用户没关掉前显示。
 */
export function shouldShowFirstRunGuide({ readiness, dismissed }) {
    if (!readiness?.ready) return true;
    return !dismissed;
}

const MISSING_HINT = {
    endpoint: '还没有可用的模型服务。',
    model: '模型服务已添加，但还没选默认对话模型。',
    key: '还没有填写 API Key，AI 暂时无法回答。',
};

export function buildFirstRunGuideHtml({ readiness = { ready: false, missing: 'endpoint' }, canCheck = false, profile = null } = {}) {
    const ready = Boolean(readiness?.ready);
    const stepOneStatus = ready
        ? '<span class="first-run-guide__status is-ready" data-first-run-status aria-live="polite">已填好，可点「测试连接」确认能用</span>'
        : `<span class="first-run-guide__status is-pending" data-first-run-status aria-live="polite">${MISSING_HINT[readiness?.missing] || MISSING_HINT.endpoint}</span>`;
    const checkBtn = ready && canCheck
        ? '<button type="button" class="first-run-guide__action" data-first-run-action="check">测试连接</button>'
        : '';
    const dismissBtn = ready
        ? '<button type="button" class="first-run-guide__dismiss" data-first-run-action="dismiss" aria-label="关闭新手引导">知道了</button>'
        : '';
    return `<section class="first-run-guide${ready ? ' is-ready' : ''}" data-first-run-guide aria-label="新手三步上手">
  <div class="first-run-guide__head">
    <span class="first-run-guide__hello">${unicoArtHtml('welcome', 'sm')}<strong class="first-run-guide__title">三步开始学习</strong></span>
    ${dismissBtn}
  </div>
  <ol class="first-run-guide__steps">
    <li class="first-run-guide__step${ready ? ' is-done' : ' is-current'}">
      <div class="first-run-guide__step-body">
        <span class="first-run-guide__step-title">接好模型服务</span>
        <span class="first-run-guide__step-desc">在「设置 → 模型服务」里添加服务商，填入 API Key 并选默认模型。DeepSeek 或任何 OpenAI 兼容的服务都可以。</span>
        ${stepOneStatus}
      </div>
      <div class="first-run-guide__actions">
        ${checkBtn}
        <button type="button" class="first-run-guide__action${ready ? '' : ' is-primary'}" data-first-run-action="settings">${ready ? '查看设置' : '去设置'}</button>
      </div>
    </li>
    <li class="first-run-guide__step">
      <div class="first-run-guide__step-body">
        <span class="first-run-guide__step-title">放入学习资料（可选）</span>
        <span class="first-run-guide__step-desc">课本、讲义、PDF 或图片都行，AI 会据此回答并标注出处。</span>
      </div>
      <button type="button" class="first-run-guide__action" data-first-run-action="upload">上传资料</button>
    </li>
    <li class="first-run-guide__step">
      <div class="first-run-guide__step-body">
        <span class="first-run-guide__step-title">先测一测，再开始学</span>
        <span class="first-run-guide__step-desc">几道小题摸清你的起点，之后的讲解会按你的水平来。选一下年级和科目，题目会更贴近你。</span>
        ${buildProfileChipsHtml(profile || {})}
      </div>
      <button type="button" class="first-run-guide__action" data-first-run-action="pretest"${ready ? '' : ' disabled title="请先接好模型服务"'}>开始</button>
    </li>
  </ol>
</section>`;
}
