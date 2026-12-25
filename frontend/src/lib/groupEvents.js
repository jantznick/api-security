/**
 * Group the service's change feed: consecutive events for the same endpoint become one row
 * ("POST /api/users · new endpoint · 5 sensitive fields: email, phone, ..."), instead of one row
 * per signal. Events arrive newest first.
 */

const SEVERITY_RANK = { low: 1, medium: 2, high: 3 };

function endpointKey(ev) {
  if (ev.endpointId) return `id:${ev.endpointId}`;
  return `path:${ev.payload?.method || ''} ${ev.payload?.pathTemplate || ''}`;
}

export function groupEvents(events) {
  const groups = [];
  for (const ev of Array.isArray(events) ? events : []) {
    const key = endpointKey(ev);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = {
        key,
        id: ev.id,
        endpointId: ev.endpointId || null,
        method: ev.payload?.method || '',
        pathTemplate: ev.payload?.pathTemplate || '',
        latestAt: ev.createdAt || null,
        discovered: false,
        authRegressed: false,
        categories: [],
        signalCount: 0,
        severity: null,
        unread: false,
        eventIds: [],
      };
      groups.push(g);
    }
    g.eventIds.push(ev.id);
    if (!ev.readAt) g.unread = true;
    if (ev.type === 'endpoint.discovered') g.discovered = true;
    else if (ev.type === 'auth.regressed') {
      g.authRegressed = true;
      g.severity = 'high';
    } else if (ev.type === 'signal.appeared') {
      g.signalCount += 1;
      const cat = ev.payload?.category || ev.payload?.type;
      if (cat && !g.categories.includes(cat)) g.categories.push(cat);
      const sev = ev.payload?.severity;
      if (sev && (SEVERITY_RANK[sev] || 0) > (SEVERITY_RANK[g.severity] || 0)) g.severity = sev;
    }
  }
  return groups;
}

/** Plain-words summary of one group, e.g. "New endpoint · 4 sensitive fields: password, token, email". */
export function describeGroup(g) {
  const parts = [];
  if (g.discovered) parts.push('New endpoint');
  if (g.authRegressed) parts.push('Started to answer without sign-in');
  if (g.signalCount > 0) {
    const noun = g.signalCount === 1 ? 'sensitive field' : 'sensitive fields';
    const cats = g.categories.length ? `: ${g.categories.join(', ')}` : '';
    parts.push(`${g.signalCount} ${noun}${cats}`);
  }
  return parts.join(' · ') || 'Changed';
}
