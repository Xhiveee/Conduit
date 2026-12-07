import type { main } from '../wailsjs/go/models';

export function filterHosts(hosts: main.Host[], query: string): main.Host[] {
    const q = query.trim().toLowerCase();
    if (!q) return hosts;
    return hosts.filter(h => [h.name, h.address, h.user, h.group].some(v => (v || '').toLowerCase().includes(q)));
}
