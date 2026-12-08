/**
 * DSH × ZCode Minimalist Thin-Stroke SVG Icon Hydrator (Lucide / DeepSeek Harness aesthetic).
 * Replaces Material Symbols font ligatures across the entire workspace with crisp 1.65px-stroke
 * geometric outline SVGs, and watches dynamic DOM updates via MutationObserver.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

// Every entry is raw SVG inner markup inside a 24x24 viewBox (stroke="currentColor", fill="none", stroke-width="1.65").
export const DSH_SVG_ICON_PATHS = Object.freeze({
    // Navigation & Layout
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-5.5a1.5 1.5 0 0 1 3 0V21H18a1 1 0 0 0 1-1V9.5"/>',
    arrow_back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    arrow_forward: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    arrow_circle_up: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 3.5-3.5 3.5 3.5"/><path d="M12 16V8.5"/>',
    chevron_right: '<path d="m9 6 6 6-6 6"/>',
    chevron_left: '<path d="m15 6-6 6 6 6"/>',
    navigate_before: '<path d="m15 6-6 6 6 6"/>',
    navigate_next: '<path d="m9 6 6 6-6 6"/>',
    expand_more: '<path d="m6 9 6 6 6-6"/>',
    keyboard_arrow_down: '<path d="m6 9 6 6 6-6"/>',
    keyboard_arrow_up: '<path d="m18 15-6-6-6 6"/>',
    panel_left_close: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/><path d="m15 10-2 2 2 2"/>',
    panel_left_open: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/><path d="m13 10 2 2-2 2"/>',
    dock_to_left: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9.5 4v16"/>',
    menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
    more_horiz: '<circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    more_vert: '<circle cx="12" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
    open_in_full: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
    open_in_new: '<path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
    view_agenda: '<rect x="3.5" y="4" width="17" height="6.5" rx="1.8"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="1.8"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    shelves: '<path d="M4 4v16"/><path d="M20 4v16"/><path d="M4 9h16"/><path d="M4 16h16"/><path d="M7.5 9V6.5h3V9"/><path d="M13 16v-3.5h3.5V16"/>',

    // Actions & Editing
    add: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    remove: '<path d="M5 12h14"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    done: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    check_circle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.4 2.4 4.8-5.2"/>',
    check_box_outline_blank: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
    task_alt: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.3 2.3 4.9-5"/>',
    verified: '<path d="M12 3l2.2 1.8 2.8-.2 1.1 2.6 2.3 1.7-.7 2.8.7 2.8-2.3 1.7-1.1 2.6-2.8-.2L12 21l-2.2-1.8-2.8.2-1.1-2.6-2.3-1.7.7-2.8-.7-2.8 2.3-1.7 1.1-2.6 2.8.2L12 3Z"/><path d="m9 12.2 2 2 4-4.2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.9-3.9"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    tune: '<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h4"/><path d="M12 17h8"/><circle cx="10" cy="17" r="2"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    edit_note: '<path d="M4 6h12"/><path d="M4 10.5h12"/><path d="M4 15h7"/><path d="m14.5 18.5 5-5 1.5 1.5-5 5-2 .5.5-2Z"/>',
    edit_document: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M14 3v5h5"/><path d="M18.5 3.5a2.1 2.1 0 0 1 3 3L14 14l-3.5.8.8-3.5Z"/>',
    draw: '<path d="m15 5 4 4"/><path d="M3 21c3 0 5-2 5-5 0-1.5 1-3 3-3"/><path d="m13.5 6.5 4 4L10 18H6v-4l7.5-7.5Z"/>',
    feather: '<path d="M20.2 4.8a6 6 0 0 0-8.5 0L5 11.5V19h7.5l6.7-6.7a6 6 0 0 0 1-7.5Z"/><path d="M16 8 3 21"/><path d="M17.5 15H9"/>',
    delete: '<path d="M3 6h18"/><path d="M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6"/><path d="M19 6v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M16 21v-7H8v7"/><path d="M8 3v4h7"/>',
    download: '<path d="M12 4v11"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M4 19h16"/>',
    upload_file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M12 17v-6"/><path d="m9.5 13.5 2.5-2.5 2.5 2.5"/>',
    content_copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    content_cut: '<circle cx="6.5" cy="7.5" r="2.5"/><circle cx="6.5" cy="16.5" r="2.5"/><path d="M20 5 8.5 14.5"/><path d="M14.5 14.5 20 19"/><path d="M8.5 9.5 12 12"/>',
    content_paste: '<rect x="8" y="3" width="8" height="3.5" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/>',
    crop_square: '<rect x="4" y="4" width="16" height="16" rx="2.5"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
    scissors: '<circle cx="6.5" cy="7.5" r="2.5"/><circle cx="6.5" cy="16.5" r="2.5"/><path d="M20 5 8.5 14.5"/><path d="M14.5 14.5 20 19"/><path d="M8.5 9.5 12 12"/>',
    center_focus_strong: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8"/><path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8"/><path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16"/><path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><circle cx="12" cy="12" r="3"/>',
    focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="M2 12h2"/><path d="M20 12h2"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    autorenew: '<path d="M20 11a8 8 0 0 0-14.9-4"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4"/><path d="M20 20v-5h-5"/>',
    replay: '<path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    sort: '<path d="M4 7h16"/><path d="M4 12h11"/><path d="M4 17h6"/>',
    swap_vert: '<path d="m8 6 0 12"/><path d="m5 9 3-3 3 3"/><path d="m16 18 0-12"/><path d="m13 15 3 3 3-3"/>',
    push_pin: '<path d="m12 17 0 5"/><path d="M9 4h6l-1 6 3 3v1H7v-1l3-3-1-6Z"/>',
    attach: '<path d="m21.4 11.1-9.2 9.2a5 5 0 0 1-7.1-7.1l9.2-9.2a3.3 3.3 0 0 1 4.7 4.7l-9.2 9.2a1.7 1.7 0 0 1-2.4-2.4l8.5-8.5"/>',
    add_link: '<path d="M10 13a5 5 0 0 0 7.1.3l2.1-2.1a5 5 0 0 0-7.1-7.1l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.1-.3l-2.1 2.1a5 5 0 0 0 7.1 7.1l1.2-1.2"/>',
    visibility: '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    preview: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><circle cx="12" cy="14.5" r="2.2"/>',

    // Communication & Chat
    chat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.5-5A8.5 8.5 0 1 1 21 11.5Z"/>',
    chat_bubble: '<path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.5-5A8.5 8.5 0 1 1 21 11.5Z"/>',
    add_comment: '<path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.5-5A8.5 8.5 0 1 1 21 11.5Z"/><path d="M12 8.5v6"/><path d="M9 11.5h6"/>',
    forum: '<path d="M14 9a2 2 0 0 1-2 2H6l-3 3V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2Z"/><path d="M18 9h1a2 2 0 0 1 2 2v9l-3-3h-6a2 2 0 0 1-2-2v-1"/>',
    ask: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 3.7"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor" stroke="none"/>',
    format_quote: '<path d="M10 11H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3a1 1 0 0 1 1 1v6c0 2.5-1.5 4.2-4 5"/><path d="M20 11h-4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3a1 1 0 0 1 1 1v6c0 2.5-1.5 4.2-4 5"/>',
    record_voice_over: '<circle cx="9.5" cy="8.5" r="3.2"/><path d="M3.5 19.5a6 6 0 0 1 12 0"/><path d="M16.5 8.5a4 4 0 0 1 0 5"/><path d="M19 6a7.5 7.5 0 0 1 0 10"/>',
    podcasts: '<circle cx="12" cy="11" r="2"/><path d="M12 13v7"/><path d="M8.2 14.8a5.5 5.5 0 1 1 7.6 0"/><path d="M5.5 17.5a9.2 9.2 0 1 1 13 0"/>',
    audio: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    wave: '<path d="M3 12h2l2-5 3 10 3-8 2 5 2-2h4"/>',
    subtitles: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 13h4"/><path d="M14 13h3"/><path d="M7 16h3"/><path d="M13 16h4"/>',
    emoticon: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2"/><circle cx="9.2" cy="10" r="0.9" fill="currentColor" stroke="none"/><circle cx="14.8" cy="10" r="0.9" fill="currentColor" stroke="none"/>',
    languages: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',

    // AI, Learning & Cognition (DSH/ZCode geometric minimalism — crisp hairline star, zero blobby Material/2px strokes)
    auto_awesome: '<path d="M12 3.2 13.9 9.1 19.8 11 13.9 12.9 12 18.8 10.1 12.9 4.2 11 10.1 9.1 12 3.2Z"/><path d="M18.6 15.2 19.3 17.3 21.4 18 19.3 18.7 18.6 20.8 17.9 18.7 15.8 18 17.9 17.3 18.6 15.2Z"/>',
    sparkles: '<path d="M12 3.2 13.9 9.1 19.8 11 13.9 12.9 12 18.8 10.1 12.9 4.2 11 10.1 9.1 12 3.2Z"/><path d="M18.6 15.2 19.3 17.3 21.4 18 19.3 18.7 18.6 20.8 17.9 18.7 15.8 18 17.9 17.3 18.6 15.2Z"/>',
    auto_fix_high: '<path d="m15 4 5 5L8 21l-5-5Z"/><path d="m12.5 6.5 5 5"/><path d="M5 4v3"/><path d="M3.5 5.5h3"/>',
    bolt: '<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12Z"/>',
    local_fire_department: '<path d="M12 3.2c1.8 2.4 4.8 4.9 4.8 9.2a4.8 4.8 0 1 1-9.6 0c0-2 .8-3.8 2-5.1.1 1.6 1 2.6 2 2.9-.5-2.3.2-5 1.8-7Z"/>',
    smart_toy: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4"/><circle cx="9.5" cy="13.5" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="13.5" r="1" fill="currentColor" stroke="none"/><path d="M9.5 16.5h5"/>',
    psychology: '<path d="M12 4a6.5 6.5 0 0 0-4 11.6V19a1.5 1.5 0 0 0 1.5 1.5h5A1.5 1.5 0 0 0 16 19v-3.4A6.5 6.5 0 0 0 12 4Z"/><path d="M9.5 20.5h5"/><path d="M12 8v4l2 1.5"/>',
    psychology_alt: '<path d="M12 4a6.5 6.5 0 0 0-4 11.6V19a1.5 1.5 0 0 0 1.5 1.5h5A1.5 1.5 0 0 0 16 19v-3.4A6.5 6.5 0 0 0 12 4Z"/><path d="M10.4 9.2a1.7 1.7 0 0 1 3.2.7c0 1.2-1.6 1.5-1.6 2.5"/><circle cx="12" cy="15.2" r="0.7" fill="currentColor" stroke="none"/>',
    neurology: '<path d="M9.5 4.5A3.5 3.5 0 0 0 6 8a3.2 3.2 0 0 0-1.5 5.8A3.5 3.5 0 0 0 8 19.5h1.5V4.5Z"/><path d="M14.5 4.5A3.5 3.5 0 0 1 18 8a3.2 3.2 0 0 1 1.5 5.8A3.5 3.5 0 0 1 16 19.5h-1.5V4.5Z"/><path d="M9.5 9.5h5"/><path d="M9.5 14.5h5"/>',
    thinking: '<circle cx="12" cy="10" r="6"/><path d="M9.5 18.5h5"/><path d="M10.5 21h3"/><path d="M10 9.5c0-1.1.9-2 2-2s2 .9 2 2"/>',
    concept: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="m6.7 7.3 3.1 2.7"/><path d="m17.3 7.3-3.1 2.7"/><path d="m6.7 16.7 3.1-2.7"/><path d="m17.3 16.7-3.1-2.7"/>',
    hub: '<circle cx="12" cy="12" r="2.8"/><circle cx="12" cy="4.5" r="1.8"/><circle cx="5.5" cy="17.5" r="1.8"/><circle cx="18.5" cy="17.5" r="1.8"/><path d="M12 6.3v2.9"/><path d="m7 16.3 2.8-2.3"/><path d="m17 16.3-2.8-2.3"/>',
    account_tree: '<rect x="3" y="4" width="5" height="5" rx="1.2"/><rect x="16" y="4" width="5" height="5" rx="1.2"/><rect x="16" y="15" width="5" height="5" rx="1.2"/><path d="M8 6.5h8"/><path d="M11 6.5v11h5"/>',
    git_branch: '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 8.2v7.6"/><path d="M18 10.2c0 4-3 5.8-12 5.8"/>',
    fork: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M6 8v2a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4V8"/><path d="M12 14v2"/>',
    call_merge: '<path d="M12 4v10"/><path d="m8.5 7.5 3.5-3.5 3.5 3.5"/><path d="M6 20c0-3.5 2.5-6 6-6s6 2.5 6 6"/>',
    school: '<path d="m2 9.5 10-5 10 5-10 5-10-5Z"/><path d="M6 11.5V16c0 1.8 2.7 3.2 6 3.2s6-1.4 6-3.2v-4.5"/><path d="M22 9.5V16"/>',
    graduation_cap: '<path d="m2 9.5 10-5 10 5-10 5-10-5Z"/><path d="M6 11.5V16c0 1.8 2.7 3.2 6 3.2s6-1.4 6-3.2v-4.5"/><path d="M22 9.5V16"/>',
    study: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z"/>',
    book_open: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z"/>',
    menu_book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z"/>',
    auto_stories: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z"/><path d="M7.5 8h2"/><path d="M14.5 8h2"/>',
    local_library: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z"/>',
    library_books: '<rect x="7" y="4" width="13" height="14" rx="2"/><path d="M11 8h5"/><path d="M11 12h5"/><path d="M4 8v10a2 2 0 0 0 2 2h10"/>',
    library_add: '<rect x="7" y="4" width="13" height="14" rx="2"/><path d="M13.5 8v6"/><path d="M10.5 11h6"/><path d="M4 8v10a2 2 0 0 0 2 2h10"/>',
    history_edu: '<path d="M5 19V6a2 2 0 0 1 2-2h9l3 3v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Z"/><path d="M9 9h6"/><path d="M9 13h4"/>',
    quiz: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9.6 9.5a2.4 2.4 0 0 1 4.7.8c0 1.5-2.3 2-2.3 3.2"/><circle cx="12" cy="16.5" r="0.8" fill="currentColor" stroke="none"/>',
    exam: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 8h6"/><path d="M9 12h6"/><path d="m9 16 1.5 1.5L14 14"/>',
    fact_check: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 9h4"/><path d="M8 13h3"/><path d="m14 13.5 1.5 1.5 3-3.2"/>',
    fsrs: '<rect x="4" y="6" width="13" height="14" rx="2"/><path d="M8 6V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-1"/>',
    quest: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="m9.5 12 1.8 1.8 3.5-3.8"/>',
    feynman: '<circle cx="12" cy="7.5" r="3"/><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0"/><path d="M17.5 7.5h3"/><path d="M19 6v3"/>',
    companion: '<circle cx="9" cy="8.5" r="2.8"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="16.5" cy="9.5" r="2.2"/><path d="M15.5 19a4.5 4.5 0 0 1 5 0"/>',
    goal: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    plan: '<rect x="4" y="4.5" width="16" height="16" rx="2.5"/><path d="M8 3v3"/><path d="M16 3v3"/><path d="M4 9.5h16"/><path d="m9 14.5 2 2 4-4"/>',
    todo: '<path d="M9 7h11"/><path d="M9 12h11"/><path d="M9 17h11"/><path d="m4 7 1.3 1.3L7.5 6"/><path d="m4 12 1.3 1.3L7.5 11"/><circle cx="5.5" cy="17" r="1.3"/>',
    event_note: '<rect x="4" y="4.5" width="16" height="16" rx="2.5"/><path d="M8 3v3"/><path d="M16 3v3"/><path d="M4 9.5h16"/><path d="M8 13.5h8"/><path d="M8 17h5"/>',
    summarize: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 9h8"/><path d="M8 13h8"/><path d="M8 17h5"/>',
    compact: '<path d="m7 4 5 4 5-4"/><path d="m7 20 5-4 5 4"/><path d="M4 12h16"/>',
    inspector: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M14 4v16"/><path d="M7 9h4"/><path d="M7 13h4"/>',

    // Documents, Notes & Files
    article: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8.5h8"/><path d="M8 12.5h8"/><path d="M8 16.5h5"/>',
    description: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
    draft: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
    note: '<path d="M6 3.5h12a2 2 0 0 1 2 2V15l-5.5 5.5H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M14.5 20.5V15H20"/>',
    note_add: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M12 11.5v5"/><path d="M9.5 14h5"/>',
    picture_as_pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M8.5 15.5h2a1.5 1.5 0 0 0 0-3h-2v5"/>',
    slideshow: '<rect x="3" y="4.5" width="18" height="12.5" rx="2"/><path d="M12 17v3.5"/><path d="M8.5 20.5h7"/><path d="m10.5 8.8 4 2.2-4 2.2Z"/>',
    table_chart: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17"/><path d="M9.5 9.5v10"/><path d="M15 9.5v10"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.5"/><path d="m20.5 15.5-5-4.5-6.5 6.5"/>',
    folder: '<path d="M3.5 6.5A2 2 0 0 1 5.5 4.5h4l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11Z"/>',
    folder_off: '<path d="m3 3 18 18"/><path d="M3.5 6.5v11a2 2 0 0 0 2 2h11"/><path d="M9.5 4.5l2 2h7a2 2 0 0 1 2 2v7"/>',
    create_new_folder: '<path d="M3.5 6.5A2 2 0 0 1 5.5 4.5h4l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11Z"/><path d="M12 10.5v5"/><path d="M9.5 13h5"/>',
    drive_file_move: '<path d="M3.5 6.5A2 2 0 0 1 5.5 4.5h4l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11Z"/><path d="M9.5 13h5"/><path d="m12.5 10.5 2.5 2.5-2.5 2.5"/>',
    database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
    deployed_code_history: '<path d="m12 3 7.5 4.3v8.4L12 20l-7.5-4.3V7.3L12 3Z"/><path d="M12 12v8"/><path d="m12 12 7.5-4.7"/><path d="m12 12-7.5-4.7"/>',

    // STEM, Analytics & Progress
    analytics: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M8 16v-4"/><path d="M12 16V9"/><path d="M16 16v-6"/>',
    insights: '<path d="M4 17.5 9 12l4 3.5L20 7.5"/><path d="M15.5 7.5H20V12"/>',
    trending_up: '<path d="M3.5 16.5 9.5 10.5l4 4L20.5 7.5"/><path d="M15.5 7.5h5v5"/>',
    chart_line: '<path d="M4 19.5h16"/><path d="M4 4.5v15"/><path d="m7.5 14.5 4-4 3 2.5 4.5-5.5"/>',
    monitor_heart: '<path d="M3 12h4l2.2-5 3.6 10 2.2-5H21"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v5.5L5.2 17.8A2 2 0 0 0 7 20.5h10a2 2 0 0 0 1.8-2.7L14 8.5V3"/><path d="M7.5 15h9"/>',
    microscope: '<path d="M6 19.5h12"/><path d="M10 19.5v-3"/><path d="M13 4.5 9.5 12l3 1.5L16 6Z"/><path d="M14.5 9.5A5 5 0 0 1 16 19.5"/>',
    telescope: '<path d="m4 11 13-5 2.5 5.5-13 5Z"/><path d="m11 14-3 7"/><path d="m13 13 4 8"/>',
    cone_3d: '<path d="M12 3 4.5 17.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3L12 3Z"/><ellipse cx="12" cy="17.5" rx="7.5" ry="2.5"/>',
    sprout: '<path d="M12 20v-9"/><path d="M12 13c-4.5 0-7-2.5-7-7 4.5 0 7 2.5 7 7Z"/><path d="M12 11c4 0 6.5-2.2 6.5-6.5-4 0-6.5 2.2-6.5 6.5Z"/>',
    pets: '<circle cx="7.5" cy="9" r="1.6"/><circle cx="11" cy="6.8" r="1.6"/><circle cx="14.8" cy="7.2" r="1.6"/><circle cx="17.5" cy="10.2" r="1.6"/><path d="M12 12c-3 0-5 2.4-5 4.6 0 1.6 1.2 2.4 2.7 2.4 1 0 1.6-.4 2.3-.4s1.3.4 2.3.4c1.5 0 2.7-.8 2.7-2.4 0-2.2-2-4.6-5-4.6Z"/>',
    bird: '<path d="M16 7h.01"/><path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20"/><path d="m20 7 2 .5-2 .5"/><path d="M10 18v3"/><path d="M14 17.75V21"/>',

    // Theme, Media, Controls & Misc
    dark_mode: '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/>',
    light_mode: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2"/><path d="M12 19v2"/><path d="m5.6 5.6 1.4 1.4"/><path d="m17 17 1.4 1.4"/><path d="M3 12h2"/><path d="M19 12h2"/><path d="m5.6 18.4 1.4-1.4"/><path d="m17 7 1.4-1.4"/>',
    contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" opacity="0.22"/><path d="M12 3v18"/>',
    style: '<rect x="5" y="4" width="11" height="15" rx="2" transform="rotate(-8 10.5 11.5)"/><rect x="9" y="5" width="10" height="14" rx="2" transform="rotate(6 14 12)"/>',
    play_arrow: '<path d="m7 5.5 12 6.5-12 6.5Z"/>',
    stop_circle: '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
    skip_next: '<path d="m6 6 9 6-9 6Z"/><path d="M18 6v12"/>',
    skip_previous: '<path d="m18 6-9 6 9 6Z"/><path d="M6 6v12"/>',
    timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5"/><path d="M9.5 3h5"/>',
    hourglass_top: '<path d="M6 3h12"/><path d="M6 21h12"/><path d="M7.5 3v3.5a4.5 4.5 0 0 0 4.5 4.5 4.5 4.5 0 0 0 4.5-4.5V3"/><path d="M7.5 21v-3.5a4.5 4.5 0 0 1 4.5-4.5 4.5 4.5 0 0 1 4.5 4.5V21"/>',
    progress_activity: '<path d="M12 3a9 9 0 1 1-6.36 2.64"/>',
    keyboard: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01"/><path d="M10.5 10h.01"/><path d="M14 10h.01"/><path d="M17 10h.01"/><path d="M8 14h8"/>',
    extension: '<path d="M10 4.5a2 2 0 1 1 4 0V6h4a1.5 1.5 0 0 1 1.5 1.5v4h-1.5a2 2 0 1 0 0 4h1.5v3a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18.5v-11A1.5 1.5 0 0 1 6 6h4V4.5Z"/>',
    badge: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="11.5" r="2"/><path d="M6.5 16a3 3 0 0 1 5 0"/><path d="M14 10h4"/><path d="M14 13.5h3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r="0.8" fill="currentColor" stroke="none"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none"/>',
    warning: '<path d="M10.3 4.3a2 2 0 0 1 3.4 0l7.1 12.2A2 2 0 0 1 19.1 19.5H4.9a2 2 0 0 1-1.7-3Z"/><path d="M12 9.5v4"/><circle cx="12" cy="16.2" r="0.8" fill="currentColor" stroke="none"/>',
    camera: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z"/><circle cx="12" cy="13" r="3"/>',
    send: '<path d="m21 3-9.5 9.5"/><path d="m21 3-6.5 18-3-7.5L4 10.5Z"/>',
    mic: '<rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3"/>',
});

const FALLBACK_ICON_PATH = '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>';

export function resolveSvgIconMarkup(iconName = '') {
    const key = String(iconName || '').trim().toLowerCase();
    const inner = DSH_SVG_ICON_PATHS[key] || FALLBACK_ICON_PATH;
    const isSpinning = key === 'progress_activity';
    const extraClass = isSpinning ? ' dsh-icon-svg--spin' : '';
    return `<svg class="dsh-icon-svg${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

export function extractIconNameFromElement(el) {
    if (!el) return '';
    // Prefer fresh text nodes when JS mutated textContent (e.g. el.textContent = 'light_mode')
    let rawText = '';
    for (const child of el.childNodes || []) {
        if (child.nodeType === 3) {
            rawText += child.nodeValue || '';
        }
    }
    const cleanText = rawText.trim().toLowerCase();
    if (cleanText && /^[a-z0-9_]+$/.test(cleanText)) {
        return cleanText;
    }
    const stored = String(el.dataset?.dshIconName || el.dataset?.lucideOriginalIcon || '').trim().toLowerCase();
    return stored;
}

export function hydrateSvgIconElement(el) {
    if (!el || !el.classList?.contains?.('material-symbols-outlined')) {
        return false;
    }
    const name = extractIconNameFromElement(el);
    if (!name) return false;

    const existingSvg = el.querySelector?.(':scope > svg.dsh-icon-svg');
    const hasOnlySvg = existingSvg && el.childNodes.length === 1;
    if (hasOnlySvg && el.dataset?.dshIconName === name && el.classList.contains('dsh-svg-icon')) {
        return false;
    }

    el.dataset.dshIconName = name;
    el.classList.add('dsh-svg-icon');
    el.innerHTML = resolveSvgIconMarkup(name);
    return true;
}

export function hydrateAllSvgIcons(root = null) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    let count = 0;
    if (root.classList?.contains?.('material-symbols-outlined')) {
        if (hydrateSvgIconElement(root)) count += 1;
    }
    const nodes = root.querySelectorAll('.material-symbols-outlined');
    for (const node of nodes) {
        if (hydrateSvgIconElement(node)) count += 1;
    }
    return count;
}

export function installSvgIconHydrator(doc = (typeof document !== 'undefined' ? document : null)) {
    if (!doc?.documentElement) {
        return { disconnect() {}, hydrateAll() { return 0; } };
    }

    let isMutating = false;
    const safeHydrate = (target) => {
        if (isMutating || !target) return 0;
        isMutating = true;
        try {
            return hydrateAllSvgIcons(target);
        } finally {
            isMutating = false;
        }
    };

    safeHydrate(doc);

    const ObserverCtor = doc.defaultView?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    if (!ObserverCtor) {
        return {
            disconnect() {},
            hydrateAll: () => safeHydrate(doc),
        };
    }

    const observer = new ObserverCtor((mutations) => {
        if (isMutating) return;
        isMutating = true;
        try {
            for (const m of mutations) {
                if (m.type === 'characterData') {
                    const parent = m.target?.parentElement;
                    if (parent?.classList?.contains('material-symbols-outlined')) {
                        hydrateSvgIconElement(parent);
                    }
                    continue;
                }
                if (m.type === 'childList') {
                    if (m.target?.classList?.contains?.('material-symbols-outlined')) {
                        hydrateSvgIconElement(m.target);
                        continue;
                    }
                    for (const added of m.addedNodes || []) {
                        if (added?.nodeType === 1) {
                            hydrateAllSvgIcons(added);
                        } else if (added?.nodeType === 3 && m.target?.classList?.contains?.('material-symbols-outlined')) {
                            hydrateSvgIconElement(m.target);
                        }
                    }
                }
            }
        } finally {
            isMutating = false;
        }
    });

    observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
    });

    const api = {
        disconnect() {
            observer.disconnect();
        },
        hydrateAll(target = doc) {
            return safeHydrate(target || doc);
        },
    };
    if (doc.defaultView) {
        doc.defaultView.__unistudySvgHydrator = api;
        doc.defaultView.unistudyLucideIcons = {
            refresh: () => api.hydrateAll(doc),
            render: (root) => api.hydrateAll(root || doc),
        };
    }
    return api;
}
