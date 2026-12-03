// Whether the history entry on top is a throwaway one, pushed only so that
// Back can be caught. Leaving by a link should replace it, not stack on it.
let spare = false;

export const setBackEntry = (onTop: boolean) => {
  spare = onTop;
};

export const hasBackEntry = () => spare;
