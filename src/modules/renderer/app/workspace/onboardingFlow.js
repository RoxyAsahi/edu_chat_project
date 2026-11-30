/**
 * 首次使用的“3 分钟上手”：接好模型以后，一步一步带新同学走完
 * 年级 → 科目 → 放资料 → 3 道摸底题 → 打开“今天”的学习。
 *
 * 进度只存本机 localStorage；年级和科目沿用 onboardingProfile.js 的存储。
 * 纯逻辑 + HTML 字符串构建，不读写 document/window。
 * 关过旧“三步开始学习”引导的老用户不会再看到。
 */

import { GRADE_OPTIONS, SUBJECT_OPTIONS, normalizeOnboardingProfile } from './onboardingProfile.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

export const ONBOARDING_FLOW_KEY = 'unistudy.onboarding.flow';

export const ONBOARDING_STEPS = Object.freeze(['grade', 'subject', 'material', 'diagnose', 'today']);

const STEP_TITLES = Object.freeze({
    grade: '你在读几年级？',
    subject: '先学哪一科？',
    material: '放一份学习资料',
    diagnose: '做 3 道摸底题',
    today: '开始今天的学习',
});

// 每一步换一张 Unico：打招呼 → 选科目 → 抱资料 → 做小测 → 出发。
export const ONBOARDING_STEP_ART = Object.freeze({
    grade: 'hello',
    subject: 'subject',
    material: 'source',
    diagnose: 'exam',
    today: 'today',
});

const MAX_TOPIC_CHARS = 40;

function clean(value, max = MAX_TOPIC_CHARS) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * { material: 'done'|'skipped'|'', diagnose: 'asked'|'done'|'', topic, finished, skipped }
 */
export function normalizeOnboardingFlow(raw = {}) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        material: r.material === 'done' || r.material === 'skipped' ? r.material : '',
        diagnose: r.diagnose === 'asked' || r.diagnose === 'done' ? r.diagnose : '',
        topic: clean(r.topic),
        finished: r.finished === true,
        skipped: r.skipped === true,
    };
}

export function readOnboardingFlow(storage) {
    try {
        const raw = storage?.getItem?.(ONBOARDING_FLOW_KEY);
        return normalizeOnboardingFlow(raw ? JSON.parse(raw) : {});
    } catch (_error) {
        return normalizeOnboardingFlow({});
    }
}

export function saveOnboardingFlow(storage, flow) {
    const next = normalizeOnboardingFlow(flow);
    try {
        storage?.setItem?.(ONBOARDING_FLOW_KEY, JSON.stringify(next));
    } catch (_error) {
        // 存储不可用时只在本次界面里生效。
    }
    return next;
}

/** 当前该做哪一步；走完或跳过时返回 ''。 */
export function currentOnboardingStep(flow = {}, profile = {}) {
    const f = normalizeOnboardingFlow(flow);
    if (f.finished || f.skipped) return '';
    const p = normalizeOnboardingProfile(profile);
    if (!p.grade) return 'grade';
    if (!p.subject) return 'subject';
    if (!f.material) return 'material';
    if (f.diagnose !== 'done' && f.diagnose !== 'asked') return 'diagnose';
    return 'today';
}

/**
 * 引导里发生的事 -> 新进度。
 * event: { type: 'material', value: 'done'|'skipped' } | { type: 'diagnose-asked', topic }
 *      | { type: 'diagnose-done' } | { type: 'finish' } | { type: 'skip' } | { type: 'back', step }
 */
export function advanceOnboarding(flow = {}, event = {}) {
    const f = normalizeOnboardingFlow(flow);
    switch (event?.type) {
        case 'material':
            return normalizeOnboardingFlow({ ...f, material: event.value === 'skipped' ? 'skipped' : 'done' });
        case 'diagnose-asked':
            return normalizeOnboardingFlow({ ...f, diagnose: 'asked', topic: event.topic });
        case 'diagnose-done':
            // 只在引导里点过“出 3 道题”之后才算，免得别处的前测把引导带走。
            return f.diagnose === 'asked' ? { ...f, diagnose: 'done' } : f;
        case 'finish':
            return { ...f, finished: true };
        case 'skip':
            return { ...f, skipped: true };
        case 'back':
            if (event.step === 'material') return { ...f, material: '', diagnose: '' };
            if (event.step === 'diagnose') return { ...f, diagnose: '' };
            return f;
        default:
            return f;
    }
}

/**
 * 只给新同学看：关过旧引导的老用户不显示（已经开始走的引导除外）。
 */
export function shouldShowOnboardingFlow({ flow, profile, legacyDismissed = false } = {}) {
    if (legacyDismissed) {
        const f = normalizeOnboardingFlow(flow);
        if (!(f.material || f.diagnose)) return false;
    }
    return Boolean(currentOnboardingStep(flow, profile));
}

/** 摸底请求：固定 3 道，按年级和科目出，先别讲解。 */
export function buildOnboardingDiagnoseRequest(profile = {}, topic = '') {
    const p = normalizeOnboardingProfile(profile);
    const t = clean(topic);
    const who = p.grade ? (p.grade === '自学' ? '我是自学' : `我是${p.grade}${p.grade === '大学' ? '生' : '学生'}`) : '';
    const about = [who, p.subject ? `科目是${p.subject}` : ''].filter(Boolean).join('，');
    return `我第一次用，请先给我做个前测${about ? `（${about}）` : ''}：只出 3 道从易到难的小题，覆盖不同知识点，难度按我的学段来，先别讲解。我猜错也没关系，做完会把结果发给你。${t ? `我想先测的是：${t}` : '我想先测的是：'}`;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function chips(field, options, selected, suggested = '') {
    return `<div class="first-run-guide__chips onboarding-flow__chips" role="group" aria-label="${field === 'grade' ? '年级' : '科目'}">${options.map((option) => {
        const on = option === selected;
        const hint = !on && option === suggested;
        return `<button type="button" class="first-run-guide__chip${on ? ' is-selected' : ''}${hint ? ' is-suggested' : ''}"${hint ? ' title="按当前学科猜的"' : ''} data-onboarding-action="profile" data-profile-field="${field}" data-profile-value="${escapeHtml(option)}" aria-pressed="${on ? 'true' : 'false'}">${escapeHtml(option)}</button>`;
    }).join('')}</div>`;
}

function doneSummary(step, profile, flow) {
    const p = normalizeOnboardingProfile(profile);
    const items = [];
    if (step !== 'grade' && p.grade) items.push(['grade', `年级：${p.grade}`]);
    if (step !== 'grade' && step !== 'subject' && p.subject) items.push(['subject', `科目：${p.subject}`]);
    if ((step === 'diagnose' || step === 'today') && flow.material) {
        items.push(['material', flow.material === 'done' ? '资料：已放' : '资料：先跳过']);
    }
    if (step === 'today' && flow.diagnose) items.push(['diagnose', flow.diagnose === 'done' ? '摸底：做完了' : '摸底：题目已填好']);
    if (!items.length) return '';
    return `<div class="onboarding-flow__done">${items.map(([key, label]) => `<button type="button" class="onboarding-flow__done-item" data-onboarding-action="back" data-onboarding-step="${key}" title="改一下">${escapeHtml(label)}</button>`).join('')}</div>`;
}

function stepBody(step, profile, flow, suggestedSubject = '') {
    const p = normalizeOnboardingProfile(profile);
    switch (step) {
        case 'grade':
            return `<p class="first-run-guide__step-desc">题目和讲解会按你的学段来。</p>${chips('grade', GRADE_OPTIONS, p.grade)}`;
        case 'subject':
            return `<p class="first-run-guide__step-desc">之后随时能换，也能加别的科目。</p>${chips('subject', SUBJECT_OPTIONS, p.subject, suggestedSubject)}`;
        case 'material':
            return `<p class="first-run-guide__step-desc">课本、讲义、PDF 或图片都行，老师会据此回答并标出处。没有也可以先跳过。</p>
    <div class="first-run-guide__actions">
      <button type="button" class="first-run-guide__action is-primary" data-onboarding-action="upload">上传资料</button>
      <button type="button" class="first-run-guide__action" data-onboarding-action="material-skip">先跳过</button>
    </div>`;
        case 'diagnose':
            return `<p class="first-run-guide__step-desc">3 道小题摸清你的起点，答错没关系。写上想先测的内容，题目会填进输入框，你确认后再发送。</p>
    <div class="onboarding-flow__topic">
      <input type="text" class="onboarding-flow__input" data-onboarding-topic maxlength="${MAX_TOPIC_CHARS}" placeholder="比如：二次函数、牛顿第二定律" value="${escapeHtml(flow.topic)}" aria-label="想先测的内容" />
      <button type="button" class="first-run-guide__action is-primary" data-onboarding-action="diagnose">出 3 道题</button>
    </div>`;
        case 'today':
        default:
            return `<p class="first-run-guide__step-desc">${flow.diagnose === 'done'
                ? '摸底做完了。老师会把到期复习、薄弱点和一点新内容排成今天的一节课。'
                : '把摸底题发给老师、做完后，再来这里排今天的学习也行。'}</p>
    <div class="first-run-guide__actions">
      <button type="button" class="first-run-guide__action is-primary" data-onboarding-action="today">开始今天的学习</button>
    </div>`;
    }
}

export function buildOnboardingFlowHtml({ flow = {}, profile = {}, suggestedSubject = '' } = {}) {
    const f = normalizeOnboardingFlow(flow);
    const step = currentOnboardingStep(f, profile);
    if (!step) return '';
    const index = ONBOARDING_STEPS.indexOf(step) + 1;
    return `<section class="first-run-guide onboarding-flow" data-onboarding-flow data-onboarding-current="${step}" aria-label="3 分钟上手">
  <div class="first-run-guide__head">
    <span class="first-run-guide__hello onboarding-flow__hello">${unicoArtHtml(ONBOARDING_STEP_ART[step], 'sm')}<strong class="first-run-guide__title">3 分钟上手 · 第 ${index}/${ONBOARDING_STEPS.length} 步</strong></span>
    <button type="button" class="first-run-guide__dismiss" data-onboarding-action="skip" aria-label="跳过上手引导">跳过引导</button>
  </div>
  <ol class="onboarding-flow__progress" aria-hidden="true">${ONBOARDING_STEPS.map((key, i) => `<li class="onboarding-flow__dot${i + 1 < index ? ' is-done' : ''}${i + 1 === index ? ' is-current' : ''}"></li>`).join('')}</ol>
  ${doneSummary(step, profile, f)}
  <div class="onboarding-flow__step" data-onboarding-step-body="${step}">
    <span class="first-run-guide__step-title">${STEP_TITLES[step]}</span>
    ${stepBody(step, profile, f, suggestedSubject)}
  </div>
</section>`;
}

/** 摸底做完后，在前测小结下面加的那颗按钮（只在引导等着这一步时出现）。 */
export function buildOnboardingTodayButtonHtml() {
    return '<button type="button" class="first-run-guide__action is-primary onboarding-flow__today" data-onboarding-action="today">开始今天的学习</button>';
}
