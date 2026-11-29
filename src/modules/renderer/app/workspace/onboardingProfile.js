/**
 * 新手引导里的「年级 / 科目」选择：只保存在本机 localStorage，用来让前测按学段出题。
 * 纯逻辑 + HTML 字符串构建，不读写 document/window。
 */

export const ONBOARDING_PROFILE_KEY = 'unistudy.onboarding.profile';

export const GRADE_OPTIONS = Object.freeze(['小学', '初中', '高中', '大学', '自学']);
export const SUBJECT_OPTIONS = Object.freeze(['数学', '物理', '化学', '生物', '语文', '英语', '历史', '地理', '编程']);

function pick(value, options) {
    const s = typeof value === 'string' ? value.trim() : '';
    return options.includes(s) ? s : '';
}

export function normalizeOnboardingProfile(raw = {}) {
    return {
        grade: pick(raw?.grade, GRADE_OPTIONS),
        subject: pick(raw?.subject, SUBJECT_OPTIONS),
    };
}

export function readOnboardingProfile(storage) {
    try {
        const raw = storage?.getItem?.(ONBOARDING_PROFILE_KEY);
        return normalizeOnboardingProfile(raw ? JSON.parse(raw) : {});
    } catch (_error) {
        return normalizeOnboardingProfile({});
    }
}

export function saveOnboardingProfile(storage, profile) {
    const clean = normalizeOnboardingProfile(profile);
    try {
        storage?.setItem?.(ONBOARDING_PROFILE_KEY, JSON.stringify(clean));
    } catch (_error) {
        // 存储不可用时只在本次界面里生效。
    }
    return clean;
}

/** 点同一个选项再点一次就取消选择。 */
export function toggleProfileField(profile, field, value) {
    const current = normalizeOnboardingProfile(profile);
    if (field !== 'grade' && field !== 'subject') return current;
    return normalizeOnboardingProfile({ ...current, [field]: current[field] === value ? '' : value });
}

/** 还没选科目时，从当前学科名（比如「数学老师」）里猜一个，只用于显示和出题，不写入存储。 */
export function effectiveOnboardingProfile(saved, subjectName = '') {
    const profile = normalizeOnboardingProfile(saved);
    if (profile.subject) return profile;
    const name = String(subjectName || '');
    const guess = SUBJECT_OPTIONS.find((option) => name.includes(option)) || '';
    return { ...profile, subject: guess };
}

function chipRow(field, label, options, selected) {
    const chips = options.map((option) => {
        const on = option === selected;
        return `<button type="button" class="first-run-guide__chip${on ? ' is-selected' : ''}" data-first-run-action="profile" data-profile-field="${field}" data-profile-value="${option}" aria-pressed="${on ? 'true' : 'false'}">${option}</button>`;
    }).join('');
    return `<div class="first-run-guide__chips" role="group" aria-label="${label}"><span class="first-run-guide__chips-label">${label}</span>${chips}</div>`;
}

export function buildProfileChipsHtml(profile = {}) {
    const p = normalizeOnboardingProfile(profile);
    return `<div class="first-run-guide__profile" data-first-run-profile>${chipRow('grade', '年级', GRADE_OPTIONS, p.grade)}${chipRow('subject', '科目', SUBJECT_OPTIONS, p.subject)}</div>`;
}
