import { initials } from '../../shared/client/labels.js';

export { initials, statusLabel, availabilityLabel, formatTime, formatDayTime } from '../../shared/client/labels.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function avatarStyle(user) {
  if (user && user.avatar && user.avatar.type === 'image' && user.avatar.dataUrl) {
    return `background-image:url('${user.avatar.dataUrl}');`;
  }
  const colors = (user && user.avatar && user.avatar.color) || ['#7b6ef6', '#4c3fc9'];
  return `background:linear-gradient(135deg, ${colors[0]}, ${colors[1]});`;
}

// Empty string (not a gradient fallback) so the caller's CSS class default
// banner gradient shows through untouched when there's no custom banner.
export function bannerStyle(user) {
  if (user && user.banner && user.banner.type === 'image' && user.banner.dataUrl) {
    return `background-image:url('${user.banner.dataUrl}'); background-size:cover; background-position:center;`;
  }
  return '';
}

export function formatJoinDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function avatarHtml(user, sizeClass) {
  const showInitials = !(user && user.avatar && user.avatar.type === 'image' && user.avatar.dataUrl);
  return `<div class="avatar ${sizeClass}" style="${avatarStyle(user)}">${showInitials ? escapeHtml(initials(user ? user.username : '')) : ''}</div>`;
}

export function statusDotClass(status) {
  switch (status) {
    case 'online': return 'status-online';
    case 'away': return 'status-away';
    case 'dnd': return 'status-dnd';
    default: return 'status-offline';
  }
}

export function toast(message, kind = '') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

export function el(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}
