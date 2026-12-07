import * as App from '../wailsjs/go/main/App';
import { state, onUI, connectHost, activateTab, sessionOpenForHost, refreshHosts, openChatForHost, type Tab } from './state';
import { icon } from './icons';
import { openHostEditor } from './host-editor';
import { toastError, toastInfo } from './toast';
import { confirmDialog } from './ui/dialog';
import { contextMenuAt, showMenuAt, type MenuEntry } from './ui';
import { tr, getLang } from './i18n';

const root = () => document.getElementById('sidebar')!;
let builtLang = '';

let chromeBuilt = false;
let listEl: HTMLElement | null = null;
let lastSig = '';
let filterText = '';

let view: 'hosts' | 'keys' = 'hosts';
let hostPage = 0;
let keyPage = 0;
const pageSize = 6;

export function renderSidebar() {
    const el = root();
    const lang = getLang();
    if (chromeBuilt && builtLang !== lang) {
        chromeBuilt = false;
        lastSig = '';
    }
    if (!chromeBuilt) {
        chromeBuilt = true;
        builtLang = lang;
        el.innerHTML = '';

        const switchEl = document.createElement('div');
        switchEl.className = 'sb-switch';
        switchEl.append(segButton('hosts', tr('Hosts')), segButton('keys', tr('Keys')));
        el.appendChild(switchEl);

        const searchWrap = document.createElement('div');
        searchWrap.className = 'sb-search';
        const searchIcon = icon('search', 14);
        const search = document.createElement('input');
        search.type = 'text';
        search.placeholder = tr('Search hosts');
        search.setAttribute('aria-label', tr('Search hosts'));
        search.spellcheck = false;
        search.value = filterText;
        search.addEventListener('input', () => { filterText = search.value; hostPage = 0; renderList(true); });
        searchWrap.append(searchIcon, search);
        el.appendChild(searchWrap);

        listEl = document.createElement('div');
        listEl.className = 'sb-list';
        listEl.id = 'sb-list';
        el.appendChild(listEl);

        const pager = document.createElement('div');
        pager.className = 'sb-pager';
        const pageLabel = document.createElement('span');
        pageLabel.className = 'sb-page';
        pager.append(pagerButton('chevron-left', tr('Previous page'), -1), pageLabel, pagerButton('chevron-right', tr('Next page'), 1));
        el.appendChild(pager);

        const actions = document.createElement('div');
        actions.className = 'sb-actions';
        const newBtn = document.createElement('button');
        newBtn.className = 'sb-btn primary';
        newBtn.append(icon('plus', 14), document.createTextNode(tr('New host')));
        newBtn.onclick = () => openHostEditor(null);
        const importBtn = document.createElement('button');
        importBtn.className = 'sb-btn';
        importBtn.dataset.tip = tr('Import from ~/.ssh/config');
        importBtn.append(icon('download', 14), document.createTextNode(tr('Import')));
        importBtn.onclick = () => {
            importBtn.disabled = true;
            importBtn.replaceChildren();
            const sp = document.createElement('span');
            sp.className = 'cl-spin';
            importBtn.appendChild(sp);
            void importSSHConfig().finally(() => {
                importBtn.disabled = false;
                importBtn.replaceChildren(icon('download', 14), document.createTextNode(tr('Import')));
            });
        };
        actions.append(newBtn, importBtn);
        el.appendChild(actions);
    }
    renderList(false);
}

function segButton(v: 'hosts' | 'keys', label: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sb-seg';
    b.dataset.view = v;
    b.textContent = label;
    b.onclick = () => { view = v; renderList(true); };
    return b;
}

function pagerButton(name: string, label: string, step: number): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sb-pager-btn';
    b.setAttribute('aria-label', label);
    b.dataset.tip = label;
    b.appendChild(icon(name, 14));
    b.onclick = () => {
        if (view === 'hosts') hostPage += step; else keyPage += step;
        renderList(true);
    };
    return b;
}

function sidebarSig(): string {
    return JSON.stringify([
        state.hosts.map(h => [h.id, h.name, h.address, h.user, h.port, h.group, h.color]),
        state.keys.map(k => [k.path, k.comment, k.type, k.fingerprint, k.encrypted, k.source]),
        state.tabs.map(t => [t.key, t.hostId, t.connected]),
        state.activeKey,
        filterText,
        view,
        hostPage,
        keyPage,
    ]);
}

function renderList(force: boolean) {
    if (!listEl) return;
    const sig = sidebarSig();
    if (!force && sig === lastSig) return;
    lastSig = sig;
    const el = root();
    const hostsView = view === 'hosts';
    el.querySelectorAll<HTMLButtonElement>('.sb-seg').forEach(b => {
        const on = b.dataset.view === view;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
    });
    el.querySelector('.sb-search')!.classList.toggle('hidden', !hostsView);
    el.querySelector('.sb-actions')!.classList.toggle('hidden', !hostsView);
    listEl.innerHTML = '';
    if (force) listEl.scrollTop = 0;
    if (hostsView) renderHosts(listEl);
    else renderKeys(listEl);
}

function pageCount(n: number): number {
    return Math.max(1, Math.ceil(n / pageSize));
}

function renderHosts(list: HTMLElement) {
    const hosts = orderedHosts(filteredHosts());
    hostPage = Math.min(hostPage, pageCount(hosts.length) - 1);
    renderPager(hostPage, pageCount(hosts.length));
    if (hosts.length === 0) {
        emptyNote(list, state.hosts.length === 0
            ? tr('No hosts yet. Add one or import your ssh config.')
            : tr('No hosts match your search.'));
        return;
    }
    let section: HTMLElement | null = null;
    let current = '';
    for (const h of hosts.slice(hostPage * pageSize, (hostPage + 1) * pageSize)) {
        const group = h.group || '';
        if (!section || group !== current) {
            current = group;
            section = document.createElement('div');
            section.className = 'sb-section';
            const head = document.createElement('div');
            head.className = 'sb-section-head';
            head.textContent = group === '' ? tr('Ungrouped') : group;
            section.appendChild(head);
            list.appendChild(section);
        }
        section.appendChild(hostRow(h));
    }
}

function renderKeys(list: HTMLElement) {
    keyPage = Math.min(keyPage, pageCount(state.keys.length) - 1);
    renderPager(keyPage, pageCount(state.keys.length));
    if (state.keys.length === 0) {
        emptyNote(list, tr('No keys found in ~/.ssh'));
        return;
    }
    for (const k of state.keys.slice(keyPage * pageSize, (keyPage + 1) * pageSize)) list.appendChild(keyRow(k));
}

function emptyNote(list: HTMLElement, text: string) {
    const empty = document.createElement('div');
    empty.className = 'sb-empty';
    empty.textContent = text;
    list.appendChild(empty);
}

function renderPager(page: number, pages: number) {
    const pager = root().querySelector<HTMLElement>('.sb-pager')!;
    const focused = document.activeElement;
    const buttons = pager.querySelectorAll<HTMLButtonElement>('.sb-pager-btn');
    const prev = buttons[0];
    const next = buttons[1];
    pager.classList.toggle('hidden', pages <= 1);
    pager.querySelector('.sb-page')!.textContent = `${page + 1} / ${pages}`;
    prev.disabled = page <= 0;
    next.disabled = page >= pages - 1;
    if (focused === prev && prev.disabled && !next.disabled) next.focus();
    else if (focused === next && next.disabled && !prev.disabled) prev.focus();
}

function filteredHosts() {
    const q = filterText.trim().toLowerCase();
    return state.hosts.filter(h =>
        !q || [h.name, h.address, h.user, h.group].some(v => (v || '').toLowerCase().includes(q))
    );
}

function orderedHosts(hosts: (typeof state.hosts)[number][]) {
    const groups = new Map<string, (typeof state.hosts)[number][]>();
    for (const h of hosts) {
        const g = h.group || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(h);
    }
    return [...groups.entries()]
        .sort(([a], [b]) => {
            if (a === '') return -1;
            if (b === '') return 1;
            return a.localeCompare(b);
        })
        .flatMap(([, items]) => items);
}

function keyRow(k: (typeof state.keys)[number]): HTMLElement {
    const row = document.createElement('div');
    row.className = 'key-row';
    const isAgent = k.source === 'agent';
    const base = k.path.split(/[\\/]/).pop() || k.path;
    const label = isAgent ? 'agent: ' + (k.comment || k.type || 'key') : base;
    row.dataset.tip = [isAgent ? 'ssh-agent' : k.path, k.fingerprint, k.comment].filter(Boolean).join('\n');
    const top = document.createElement('div');
    top.className = 'kr-top';
    top.appendChild(icon(isAgent ? 'server' : 'file-key', 13));
    const nameEl = document.createElement('span');
    nameEl.className = 'kname';
    nameEl.textContent = label;
    top.appendChild(nameEl);
    const meta = document.createElement('div');
    meta.className = 'kmeta';
    meta.textContent = [k.type, k.fingerprint ? k.fingerprint.slice(0, 24) + '…' : '', k.encrypted ? tr('encrypted') : ''].filter(Boolean).join(' · ');
    row.append(top, meta);
    row.tabIndex = 0;
    return row;
}

function hostAddress(h: (typeof state.hosts)[number]): string {
    return h.user + '@' + h.address + (h.port && h.port !== 22 ? ':' + h.port : '');
}

function hostMenuItems(h: (typeof state.hosts)[number]): MenuEntry[] {
    return [
        { label: tr('Edit'), icon: 'pencil', onSelect: () => openHostEditor(h) },
        { label: tr('Open chat'), icon: 'message-square', onSelect: () => { void openChatForHost(h.id); } },
        { label: tr('Duplicate'), icon: 'copy', onSelect: () => { void duplicateHost(h); } },
        { label: tr('Copy address'), icon: 'clipboard', onSelect: () => { void navigator.clipboard.writeText(hostAddress(h)).catch(toastError); } },
        { sep: true },
        { label: tr('Delete'), icon: 'trash', danger: true, onSelect: () => { void deleteHost(h); } },
    ];
}

function hostRow(h: (typeof state.hosts)[number]): HTMLElement {
    const row = document.createElement('div');
    row.className = 'host-row';
    const connected = sessionOpenForHost(h.id);
    const activeTab = state.tabs.find((t: Tab) => t.hostId === h.id && t.key === state.activeKey && t.connected);
    if (activeTab) row.classList.add('active');
    if (connected) row.classList.add('connected');

    const dot = document.createElement('span');
    dot.className = 'hr-dot';
    if (h.color) dot.style.background = h.color;
    row.appendChild(dot);

    const txt = document.createElement('div');
    txt.className = 'hr-text';
    const name = document.createElement('div');
    name.className = 'hr-name';
    name.textContent = h.name || h.user + '@' + h.address;
    const sub = document.createElement('div');
    sub.className = 'hr-sub';
    sub.textContent = hostAddress(h);
    txt.append(name, sub);
    row.appendChild(txt);

    if (connected) {
        const live = document.createElement('span');
        live.className = 'hr-live';
        live.dataset.tip = tr('Connected');
        row.appendChild(live);
    }

    const actions = document.createElement('span');
    actions.className = 'row-actions';
    const connectBtn = document.createElement('button');
    connectBtn.className = 'row-act';
    connectBtn.dataset.tip = tr('Connect');
    connectBtn.appendChild(icon('plug', 14));
    connectBtn.onclick = ev => { ev.stopPropagation(); void connectHost(h); };
    const moreBtn = document.createElement('button');
    moreBtn.className = 'row-act';
    moreBtn.dataset.tip = tr('More');
    moreBtn.appendChild(icon('more-horizontal', 14));
    moreBtn.onclick = ev => {
        ev.stopPropagation();
        const r = moreBtn.getBoundingClientRect();
        showMenuAt(hostMenuItems(h), r.left - 9.5 * 16, r.bottom + 4);
    };
    actions.append(connectBtn, moreBtn);
    row.appendChild(actions);

    row.onclick = ev => {
        if ((ev.target as HTMLElement).closest('.row-actions')) return;
        const existing = state.tabs.find(t => t.hostId === h.id && t.connected);
        if (existing) {
            activateTab(existing.key);
        } else {
            void connectHost(h);
        }
    };
    row.oncontextmenu = ev => {
        contextMenuAt(hostMenuItems(h), ev);
    };
    row.tabIndex = 0;
    row.onkeydown = ev => {
        if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            const existing = state.tabs.find(t => t.hostId === h.id && t.connected);
            if (existing) {
                activateTab(existing.key);
            } else {
                void connectHost(h);
            }
        }
    };
    return row;
}

async function duplicateHost(h: (typeof state.hosts)[number]) {
    const copy = { ...h, id: '', name: tr('{name} copy', { name: h.name || h.address }) };
    try {
        await App.SaveHost(copy);
        await refreshHosts();
    } catch (err) {
        toastError(err);
    }
}

async function deleteHost(h: (typeof state.hosts)[number]) {
    const ok = await confirmDialog({
        title: tr('Delete host'),
        message: tr('Delete host "{name}"?', { name: h.name || h.address }),
        confirmLabel: tr('Delete'),
        danger: true,
    });
    if (!ok) return;
    try {
        await App.DeleteHost(h.id);
        await refreshHosts();
    } catch (err) {
        toastError(err);
    }
}

export async function importSSHConfig() {
    try {
        const added = (await App.ImportSSHConfig()) ?? [];
        await refreshHosts();
        if (added.length === 0) {
            toastInfo(tr('No new hosts found in ~/.ssh/config'));
        }
    } catch (err) {
        toastError(err);
    }
}

onUI(() => renderSidebar());
