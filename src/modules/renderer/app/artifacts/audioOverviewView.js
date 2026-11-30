/**
 * Two-host audio overview view ("听讲概览").
 *
 * Features:
 * - Dual-host conversational podcast player (Unico 导师 × 小研 搭子)
 * - Offline Web Speech API synthesis with graceful deterministic Teleprompter Timer fallback
 * - Animated acoustic equalizer bars, speed selector (1.0x / 1.25x / 1.5x), prev/next/restart
 * - Synchronized clickable transcript + "举手追问 Unico" Interactive Join-the-Hosts CTA
 */
import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    audioScriptToMarkdown,
    buildAudioOverviewScript,
    formatAudioDuration,
} from './audioOverviewModel.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function createAudioOverviewArtifact({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    generated = null,
    exampleReason = '',
    windowObj = window,
} = {}) {
    const script = buildAudioOverviewScript({
        subjectName,
        topicTitle,
        chatHistory,
        topicNotes,
        sourceDocs,
        generated,
    });
    const markdownTranscript = audioScriptToMarkdown(script);

    const playerState = {
        playing: false,
        activeIndex: 0,
        rate: 1.0,
        voiceAvailable: false,
        timerId: null,
        mountedEl: null,
        helpers: {},
    };

    function hasUsableSpeechSynthesis() {
        try {
            if (windowObj?.document?.body?.dataset?.enableReadAloud !== 'true') {
                return false;
            }
            const synth = windowObj?.speechSynthesis;
            if (!synth || typeof windowObj?.SpeechSynthesisUtterance !== 'function') {
                return false;
            }
            const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
            return Array.isArray(voices) && voices.length > 0;
        } catch (_err) {
            return false;
        }
    }

    function stopPlaybackEngine() {
        if (playerState.timerId) {
            clearTimeout(playerState.timerId);
            playerState.timerId = null;
        }
        try {
            windowObj?.speechSynthesis?.cancel?.();
        } catch (_err) {
            // Non-blocking cleanup
        }
    }

    function pickVoiceForSpeaker(speaker) {
        try {
            const voices = windowObj?.speechSynthesis?.getVoices?.() || [];
            const zhVoices = voices.filter((v) => /zh|cmn|chinese/i.test(`${v.lang || ''} ${v.name || ''}`));
            const pool = zhVoices.length > 0 ? zhVoices : voices;
            if (pool.length === 0) return null;
            return speaker === 'Unico' ? pool[0] : (pool[1] || pool[0]);
        } catch (_err) {
            return null;
        }
    }

    function advanceOrFinish() {
        if (!playerState.playing) return;
        if (playerState.activeIndex < script.turns.length - 1) {
            playerState.activeIndex += 1;
            updateDom();
            speakCurrentTurn();
        } else {
            playerState.playing = false;
            stopPlaybackEngine();
            updateDom();
        }
    }

    function speakCurrentTurn() {
        stopPlaybackEngine();
        if (!playerState.playing) return;
        const turn = script.turns[playerState.activeIndex];
        if (!turn) {
            playerState.playing = false;
            updateDom();
            return;
        }

        const useSpeech = hasUsableSpeechSynthesis();
        playerState.voiceAvailable = useSpeech;

        if (useSpeech) {
            try {
                const utterance = new windowObj.SpeechSynthesisUtterance(turn.text);
                utterance.lang = 'zh-CN';
                utterance.rate = playerState.rate;
                utterance.pitch = turn.speaker === 'Unico' ? 1.02 : 1.12;
                const voice = pickVoiceForSpeaker(turn.speaker);
                if (voice) utterance.voice = voice;
                utterance.onend = () => {
                    if (playerState.playing) {
                        advanceOrFinish();
                    }
                };
                utterance.onerror = () => {
                    // Gracefully fall back to timed teleprompter advance if OS TTS rejects
                    if (playerState.playing) {
                        const fallbackMs = Math.max(1800, Math.round((turn.estimatedSec * 1000) / playerState.rate));
                        playerState.timerId = setTimeout(advanceOrFinish, fallbackMs);
                    }
                };
                windowObj.speechSynthesis.speak(utterance);
                return;
            } catch (_err) {
                // Fall through to deterministic timer mode
            }
        }

        const durationMs = Math.max(2200, Math.round((turn.estimatedSec * 1000) / playerState.rate));
        playerState.timerId = setTimeout(advanceOrFinish, durationMs);
    }

    function togglePlay() {
        if (playerState.playing) {
            playerState.playing = false;
            stopPlaybackEngine();
            updateDom();
            return;
        }
        if (playerState.activeIndex >= script.turns.length - 1) {
            playerState.activeIndex = 0;
        }
        playerState.playing = true;
        updateDom();
        speakCurrentTurn();
    }

    function jumpToTurn(index, autoPlay = false) {
        const clamped = Math.max(0, Math.min(script.turns.length - 1, Number(index) || 0));
        playerState.activeIndex = clamped;
        if (autoPlay) {
            playerState.playing = true;
        }
        updateDom();
        if (playerState.playing) {
            speakCurrentTurn();
        } else {
            stopPlaybackEngine();
        }
    }

    function computeElapsedSeconds() {
        let elapsed = 0;
        for (let i = 0; i < playerState.activeIndex; i += 1) {
            elapsed += script.turns[i]?.estimatedSec || 0;
        }
        return elapsed;
    }

    function updateDom() {
        const bodyEl = playerState.mountedEl;
        if (!bodyEl) return;
        const activeTurn = script.turns[playerState.activeIndex] || script.turns[0];
        const elapsedSec = computeElapsedSeconds();
        const progressPct = script.turns.length > 1
            ? Math.round((playerState.activeIndex / (script.turns.length - 1)) * 100)
            : 100;
        const voiceModeLabel = playerState.voiceAvailable || hasUsableSpeechSynthesis()
            ? '本地语音播报已就绪'
            : '没有可用语音，跟着字幕读';

        bodyEl.innerHTML = `
            <div class="dsh-audio-shell">
                <section class="dsh-audio-deck ${playerState.playing ? 'is-playing' : ''}" aria-label="双人听讲概览播放器">
                    <div class="dsh-audio-deck__top">
                        <div class="dsh-audio-hosts">
                            <span class="dsh-audio-host dsh-audio-host--unico ${activeTurn?.speaker === 'Unico' ? 'is-speaking' : ''}">
                                <span class="dsh-audio-host__dot" aria-hidden="true">U</span>
                                <span>Unico 导师</span>
                            </span>
                            <span class="dsh-audio-hosts__x" aria-hidden="true">×</span>
                            <span class="dsh-audio-host dsh-audio-host--peer ${activeTurn?.speaker !== 'Unico' ? 'is-speaking' : ''}">
                                <span class="dsh-audio-host__dot" aria-hidden="true">研</span>
                                <span>小研 搭子</span>
                            </span>
                        </div>
                        <span class="dsh-audio-mode-pill">${escapeHtml(voiceModeLabel)}</span>
                    </div>

                    <div class="dsh-audio-deck__head">
                    ${unicoArtHtml('listen', 'xs')}
                    <div class="dsh-audio-deck__title-row">
                        <h3 class="dsh-audio-deck__title">${escapeHtml(script.title)}${script.isExample ? `<span class="dsh-artifact-example-badge" data-artifact-example="true" title="${escapeHtml(exampleReason || '这段对话是通用示例，不是根据你的记录生成的')}">示例</span>` : ''}</h3>
                        <p class="dsh-audio-deck__meta">
                            共 ${script.turns.length} 轮对话 · 预计 ${formatAudioDuration(script.totalSeconds)}
                            ${script.sourceCount > 0 ? ` · 参考了 ${script.sourceCount} 份学习资料` : ''}
                        </p>
                    </div>
                    </div>

                    <div class="dsh-audio-wave" aria-hidden="true">
                        ${Array.from({ length: 22 }, (_, i) => {
                            const height = 28 + ((i * 37) % 64);
                            return `<span class="dsh-audio-wave__bar" style="--bar-h:${height}%;--bar-delay:${(i % 7) * 90}ms"></span>`;
                        }).join('')}
                    </div>

                    <div class="dsh-audio-progress">
                        <div class="dsh-audio-progress__track" data-audio-scrub="true" role="slider" aria-label="播客进度跳转" aria-valuemin="1" aria-valuemax="${script.turns.length}" aria-valuenow="${playerState.activeIndex + 1}" title="点击进度条任意位置跳转句段">
                            <div class="dsh-audio-progress__fill" style="width:${progressPct}%"></div>
                        </div>
                        <div class="dsh-audio-progress__times">
                            <span>第 ${playerState.activeIndex + 1} / ${script.turns.length} 句 · ${formatAudioDuration(elapsedSec)}</span>
                            <span>${formatAudioDuration(script.totalSeconds)}</span>
                        </div>
                    </div>

                    <div class="dsh-audio-controls">
                        <button type="button" class="dsh-audio-icon-btn" data-audio-prev="true" ${playerState.activeIndex === 0 ? 'disabled' : ''} title="上一句" aria-label="上一句">
                            <span class="material-symbols-outlined" aria-hidden="true">skip_previous</span>
                        </button>
                        <button type="button" class="dsh-audio-play-btn" data-audio-play="true" aria-pressed="${playerState.playing ? 'true' : 'false'}">
                            <span class="material-symbols-outlined" aria-hidden="true">${playerState.playing ? 'pause' : 'play_arrow'}</span>
                            <span>${playerState.playing ? '暂停听讲' : '开始听讲'}</span>
                        </button>
                        <button type="button" class="dsh-audio-icon-btn" data-audio-next="true" ${playerState.activeIndex >= script.turns.length - 1 ? 'disabled' : ''} title="下一句" aria-label="下一句">
                            <span class="material-symbols-outlined" aria-hidden="true">skip_next</span>
                        </button>
                        <button type="button" class="dsh-audio-speed-btn" data-audio-speed="true" title="切换语速">${playerState.rate.toFixed(playerState.rate === 1.25 ? 2 : 1)}x</button>
                        <button type="button" class="dsh-audio-join-btn" data-audio-join="true" title="打断并向 Unico 提问当前话题">
                            举手追问 →
                        </button>
                    </div>
                </section>

                <section class="dsh-audio-transcript" aria-label="同步双人讲稿">
                    <div class="dsh-audio-transcript__head">
                        <span>同步播客讲稿</span>
                        <small>点击任意一句跳转播报</small>
                    </div>
                    <div class="dsh-audio-turns">
                        ${script.turns.map((turn, idx) => {
                            const active = idx === playerState.activeIndex;
                            const isUnico = turn.speaker === 'Unico';
                            return `
                                <article class="dsh-audio-turn ${isUnico ? 'is-unico' : 'is-peer'} ${active ? 'is-active' : ''}" data-audio-turn-idx="${idx}">
                                    <div class="dsh-audio-turn__meta">
                                        <span class="dsh-audio-turn__speaker">${escapeHtml(turn.speaker)}</span>
                                        <span class="dsh-audio-turn__role">${escapeHtml(turn.role)}</span>
                                        ${turn.tag ? `<span class="dsh-audio-turn__tag">${escapeHtml(turn.tag)}</span>` : ''}
                                        <button type="button" class="dsh-audio-turn__ask" data-audio-turn-ask="${idx}" title="围绕这句话问 Unico">追问</button>
                                    </div>
                                    <p class="dsh-audio-turn__text">${escapeHtml(turn.text)}</p>
                                </article>
                            `;
                        }).join('')}
                    </div>
                </section>
            </div>
        `;

        windowObj?.unistudyLucideIcons?.render?.(bodyEl);

        bodyEl.querySelector('[data-audio-play]')?.addEventListener('click', () => togglePlay());
        bodyEl.querySelector('[data-audio-prev]')?.addEventListener('click', () => jumpToTurn(playerState.activeIndex - 1, playerState.playing));
        bodyEl.querySelector('[data-audio-next]')?.addEventListener('click', () => jumpToTurn(playerState.activeIndex + 1, playerState.playing));
        bodyEl.querySelector('[data-audio-scrub]')?.addEventListener('click', (ev) => {
            const track = ev.currentTarget;
            const rect = track?.getBoundingClientRect?.();
            if (!rect || rect.width <= 0 || script.turns.length <= 1) return;
            const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
            const nextIdx = Math.round(ratio * (script.turns.length - 1));
            jumpToTurn(nextIdx, playerState.playing);
        });
        bodyEl.querySelector('[data-audio-speed]')?.addEventListener('click', () => {
            const speeds = [1.0, 1.25, 1.5, 0.85];
            const nextIdx = (speeds.indexOf(playerState.rate) + 1) % speeds.length;
            playerState.rate = speeds[nextIdx];
            updateDom();
            if (playerState.playing) {
                speakCurrentTurn();
            }
        });
        bodyEl.querySelector('[data-audio-join]')?.addEventListener('click', () => {
            const current = script.turns[playerState.activeIndex] || script.turns[0];
            playerState.playing = false;
            stopPlaybackEngine();
            updateDom();
            playerState.helpers.onAskUnico?.(`我刚才在《${script.title}》听到「${current.text.slice(0, 68)}…」，请帮我展开解释并举一个生活中的类比：`);
        });
        bodyEl.querySelectorAll('[data-audio-turn-ask]').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const idx = Number(btn.dataset.audioTurnAsk || 0);
                const turn = script.turns[idx];
                if (!turn) return;
                playerState.playing = false;
                stopPlaybackEngine();
                updateDom();
                playerState.helpers.onAskUnico?.(`关于听讲概览第 ${idx + 1} 段提到「${turn.text.slice(0, 68)}…」，请详细拆解背后的原理并给我一道小练习：`);
            });
        });
        bodyEl.querySelectorAll('[data-audio-turn-idx]').forEach((card) => {
            card.addEventListener('click', () => {
                const idx = Number(card.dataset.audioTurnIdx || 0);
                jumpToTurn(idx, true);
            });
        });
        if (playerState.playing) {
            bodyEl.querySelector('.dsh-audio-turn.is-active')?.scrollIntoView?.({
                behavior: 'smooth',
                block: 'nearest',
            });
        }
    }

    let keydownHandler = null;

    return {
        id: `custom:audio:${script.id}`,
        kind: 'audio',
        title: script.title,
        subtitle: `双人播客 · ${script.turns.length} 轮对话 · ${formatAudioDuration(script.totalSeconds)}`,
        rawContent: markdownTranscript,
        renderCustom(bodyEl, helpers = {}) {
            playerState.mountedEl = bodyEl;
            playerState.helpers = helpers;
            updateDom();
            const doc = bodyEl.ownerDocument;
            if (doc && !keydownHandler) {
                keydownHandler = (ev) => {
                    if (!playerState.mountedEl || !doc.body.contains(playerState.mountedEl)) return;
                    const activeEl = doc.activeElement;
                    if (activeEl && activeEl.matches?.('input, textarea, select, [contenteditable="true"]')) return;
                    if (ev.key === 'ArrowLeft') {
                        ev.preventDefault();
                        jumpToTurn(playerState.activeIndex - 1, playerState.playing);
                    } else if (ev.key === 'ArrowRight') {
                        ev.preventDefault();
                        jumpToTurn(playerState.activeIndex + 1, playerState.playing);
                    }
                };
                doc.addEventListener('keydown', keydownHandler);
            }
        },
        onCleanup() {
            playerState.playing = false;
            stopPlaybackEngine();
            const doc = playerState.mountedEl?.ownerDocument;
            if (doc && keydownHandler) {
                doc.removeEventListener('keydown', keydownHandler);
                keydownHandler = null;
            }
            playerState.mountedEl = null;
        },
    };
}
