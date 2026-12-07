import type { ITheme } from '@xterm/xterm';

export interface ThemeDef {
    id: string;
    name: string;
    builtin: boolean;
    ui: Record<string, string>;
    terminal: ITheme;
}

const ANSI_BASE = {
    black: '#000000',
    red: '#cd3131',
    green: '#0dbc79',
    yellow: '#e5e510',
    blue: '#2472c8',
    magenta: '#bc3fbc',
    cyan: '#11a8cd',
    white: '#e5e5e5',
    brightBlack: '#666666',
    brightRed: '#f14c4c',
    brightGreen: '#23d18b',
    brightYellow: '#f5f543',
    brightBlue: '#3b8eea',
    brightMagenta: '#d670d6',
    brightCyan: '#29b8db',
    brightWhite: '#e5e5e5',
};

function term(fg: string, bg: string, extra: Partial<ITheme> = {}): ITheme {
    return { foreground: fg, background: bg, ...ANSI_BASE, ...extra } as ITheme;
}

const LIGHT_BORDER = 'rgba(30,36,48,0.10)';
const LIGHT_BORDER_STRONG = 'rgba(30,36,48,0.18)';

export const BUILTIN_THEMES: ThemeDef[] = [
    {
        id: 'black',
        name: 'Dark',
        builtin: true,
        ui: {
            '--bg': '#101010',
            '--surface-1': '#171717',
            '--surface-2': '#212121',
            '--surface-3': '#2b2b2b',
            '--text': '#f1f1f1',
            '--text-2': '#c4c4c4',
            '--text-3': '#a1a1a1',
            '--accent': '#a5c8dc',
            '--accent-ink': '#17252d',
            '--agent': '#ecc083',
            '--danger': '#f0968d',
            '--border': 'rgba(255,255,255,0.09)',
            '--border-strong': 'rgba(255,255,255,0.18)',
        },
        terminal: term('#d6dfe2', '#101010', {
            cursor: '#a5c8dc',
            cursorAccent: '#101010',
            selectionBackground: '#a5c8dc40',
            black: '#2c2c2e',
            red: '#e06c60',
            green: '#86c294',
            yellow: '#d6b26a',
            blue: '#6ea8fe',
            magenta: '#b798d8',
            cyan: '#6fbfbf',
            white: '#c8cace',
            brightBlack: '#5c6068',
            brightRed: '#ec8f88',
            brightGreen: '#9bd4ab',
            brightYellow: '#e2c184',
            brightBlue: '#92b8e2',
            brightMagenta: '#c6abe4',
            brightCyan: '#82d1d1',
            brightWhite: '#dcdde0',
        }),
    },
    {
        id: 'light',
        name: 'Light',
        builtin: true,
        ui: {
            '--bg': '#f5f6f9',
            '--surface-1': '#eceef4',
            '--surface-2': '#e2e6ee',
            '--surface-3': '#d3d8e4',
            '--text': '#1e2430',
            '--text-2': '#49536a',
            '--text-3': '#566278',
            '--accent': '#2b5fc7',
            '--accent-ink': '#ffffff',
            '--agent': '#8a5a00',
            '--danger': '#a83a44',
            '--border': LIGHT_BORDER,
            '--border-strong': LIGHT_BORDER_STRONG,
        },
        terminal: term('#24262b', '#ffffff', {
            cursor: '#1a7f37',
            cursorAccent: '#ffffff',
            selectionBackground: '#1a7f3733',
            black: '#24262b',
            red: '#c4454f',
            green: '#1a7f37',
            yellow: '#9a6700',
            blue: '#0969da',
            magenta: '#8250df',
            cyan: '#1b7c83',
            white: '#6e747b',
            brightBlack: '#8c929a',
            brightRed: '#a40e26',
            brightGreen: '#116329',
            brightYellow: '#7d4e00',
            brightBlue: '#0550ae',
            brightMagenta: '#6639ba',
            brightCyan: '#3192aa',
            brightWhite: '#4a4f57',
        }),
    },
];

export function builtinTheme(id: string): ThemeDef | undefined {
    return BUILTIN_THEMES.find(t => t.id === id);
}

export const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

export function resolveTheme(settings: { themeId: string }): ThemeDef {
    return builtinTheme(settings.themeId) ?? builtinTheme(systemDark.matches ? 'black' : 'light')!;
}

const ANSI_CSS_KEYS: Record<string, string> = {
    black: 'black', red: 'red', green: 'green', yellow: 'yellow',
    blue: 'blue', magenta: 'magenta', cyan: 'cyan', white: 'white',
    brightBlack: 'brightBlack', brightRed: 'brightRed', brightGreen: 'brightGreen',
    brightYellow: 'brightYellow', brightBlue: 'brightBlue', brightMagenta: 'brightMagenta',
    brightCyan: 'brightCyan', brightWhite: 'brightWhite',
};

export function applyTheme(theme: ThemeDef) {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(theme.ui)) {
        root.style.setProperty(k, v);
    }
    for (const [k, css] of Object.entries(ANSI_CSS_KEYS)) {
        const v = (theme.terminal as Record<string, string>)[k];
        if (v) root.style.setProperty('--term-' + css, v);
    }
}

export function currentXtermTheme(settings: { themeId: string }): ITheme {
    return resolveTheme(settings).terminal;
}
