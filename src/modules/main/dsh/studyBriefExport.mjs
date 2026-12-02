/**
 * Privacy-preserving One-Page Parent & Teacher Study Brief exporter for UniStudy.
 *
 * Aggregates weekly learning effort (active days, focus minutes, reviews, accuracy delta),
 * concept mastery distribution, metacognitive calibration blindspots ("sure but wrong"),
 * stubborn leech topics, and interactive lab effectiveness — strictly WITHOUT any raw
 * chat transcripts so parents and teachers get actionable evidence while respecting
 * student privacy.
 *
 * Pure functions: no I/O, deterministic output for both Markdown and printable HTML/PDF.
 */

import { summarizeLabEffectiveness } from './labEffectiveness.mjs';

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function pct(rate) {
    if (rate === null || rate === undefined || !Number.isFinite(Number(rate))) return '—';
    return `${Math.round(Number(rate) * 100)}%`;
}

function formatDateYmd(ts = Date.now()) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function studyBriefFileName(now = new Date(), ext = 'pdf') {
    const d = now instanceof Date ? now : new Date(now);
    const p = (n) => String(n).padStart(2, '0');
    const cleanExt = ext === 'md' ? 'md' : 'pdf';
    return `UniStudy-家校学情简报-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.${cleanExt}`;
}

/**
 * Build a strictly de-identified, privacy-safe summary object from dashboard & telemetry.
 */
export function buildStudyBriefData({
    dashboard = {},
    telemetryLog = [],
    studentName = '',
    subject = '',
    isDemoPreview = false,
    now = Date.now(),
} = {}) {
    const weekly = dashboard?.weeklyReport || {};
    const week = weekly.week || { reviews: 0, correct: 0, rate: null };
    const previous = weekly.previous || { reviews: 0, correct: 0, rate: null };
    const focus = weekly.focus || { rounds: 0, minutes: 0, notes: [] };
    const concepts = Array.isArray(dashboard?.concepts) ? dashboard.concepts : [];
    const summary = dashboard?.summary || { total: 0, dueCount: 0, masteredCount: 0 };
    const calibration = dashboard?.calibration || null;
    const leeches = Array.isArray(dashboard?.leechCards) ? dashboard.leechCards : [];
    const labSummary = summarizeLabEffectiveness(Array.isArray(telemetryLog) ? telemetryLog : []);

    const weakConcepts = concepts
        .filter((c) => Number.isFinite(Number(c?.mastery)) && Number(c.mastery) < 0.55)
        .sort((a, b) => Number(a.mastery) - Number(b.mastery))
        .slice(0, 6)
        .map((c) => ({
            label: String(c.label || c.id || '知识点'),
            subject: String(c.subject || '综合'),
            mastery: Math.round(Number(c.mastery) * 100),
            due: Number(c.dueCount || 0),
        }));

    const masteredCount = concepts.filter((c) => Number(c?.mastery) >= 0.8).length;
    const growingCount = concepts.filter((c) => Number(c?.mastery) >= 0.55 && Number(c?.mastery) < 0.8).length;
    const weakCount = concepts.filter((c) => Number(c?.mastery) < 0.55).length;

    // Matches real `summarizeCalibration()` (`calibration.levels.high = { count, correct, rate }`)
    // as well as legacy/custom `{ buckets: { sure: { total, correct, wrong } } }` shapes.
    const highBucket = calibration?.levels?.high
        || calibration?.buckets?.sure
        || calibration?.sure
        || null;
    const sureTotal = Number(highBucket?.count ?? highBucket?.total ?? 0) || 0;
    const sureCorrect = Number(highBucket?.correct ?? 0) || 0;
    const overconfidentWrong = Number(
        calibration?.overconfidentWrong
        ?? highBucket?.wrong
        ?? (highBucket ? Math.max(0, sureTotal - sureCorrect) : 0)
    ) || 0;

    const rateDelta = (week.rate !== null && previous.rate !== null)
        ? Math.round((week.rate - previous.rate) * 100)
        : null;

    // Build concrete, empathetic parent & teacher guidance grounded in actual numbers
    const parentTips = [];
    if (Number(focus.minutes || 0) >= 60) {
        parentTips.push(`本周已完成 ${focus.rounds} 轮专注学习（共 ${focus.minutes} 分钟），先肯定投入节奏，再谈错题改进。`);
    } else {
        parentTips.push('本周专注学习记录较少，可与孩子约定每天 1 轮 25 分钟无干扰专注计时，重在建立固定节律。');
    }
    if (overconfidentWrong > 0) {
        parentTips.push(`发现 ${overconfidentWrong} 次“很有把握但答错”的校准盲区，建议引导孩子口述解题第一步，而非直接看答案。`);
    }
    if (weakConcepts.length > 0) {
        parentTips.push(`考前可优先打印错题本，重点过一遍：${weakConcepts.slice(0, 3).map((c) => `「${c.label}」`).join('、')}。`);
    }

    const teacherTips = [];
    if (weakConcepts.length > 0) {
        teacherTips.push(`优先讲评低掌握度知识点：${weakConcepts.slice(0, 4).map((c) => `${c.label}（${c.mastery}%）`).join('、')}。`);
    } else {
        teacherTips.push('当前已记录知识点整体掌握平稳，可安排 1 次 10 分钟闭卷变式小测检验迁移能力。');
    }
    if (overconfidentWrong > 0) {
        teacherTips.push(`存在 ${overconfidentWrong} 处高把握误判（盲目自信型失分），课堂讲评建议用“错因反例 + 同考点变式题”打破定势。`);
    }
    if (leeches.length > 0) {
        teacherTips.push(`有 ${leeches.length} 道反复遗忘顽固卡，建议结合前置概念拆解或安排 2 分钟费曼复述检查理解漏洞。`);
    }
    const effectiveLabs = (labSummary.labs || []).filter((l) => l.followupCount >= 1).slice(0, 3);
    if (effectiveLabs.length > 0) {
        const topLab = effectiveLabs[0];
        teacherTips.push(`互动实验观察：「${topLab.label}」交互 ${topLab.interactions} 次后，随堂答题正确率 ${pct(topLab.followupAccuracy)}（${topLab.verdict}）。`);
    }

    return {
        generatedDate: formatDateYmd(now),
        studentName: String(studentName || '学生').trim() || '学生',
        subject: String(subject || '').trim() || '全学科',
        isDemoPreview: Boolean(isDemoPreview),
        demoNotice: isDemoPreview
            ? '【内置演示预览】当前尚未产生个人真实复习记录，以下数据取自内置示例样本用于预览版式；开始做题或复习后将自动切换为个人真实数据。'
            : '',
        privacyNotice: '隐私保护说明：本简报由本地学习记录自动汇总，仅包含投入时长、知识点掌握度、把握度校准与实验效果统计，不含任何学生原始聊天对话内容。',
        metrics: {
            streakDays: Number(dashboard?.streakDays || 0),
            activeDays: Number(weekly.activeDays || 0),
            weeklyReviews: Number(week.reviews || 0),
            weeklyAccuracy: week.rate,
            rateDelta,
            focusRounds: Number(focus.rounds || 0),
            focusMinutes: Number(focus.minutes || 0),
            totalCards: Number(summary.totalCards ?? summary.total ?? 0),
            dueCards: Number(summary.dueCount || 0),
            masteredConcepts: masteredCount,
            growingConcepts: growingCount,
            weakConceptsCount: weakCount,
            overconfidentWrong,
            sureTotal,
            leechCount: leeches.length,
        },
        weakConcepts,
        strongest: Array.isArray(weekly.strongest) ? weekly.strongest.slice(0, 3) : [],
        labs: effectiveLabs,
        parentTips,
        teacherTips,
    };
}

export function buildStudyBriefMarkdown(brief) {
    const m = brief.metrics;
    const deltaLabel = m.rateDelta === null
        ? '（上周无对照）'
        : (m.rateDelta > 0 ? `（较上周 +${m.rateDelta}%）` : (m.rateDelta < 0 ? `（较上周 ${m.rateDelta}%）` : '（与上周持平）'));

    const lines = [
        `# UniStudy 家校学情简报（${brief.studentName} · ${brief.subject}${brief.isDemoPreview ? ' · 演示预览' : ''}）`,
        '',
        `> 生成日期：${brief.generatedDate}  `,
        `> ${brief.privacyNotice}`,
        ...(brief.demoNotice ? [`> ${brief.demoNotice}`] : []),
        '',
        '## 一、本周学习投入与成效',
        `- **连续学习**：${m.streakDays} 天（本周活跃 ${m.activeDays} / 7 天）`,
        `- **专注学习**：${m.focusRounds} 轮，累计 **${m.focusMinutes} 分钟**`,
        `- **有效复习与自测**：${m.weeklyReviews} 次，正确率 **${pct(m.weeklyAccuracy)}** ${deltaLabel}`,
        `- **复习队列状态**：累计 ${m.totalCards} 张复习卡，当前到期 ${m.dueCards} 张；顽固错题 ${m.leechCount} 张`,
        `- **知识点掌握分布**：已稳固 ${m.masteredConcepts} 个 / 巩固中 ${m.growingConcepts} 个 / 薄弱待补 ${m.weakConceptsCount} 个`,
        `- **元认知校准盲区（很有把握但答错）**：${m.overconfidentWrong} 次${m.sureTotal > 0 ? `（共 ${m.sureTotal} 次高把握作答）` : ''}`,
        '',
        '## 二、重点薄弱知识点（优先关注）',
    ];

    if (brief.weakConcepts.length > 0) {
        brief.weakConcepts.forEach((c, idx) => {
            lines.push(`${idx + 1}. **${c.label}**（${c.subject}）— 掌握度 ${c.mastery}%${c.due > 0 ? `，当前 ${c.due} 张到期` : ''}`);
        });
    } else {
        lines.push('- 暂无低于 55% 掌握度的薄弱知识点，保持当前复习节奏即可。');
    }

    if (brief.labs.length > 0) {
        lines.push('', '## 三、交互实验辅助效果观察');
        brief.labs.forEach((lab) => {
            lines.push(`- **${lab.label}**：操作 ${lab.interactions} 次，实验后答题正确率 ${pct(lab.followupAccuracy)}（${lab.verdict}）`);
        });
    }

    lines.push('', '## 给家长的伴学建议');
    brief.parentTips.forEach((tip) => lines.push(`- ${tip}`));

    lines.push('', '## 给教师的精准讲评建议');
    brief.teacherTips.forEach((tip) => lines.push(`- ${tip}`));

    return lines.join('\n');
}

export function buildStudyBriefHtml(brief) {
    const m = brief.metrics;
    const deltaStr = m.rateDelta === null
        ? ''
        : (m.rateDelta > 0 ? ` (+${m.rateDelta}%)` : (m.rateDelta < 0 ? ` (${m.rateDelta}%)` : ' (持平)'));

    const weakRows = brief.weakConcepts.length > 0
        ? brief.weakConcepts.map((c) => `
            <tr>
                <td><strong>${escapeHtml(c.label)}</strong></td>
                <td>${escapeHtml(c.subject)}</td>
                <td>${c.mastery}%</td>
                <td>${c.due > 0 ? `${c.due} 张到期` : '队列跟进中'}</td>
            </tr>`).join('')
        : '<tr><td colspan="4" class="muted">暂无低于 55% 掌握度的薄弱知识点。</td></tr>';

    const labSection = brief.labs.length > 0 ? `
        <section class="block">
            <h2>交互实验辅助效果观察</h2>
            <ul>
                ${brief.labs.map((l) => `<li><strong>${escapeHtml(l.label)}</strong>：交互 ${l.interactions} 次，实验后答题正确率 ${escapeHtml(pct(l.followupAccuracy))}（${escapeHtml(l.verdict)}）</li>`).join('')}
            </ul>
        </section>` : '';

    return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>UniStudy 家校学情简报</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; color: #111827; margin: 0; font-size: 13px; line-height: 1.55; }
  .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 12px; }
  .header h1 { margin: 0; font-size: 20px; }
  .header .meta { font-size: 12px; color: #4b5563; text-align: right; }
  .privacy { background: #f3f4f6; border-left: 3px solid #2563eb; padding: 8px 12px; font-size: 11.5px; color: #374151; margin-bottom: 14px; border-radius: 4px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; background: #fafafa; }
  .kpi .label { font-size: 11px; color: #6b7280; }
  .kpi .val { font-size: 18px; font-weight: 700; margin-top: 2px; color: #111827; }
  .kpi .sub { font-size: 11px; color: #4b5563; margin-top: 2px; }
  .block { margin-bottom: 14px; }
  .block h2 { font-size: 14px; margin: 0 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e5e7eb; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; }
  th { background: #f9fafb; color: #374151; font-weight: 600; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; }
  .card h3 { margin: 0 0 6px; font-size: 13px; }
  ul { margin: 0; padding-left: 18px; }
  li { margin-bottom: 4px; }
  .muted { color: #6b7280; }
</style>
</head>
<body>
  <header class="header">
    <div>
      <h1>UniStudy 家校学情简报</h1>
      <div class="muted">${escapeHtml(brief.studentName)} · 范围：${escapeHtml(brief.subject)}</div>
    </div>
    <div class="meta">生成日期：${escapeHtml(brief.generatedDate)}<br/>UniStudy 本地个人 AI 学习工作台</div>
  </header>

  <div class="privacy">${escapeHtml(brief.privacyNotice)}</div>
  ${brief.demoNotice ? `<div class="privacy" style="background:#fffbeb;border-left-color:#d97706;color:#92400e;">${escapeHtml(brief.demoNotice)}</div>` : ''}

  <section class="kpis">
    <div class="kpi"><div class="label">本周专注与活跃</div><div class="val">${m.focusMinutes} 分钟</div><div class="sub">${m.focusRounds} 轮专注 · 活跃 ${m.activeDays}/7 天</div></div>
    <div class="kpi"><div class="label">本周复习正确率</div><div class="val">${escapeHtml(pct(m.weeklyAccuracy))}</div><div class="sub">作答 ${m.weeklyReviews} 次${escapeHtml(deltaStr)}</div></div>
    <div class="kpi"><div class="label">知识点掌握分布</div><div class="val">${m.masteredConcepts} 稳固</div><div class="sub">巩固 ${m.growingConcepts} · 薄弱 ${m.weakConceptsCount}</div></div>
    <div class="kpi"><div class="label">校准盲区（高把握答错）</div><div class="val">${m.overconfidentWrong} 次</div><div class="sub">顽固错题 ${m.leechCount} 张 · 到期 ${m.dueCards} 张</div></div>
  </section>

  <section class="block">
    <h2>重点薄弱知识点</h2>
    <table>
      <thead><tr><th>知识点</th><th>学科</th><th>掌握度</th><th>复习状态</th></tr></thead>
      <tbody>${weakRows}</tbody>
    </table>
  </section>

  ${labSection}

  <section class="cols">
    <div class="card">
      <h3>给家长的伴学建议</h3>
      <ul>${brief.parentTips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h3>给教师的精准讲评建议</h3>
      <ul>${brief.teacherTips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
    </div>
  </section>
</body>
</html>`;
}
