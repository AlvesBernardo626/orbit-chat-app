import { useState } from 'react';
import { notify } from '../components/Notice';

export const MAX_GROUP_MEMBERS = 10;

/** Friends ticked for a group that still has `room` for some. */
export function useChoice(room, atFirst = []) {
  const [chosen, setChosen] = useState(atFirst);
  const toggle = (id) => {
    if (chosen.includes(id)) setChosen(chosen.filter((x) => x !== id));
    else if (chosen.length >= room) notify(`Um grupo pode ter até ${MAX_GROUP_MEMBERS} pessoas`);
    else setChosen([...chosen, id]);
  };
  return { chosen, toggle, clear: () => setChosen([]) };
}
