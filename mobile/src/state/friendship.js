export const REQUEST_ERRORS = {
  bad_format: 'Use o formato usuario#0000',
  not_found: 'Não encontramos esse usuário. Confira o nome e o número.',
  self: 'Você não pode adicionar a si mesmo.',
  already_friends: 'Vocês já são amigos.',
  already_pending: 'Já existe um pedido de amizade entre vocês.',
  other: 'Não foi possível enviar o pedido.',
};

/** 'self' | 'friend' | 'outgoing' | 'incoming' | 'none' */
export function relationWith(id, { me, friends, outgoing, incoming }) {
  const has = (list) => list.some((p) => p.id === id);
  if (me.id === id) return 'self';
  if (has(friends)) return 'friend';
  if (has(outgoing)) return 'outgoing';
  return has(incoming) ? 'incoming' : 'none';
}
