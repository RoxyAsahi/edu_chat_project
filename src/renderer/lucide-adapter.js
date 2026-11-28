(function initUniStudyLucideAdapter() {
  const ICON_MAP = {
    account_tree: 'GitFork',
    activity: 'Activity',
    add: 'Plus',
    add_comment: 'MessageSquarePlus',
    add_link: 'Link2',
    analytics: 'ChartNoAxesCombined',
    article: 'FileText',
    arrow_back: 'ArrowLeft',
    arrow_circle_up: 'CircleArrowUp',
    arrow_forward: 'ArrowRight',
    assistant: 'Bot',
    auto_awesome: 'Sparkles',
    auto_stories: 'BookOpenText',
    autorenew: 'RefreshCw',
    award: 'Award',
    ban: 'Ban',
    bird: 'Bird',
    bolt: 'Zap',
    book_open: 'BookOpen',
    bug: 'Bug',
    cable: 'Cable',
    calculator: 'Calculator',
    camera_alt: 'Camera',
    cards_star: 'Layers',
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
    chevron_right: 'ChevronRight',
    chevrons_up_down: 'ChevronsUpDown',
    close: 'X',
    close_fullscreen: 'Minimize2',
    code_blocks: 'Code2',
    compress: 'Minimize2',
    cone_3d: 'Cone',
    content_copy: 'Copy',
    content_cut: 'Scissors',
    content_paste: 'ClipboardPaste',
    contrast: 'Monitor',
    create_new_folder: 'FolderPlus',
    crop_square: 'Square',
    dark_mode: 'Moon',
    dashboard: 'LayoutDashboard',
    database: 'Database',
    delete: 'Trash2',
    deployed_code_history: 'Boxes',
    description: 'FileText',
    deselect: 'ListX',
    dices: 'Dices',
    dock_to_left: 'PanelRight',
    done: 'Check',
    download: 'Download',
    draft: 'File',
    drafts: 'MailOpen',
    drag_indicator: 'GripVertical',
    drive_file_move: 'FolderInput',
    edit: 'Pencil',
    edit_document: 'FilePenLine',
    edit_note: 'NotepadText',
    error: 'TriangleAlert',
    event_note: 'NotebookText',
    expand_more: 'ChevronDown',
    extension: 'Puzzle',
    eye: 'Eye',
    fact_check: 'ClipboardCheck',
    favorite: 'Heart',
    feather: 'Feather',
    flag: 'Flag',
    flask: 'FlaskConical',
    folder: 'Folder',
    folder_off: 'FolderX',
    format_quote: 'Quote',
    forum: 'MessagesSquare',
    git_branch: 'GitBranch',
    graduation_cap: 'GraduationCap',
    help: 'CircleQuestionMark',
    history_edu: 'ScrollText',
    home: 'House',
    hourglass_top: 'Hourglass',
    hub: 'Network',
    image: 'Image',
    info: 'Info',
    insights: 'ChartNoAxesCombined',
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
    menu_book: 'BookOpen',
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
    note_add: 'FilePlus2',
    notebook: 'Notebook',
    open_in_full: 'Maximize2',
    open_in_new: 'ExternalLink',
    panel_left: 'PanelLeft',
    panel_left_close: 'PanelLeftClose',
    panel_left_open: 'PanelLeftOpen',
    pause: 'Pause',
    person: 'User',
    picture_as_pdf: 'FileText',
    play_arrow: 'Play',
    plug: 'Plug',
    podcasts: 'Podcast',
    post_add: 'FilePlus2',
    preview: 'Eye',
    progress_activity: 'LoaderCircle',
    projector: 'Projector',
    psychology: 'Brain',
    psychology_alt: 'CircleQuestionMark',
    push_pin: 'Pin',
    puzzle: 'Puzzle',
    quiz: 'CircleQuestionMark',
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
    search: 'Search',
    search_off: 'SearchX',
    select_all: 'ListChecks',
    settings: 'Settings',
    shelves: 'Archive',
    shield_check: 'ShieldCheck',
    shuffle: 'Shuffle',
    skip_next: 'SkipForward',
    skip_previous: 'SkipBack',
    smart_toy: 'Bot',
    sort: 'ArrowUpDown',
    sparkles: 'Sparkles',
    sports_esports: 'Gamepad2',
    sprout: 'Sprout',
    stadia_controller: 'Gamepad2',
    star: 'Star',
    stop_circle: 'CircleStop',
    store: 'Store',
    style: 'PanelsTopLeft',
    swap_vert: 'ArrowUpDown',
    system_update_alt: 'Download',
    tag: 'Tag',
    target: 'Target',
    task_alt: 'CircleCheck',
    telescope: 'Telescope',
    terminal: 'Terminal',
    text_snippet: 'FileText',
    timeline: 'History',
    timer: 'Timer',
    trending_up: 'TrendingUp',
    trophy: 'Trophy',
    tune: 'SlidersHorizontal',
    undo: 'Undo2',
    unfold_less: 'ChevronsUp',
    unfold_more: 'ChevronsDown',
    upload_file: 'FileUp',
    visibility: 'Eye',
    visibility_off: 'EyeOff',
    volume_up: 'Volume2',
    waves: 'Waves',
    waypoints: 'Waypoints',
    wrench: 'Wrench',
    zoom_in: 'ZoomIn',
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const lucide = window.lucide;

  if (!lucide?.icons) {
    return;
  }

  function toKebabCase(value) {
    return String(value || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/[\s_]+/g, '-')
      .toLowerCase();
  }

  function getIconToken(node) {
    const textToken = String(node.textContent || '').trim();
    if (textToken) {
      return textToken;
    }
    return String(node.dataset.lucideOriginalIcon || '').trim();
  }

  function createSvgElement(iconName, iconNode) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('xmlns', SVG_NS);
    svg.setAttribute('width', '1em');
    svg.setAttribute('height', '1em');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.95');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.classList.add('lucide', 'unistudy-lucide-icon', `lucide-${toKebabCase(iconName)}`);

    iconNode.forEach(([tagName, attrs]) => {
      const child = document.createElementNS(SVG_NS, tagName);
      Object.entries(attrs || {}).forEach(([name, value]) => {
        child.setAttribute(name, value);
      });
      svg.appendChild(child);
    });

    return svg;
  }

  function renderLucideIcon(node) {
    if (!(node instanceof Element)) {
      return;
    }

    const token = getIconToken(node);
    if (!token) {
      return;
    }

    const iconName = ICON_MAP[token] || token;
    const iconNode = lucide.icons[iconName];
    if (!iconNode) {
      return;
    }

    if (node.dataset.lucideRendered === iconName && node.querySelector(':scope > svg.unistudy-lucide-icon')) {
      return;
    }

    node.dataset.lucideOriginalIcon = token;
    node.dataset.lucideRendered = iconName;
    node.replaceChildren(createSvgElement(iconName, iconNode));
  }

  function renderAll(root = document) {
    if (root instanceof Element && root.matches('.material-symbols-outlined')) {
      renderLucideIcon(root);
    }

    root.querySelectorAll?.('.material-symbols-outlined').forEach(renderLucideIcon);
  }

  let renderQueued = false;
  function queueRender() {
    if (renderQueued) {
      return;
    }
    renderQueued = true;
    const schedule = window.requestAnimationFrame || window.setTimeout;
    schedule(() => {
      renderQueued = false;
      renderAll(document);
    });
  }

  window.unistudyLucideIcons = {
    refresh: () => renderAll(document),
    render: renderAll,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => renderAll(document), { once: true });
  } else {
    renderAll(document);
  }

  const observer = new MutationObserver(queueRender);
  observer.observe(document.documentElement, {
    childList: true,
    characterData: true,
    subtree: true,
  });
})();
