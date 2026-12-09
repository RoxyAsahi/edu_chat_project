/**
 * Official Lucide Icon Hydrator (ZCode × DSH optical stroke standard).
 * Maps every UI icon token across UniStudy to genuine official Lucide icons from
 * `vendor/lucide.min.js` (`window.lucide.icons`), rendered with crisp proportional
 * `stroke-width="1.65"` (no `non-scaling-stroke` bloat) and watched via MutationObserver.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_LUCIDE_STROKE_WIDTH = '1.65';

export const LUCIDE_ICON_MAP = Object.freeze({
    account_tree: 'GitFork',
    activity: 'Activity',
    add: 'Plus',
    add_comment: 'MessageSquarePlus',
    add_link: 'Link2',
    analytics: 'ChartNoAxesCombined',
    arrow_back: 'ArrowLeft',
    arrow_circle_up: 'CircleArrowUp',
    arrow_forward: 'ArrowRight',
    article: 'FileText',
    ask: 'CircleHelp',
    assistant: 'Bot',
    attach: 'Paperclip',
    audio: 'Headphones',
    auto_awesome: 'Sparkles',
    auto_fix_high: 'WandSparkles',
    auto_stories: 'BookOpenText',
    autorenew: 'RefreshCw',
    award: 'Award',
    badge: 'IdCard',
    ban: 'Ban',
    bird: 'Bird',
    bolt: 'Zap',
    book_open: 'BookOpen',
    bug: 'Bug',
    cable: 'Cable',
    calculator: 'Calculator',
    call_merge: 'GitMerge',
    camera: 'Camera',
    camera_alt: 'Camera',
    cards_star: 'Layers',
    center_focus_strong: 'Scan',
    chart_line: 'TrendingUp',
    chat: 'MessageSquare',
    chat_bubble: 'MessageCircle',
    chat_spark: 'Sparkles',
    check: 'Check',
    check_box: 'SquareCheckBig',
    check_box_outline_blank: 'Square',
    check_circle: 'CircleCheck',
    checklist: 'ListTodo',
    chevron_down: 'ChevronDown',
    chevron_left: 'ChevronLeft',
    chevron_right: 'ChevronRight',
    chevrons_up_down: 'ChevronsUpDown',
    close: 'X',
    close_fullscreen: 'Minimize2',
    code_blocks: 'Code2',
    compact: 'FoldVertical',
    companion: 'Users',
    compress: 'Minimize2',
    concept: 'Network',
    cone_3d: 'Cone',
    content_copy: 'Copy',
    content_cut: 'Scissors',
    content_paste: 'ClipboardPaste',
    contrast: 'Contrast',
    create_new_folder: 'FolderPlus',
    crop: 'Crop',
    crop_square: 'Square',
    dark_mode: 'Moon',
    dashboard: 'LayoutDashboard',
    database: 'Database',
    delete: 'Trash2',
    deployed_code_history: 'Boxes',
    description: 'FileText',
    deselect: 'ListX',
    dices: 'Dices',
    doc: 'FileText',
    dock_to_left: 'PanelRight',
    done: 'Check',
    download: 'Download',
    draft: 'File',
    drafts: 'MailOpen',
    drag_indicator: 'GripVertical',
    draw: 'PenTool',
    drive_file_move: 'FolderInput',
    edit: 'Pencil',
    edit_document: 'FilePenLine',
    edit_note: 'NotebookPen',
    emoticon: 'Smile',
    error: 'TriangleAlert',
    event_note: 'CalendarDays',
    exam: 'ClipboardList',
    expand_more: 'ChevronDown',
    extension: 'Puzzle',
    eye: 'Eye',
    fact_check: 'ClipboardCheck',
    favorite: 'Heart',
    feather: 'Feather',
    feynman: 'Presentation',
    flag: 'Flag',
    flask: 'FlaskConical',
    focus: 'Focus',
    folder: 'Folder',
    folder_off: 'FolderX',
    fork: 'GitFork',
    format_quote: 'Quote',
    forum: 'MessagesSquare',
    fsrs: 'Layers',
    git_branch: 'GitBranch',
    goal: 'Target',
    graduation_cap: 'GraduationCap',
    help: 'CircleHelp',
    history_edu: 'ScrollText',
    home: 'House',
    hourglass_top: 'Hourglass',
    hub: 'Network',
    image: 'Image',
    info: 'Info',
    insights: 'ChartNoAxesCombined',
    inspector: 'PanelRightOpen',
    keyboard: 'Keyboard',
    keyboard_arrow_down: 'ChevronDown',
    keyboard_arrow_up: 'ChevronUp',
    languages: 'Languages',
    layers: 'Layers',
    library: 'Library',
    library_add: 'BookPlus',
    library_books: 'LibraryBig',
    light_mode: 'Sun',
    lightbulb: 'Lightbulb',
    local_fire_department: 'Flame',
    local_library: 'BookOpen',
    lock: 'Lock',
    lock_open: 'LockOpen',
    mark_chat_unread: 'MessageCircleMore',
    menu: 'Menu',
    menu_book: 'BookOpen',
    mic: 'Mic',
    microscope: 'Microscope',
    monitor: 'Monitor',
    monitor_heart: 'HeartPulse',
    mood: 'Smile',
    more_horiz: 'Ellipsis',
    more_vert: 'EllipsisVertical',
    mouse: 'Mouse',
    mouse_pointer_click: 'MousePointerClick',
    move_horizontal: 'MoveHorizontal',
    navigate_before: 'ChevronLeft',
    navigate_next: 'ChevronRight',
    neurology: 'BrainCircuit',
    new_releases: 'BadgeCheck',
    note: 'StickyNote',
    note_add: 'FilePlus2',
    notebook: 'Notebook',
    open_in_full: 'Maximize2',
    open_in_new: 'ExternalLink',
    panel_left: 'PanelLeft',
    panel_left_close: 'PanelLeftClose',
    panel_left_open: 'PanelLeftOpen',
    pause: 'Pause',
    person: 'User',
    pets: 'PawPrint',
    picture_as_pdf: 'FileText',
    plan: 'CalendarCheck',
    play_arrow: 'Play',
    plug: 'Plug',
    podcasts: 'Podcast',
    post_add: 'FilePlus2',
    preview: 'Eye',
    progress_activity: 'LoaderCircle',
    projector: 'Projector',
    psychology: 'Brain',
    psychology_alt: 'CircleHelp',
    push_pin: 'Pin',
    puzzle: 'Puzzle',
    quest: 'Compass',
    quiz: 'CircleHelp',
    rabbit: 'Rabbit',
    radio_button_unchecked: 'Circle',
    record_voice_over: 'Mic',
    refresh: 'RefreshCw',
    remove: 'Minus',
    replay: 'RotateCcw',
    restart_alt: 'RotateCw',
    rotate_3d: 'Rotate3d',
    save: 'Save',
    school: 'GraduationCap',
    science: 'FlaskConical',
    scissors: 'Scissors',
    search: 'Search',
    search_off: 'SearchX',
    select_all: 'ListChecks',
    send: 'Send',
    settings: 'Settings',
    shelves: 'LibraryBig',
    shield_check: 'ShieldCheck',
    shuffle: 'Shuffle',
    skip_next: 'SkipForward',
    skip_previous: 'SkipBack',
    slideshow: 'Presentation',
    smart_toy: 'Bot',
    sort: 'ArrowUpDown',
    sparkles: 'Sparkles',
    sports_esports: 'Gamepad2',
    sprout: 'Sprout',
    stadia_controller: 'Gamepad2',
    star: 'Star',
    stop_circle: 'CircleStop',
    store: 'Store',
    study: 'BookOpen',
    style: 'PanelsTopLeft',
    subtitles: 'Captions',
    summarize: 'FileText',
    swap_vert: 'ArrowUpDown',
    system_update_alt: 'Download',
    table_chart: 'Table',
    tag: 'Tag',
    target: 'Target',
    task_alt: 'CircleCheck',
    telescope: 'Telescope',
    terminal: 'Terminal',
    text_snippet: 'FileText',
    thinking: 'Brain',
    timeline: 'History',
    timer: 'Timer',
    todo: 'ListTodo',
    trending_up: 'TrendingUp',
    trophy: 'Trophy',
    tune: 'SlidersHorizontal',
    undo: 'Undo2',
    unfold_less: 'ChevronsUp',
    unfold_more: 'ChevronsDown',
    upload_file: 'FileUp',
    verified: 'BadgeCheck',
    view_agenda: 'Rows2',
    visibility: 'Eye',
    visibility_off: 'EyeOff',
    volume_up: 'Volume2',
    warning: 'TriangleAlert',
    wave: 'AudioWaveform',
    waves: 'Waves',
    waypoints: 'Waypoints',
    wrench: 'Wrench',
    zoom_in: 'ZoomIn',
});

function toKebabCase(value = '') {
    return String(value || '')
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/[\s_]+/g, '-')
        .toLowerCase();
}

export function resolveLucideIconName(token = '') {
    const raw = String(token || '').trim();
    if (!raw) return '';
    const lower = raw.toLowerCase();
    return LUCIDE_ICON_MAP[lower] || LUCIDE_ICON_MAP[raw] || raw;
}

export function extractIconNameFromElement(el) {
    if (!el) return '';
    let rawText = '';
    for (const child of el.childNodes || []) {
        if (child.nodeType === 3) {
            rawText += child.nodeValue || '';
        }
    }
    const cleanText = rawText.trim();
    if (cleanText && /^[a-zA-Z0-9_-]+$/.test(cleanText)) {
        return cleanText.toLowerCase();
    }
    return String(el.dataset?.dshIconName || el.dataset?.lucideOriginalIcon || '').trim().toLowerCase();
}

function getLucideIconsRegistry(doc, explicitIcons) {
    if (explicitIcons && typeof explicitIcons === 'object') {
        return explicitIcons;
    }
    const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    return win?.lucide?.icons || null;
}

function createLucideSvgElement(doc, lucideName, iconNode, token) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('xmlns', SVG_NS);
    svg.setAttribute('width', '1em');
    svg.setAttribute('height', '1em');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', DEFAULT_LUCIDE_STROKE_WIDTH);
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.classList.add('lucide', 'unistudy-lucide-icon', 'dsh-icon-svg', `lucide-${toKebabCase(lucideName)}`);
    if (token === 'progress_activity' || lucideName === 'LoaderCircle') {
        svg.classList.add('dsh-icon-svg--spin');
    }

    // Paint outer house silhouette before inner doorway so active solid-fill rail styles can punch out the door cleanly.
    const orderedNodes = lucideName === 'House' && Array.isArray(iconNode) && iconNode.length === 2
        ? [iconNode[1], iconNode[0]]
        : iconNode;

    for (const [tagName, attrs] of orderedNodes) {
        const child = doc.createElementNS(SVG_NS, tagName);
        for (const [attrName, attrVal] of Object.entries(attrs || {})) {
            child.setAttribute(attrName, String(attrVal));
        }
        svg.appendChild(child);
    }

    return svg;
}

export function hydrateSvgIconElement(el, options = {}) {
    if (!el || !el.classList?.contains?.('material-symbols-outlined')) {
        return false;
    }
    const doc = el.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const icons = getLucideIconsRegistry(doc, options.lucideIcons);
    if (!doc || !icons) {
        return false;
    }

    const token = extractIconNameFromElement(el);
    if (!token) return false;

    const lucideName = resolveLucideIconName(token);
    const iconNode = icons[lucideName] || icons.CircleDot || icons.Circle;
    if (!iconNode) return false;

    const existingSvg = el.querySelector?.(':scope > svg.dsh-icon-svg');
    const hasOnlySvg = existingSvg && el.childNodes.length === 1;
    if (hasOnlySvg && el.dataset?.dshIconName === token && el.dataset?.lucideRendered === lucideName && el.classList.contains('dsh-svg-icon')) {
        return false;
    }

    el.dataset.dshIconName = token;
    el.dataset.lucideOriginalIcon = token;
    el.dataset.lucideRendered = lucideName;
    el.classList.add('dsh-svg-icon');
    el.replaceChildren(createLucideSvgElement(doc, lucideName, iconNode, token));
    return true;
}

export function hydrateAllSvgIcons(root = null, options = {}) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    let count = 0;
    if (root.classList?.contains?.('material-symbols-outlined')) {
        if (hydrateSvgIconElement(root, options)) count += 1;
    }
    const nodes = root.querySelectorAll('.material-symbols-outlined');
    for (const node of nodes) {
        if (hydrateSvgIconElement(node, options)) count += 1;
    }
    return count;
}

export function installSvgIconHydrator(doc = (typeof document !== 'undefined' ? document : null), options = {}) {
    if (!doc?.documentElement) {
        return { disconnect() {}, hydrateAll() { return 0; } };
    }

    let isMutating = false;
    const safeHydrate = (target) => {
        if (isMutating || !target) return 0;
        isMutating = true;
        try {
            return hydrateAllSvgIcons(target, options);
        } finally {
            isMutating = false;
        }
    };

    safeHydrate(doc);

    const ObserverCtor = doc.defaultView?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    let observer = null;
    if (ObserverCtor) {
        observer = new ObserverCtor((mutations) => {
            if (isMutating) return;
            isMutating = true;
            try {
                for (const m of mutations) {
                    if (m.type === 'characterData') {
                        const parent = m.target?.parentElement;
                        if (parent?.classList?.contains('material-symbols-outlined')) {
                            hydrateSvgIconElement(parent, options);
                        }
                        continue;
                    }
                    if (m.type === 'childList') {
                        if (m.target?.classList?.contains?.('material-symbols-outlined')) {
                            hydrateSvgIconElement(m.target, options);
                            continue;
                        }
                        for (const added of m.addedNodes || []) {
                            if (added?.nodeType === 1) {
                                hydrateAllSvgIcons(added, options);
                            } else if (added?.nodeType === 3 && m.target?.classList?.contains?.('material-symbols-outlined')) {
                                hydrateSvgIconElement(m.target, options);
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
    }

    const api = {
        disconnect() {
            observer?.disconnect();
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
