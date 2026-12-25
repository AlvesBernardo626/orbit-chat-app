// Names, statuses and times as people read them, the same on every device.
function initials(username) {
  const parts = String(username || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function statusLabel(status) {
  switch (status) {
    case 'online': return 'Online';
    case 'away': return 'Ausente';
    case 'dnd': return 'Não perturbe';
    default: return 'Offline';
  }
}

function availabilityLabel(status) {
  if (status === 'online') return 'Disponível';
  if (status === 'invisible') return 'Invisível';
  return statusLabel(status);
}

/** How long a call has been going: 03:25. */
function formatDuration(totalSeconds) {
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const s = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function formatDayTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return formatTime(ts);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function formatJoinDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export { initials, statusLabel, availabilityLabel, formatDuration, formatTime, formatDayTime, formatJoinDate };
