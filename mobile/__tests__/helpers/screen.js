import { act, create } from 'react-test-renderer';
import { NoticeHost } from '../../src/components/Notice';

/** Renders a component and reads it the way a person would: by its text. */
export async function show(element) {
  let tree;
  await act(async () => { tree = create(<>{element}<NoticeHost /></>); });
  const texts = (node) => {
    if (node === null) return [];
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(texts);
    return texts(node.children);
  };
  const find = (label) => tree.root.findByProps({ accessibilityLabel: label });
  return {
    text: () => texts(tree.toJSON()).join(' ').replace(/\s+/g, ' '),
    has: (label) => tree.root.findAllByProps({ accessibilityLabel: label }).length > 0,
    get: (label) => find(label).props,
    press: (label) => act(async () => {
      if (find(label).props.disabled) throw new Error(`"${label}" está desativado`);
      find(label).props.onPress();
    }),
    hold: (label) => act(async () => { find(label).props.onLongPress(); }),
    type: (label, value) => act(async () => { find(label).props.onChangeText(value); }),
    act: (change) => act(async () => { await change(); }),
    root: tree.root,
    close: () => act(async () => { tree.unmount(); }),
  };
}

/** Lets promises and effects settle. */
export const settle = () => act(async () => { await new Promise((resolve) => { setImmediate(resolve); }); });

export { act };
