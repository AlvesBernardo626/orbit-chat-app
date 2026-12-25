import { act, create } from 'react-test-renderer';

/** Renders a component and reads it the way a person would: by its text. */
export async function show(element) {
  let tree;
  await act(async () => { tree = create(element); });
  const texts = (node) => {
    if (node === null) return [];
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(texts);
    return texts(node.children);
  };
  return {
    text: () => texts(tree.toJSON()).join(' '),
    press: (label) => act(async () => { tree.root.findByProps({ accessibilityLabel: label }).props.onPress(); }),
    close: () => act(async () => { tree.unmount(); }),
  };
}

export { act };
