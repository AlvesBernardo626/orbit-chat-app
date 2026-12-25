/** What to tell someone whose call did not go through, or `fallback` when the
 * reason means nothing to them. `name` is who they tried to call. */
function callProblem({ name: kind, message }, fallback, name) {
  if (kind === 'NotAllowedError') return 'O Orbit precisa do microfone para a chamada';
  return {
    offline: `${name} está offline`,
    busy: `${name} está em outra chamada`,
    in_call_elsewhere: 'Você já está em uma chamada em outro aparelho',
    call_ended: 'A chamada já tinha terminado',
  }[message] || fallback;
}

export { callProblem };
