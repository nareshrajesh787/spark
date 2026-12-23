// After the details are saved the talk page opens with nothing focused, so the
// form asks it to focus its heading.
let due = false;

export const focusHeadingNext = () => {
  due = true;
};

/** Whether it was asked for, once. */
export function takeHeadingFocus() {
  const asked = due;
  due = false;
  return asked;
}
