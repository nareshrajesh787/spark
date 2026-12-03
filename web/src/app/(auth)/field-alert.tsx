/** A field's error, announced when it appears. Nothing without a message. */
export const fieldAlert = (message: string | null) =>
  message && <span role="alert">{message}</span>;
